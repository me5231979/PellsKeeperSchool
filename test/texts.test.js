import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { q, at, fresh, parent, texts, mails, hold } from './setup.js';
import * as core from '../api/_lib/core.js';
import { onText, readAsk, readWho } from '../api/_lib/texts.js';
import { flush, senders } from '../api/_lib/mail.js';
import { closeDb } from '../api/_lib/db.js';

const LAURIE = '+14105550100', DANA = '+14105550123';
let n = 0;
const sends = async (from, body) => { const [{ m }] = await q('select coalesce(max(id),0) m from outbox'); await onText({ sid: `SM${++n}`.padEnd(20, '0'), from, body }); return (await q("select to_addr, body_text from outbox where id>$1 and channel='text' order by id", [m])).map((r) => [r.to_addr === LAURIE ? 'laurie' : r.to_addr === DANA ? 'dana' : r.to_addr, r.body_text]); };
const codeIn = (r) => r.at(-1)[1].match(/(POST|OFF|MOVE|PLACE) (\d{6})/)[0];
const WEEK = `Hi all! Here we go:

Tuesday Troy Park
4pm HS room for 3
5pm Elementary room for 2

Wednesday
4pm open

Saturday Covenant Park
8am Elementary
9am Middle School room for 1`;
beforeEach(async () => { await fresh(); at('2027-01-04', '10:00'); });
after(closeDb);

test('reads how people write days, times, names and grades', () => {
  const r = (t) => { const a = readAsk(t, '2027-01-04'); return [a.day, a.time && `${a.time.h}:${a.time.m}${a.time.half || ''}`, a.grade]; };
  assert.deepEqual(r('Is Tuesday 4pm open for Maya, 7th grade?'), ['2027-01-05', '4:00p', '7']);
  assert.deepEqual(r('tues at 5'), ['2027-01-05', '5:00', null]);
  assert.deepEqual(r('1/9 at 8 am'), ['2027-01-09', '8:00a', null]);
  assert.deepEqual(r('Can we do thurs 6:15'), ['2027-01-07', '6:15', null]);
  assert.deepEqual(r('tomorrow 4'), ['2027-01-05', '4:00', null]);
  assert.deepEqual(r('sat'), ['2027-01-09', null, null]);
  for (const t of ['Maya 7', "It's Maya, 7th grade", 'maya grade 7', 'Maya, 7', 'Maya 7th grader', 'Her name is Maya and she is in 7th grade']) assert.deepEqual(readWho(t), { keeper: 'Maya', grade: '7' }, t);
  assert.deepEqual(readWho('Mary Kate 10th'), { keeper: 'Mary Kate', grade: '10' });
  assert.deepEqual(readWho('Zoe college'), { keeper: 'Zoe', grade: 'College' });
});
test('Laurie posts the week by text, fixes a line, and nothing goes up before her code', async () => {
  let r = await sends(LAURIE, WEEK);
  assert.match(r[0][1], /I read 5 times/); assert.match(r[0][1], /Wed 1\/6 \(no place\): 4p any x5/); assert.match(r[0][1], /No number given = 5 spots/);
  assert.equal((await core.publicWeek()).days.length, 0);
  r = await sends(LAURIE, 'Tuesday 5pm Elementary room for 4');
  assert.match(r[0][1], /5p gr 3-5 x4/);
  r = await sends(LAURIE, 'Wed Rockburn Park');
  assert.match(r[0][1], /Wed 1\/6 Rockburn Park/);
  assert.match((await sends(LAURIE, 'POST 001'))[0][1], /old/);
  assert.match((await sends(LAURIE, codeIn(r)))[0][1], /5 new/);
  const wk = await core.publicWeek();
  assert.deepEqual(wk.days.map((d) => `${d.day} ${d.location} ${d.sessions.map((s) => s.spots)}`), ['Tuesday Troy Park 3,4', 'Wednesday Rockburn Park 5', 'Saturday Covenant Park 5,1']);
});
const post = async () => { const r = await sends(LAURIE, WEEK); await sends(LAURIE, codeIn(r)); };
test('a new family texts a time: held at once, asked who, Laurie says yes, they get the place and calendar', async () => {
  await post();
  let r = await sends(DANA, 'Is Tuesday 4 open?');
  assert.match(r[0][1], /Tue 1\/5 4pm is yours while we finish up.*name and grade.*STOP/s);
  assert.equal((await core.publicWeek()).days[0].sessions[0].spots, 2, 'taken before the name arrives');
  r = await sends(DANA, 'Maya, 10th grade');
  assert.deepEqual(r.map((x) => x[0]), ['dana', 'laurie']);
  assert.match(r[1][1], /^Pells 11: Maya, gr 10, Tue 1\/5 4pm at Troy Park\. \(410\) 555-0123\. Text YES 11 or NO 11$/);
  r = await sends(LAURIE, 'Yes 11');
  assert.match(r.find((x) => x[0] === 'dana')[1], /Maya is in! Tue 1\/5 4pm at Troy Park\. Calendar and changes: http/);
  r = await sends(DANA, 'sat 9am');
  assert.match(r[0][1], /Maya has a spot Sat 1\/9 9am/, 'the second time it knows them');
  r = await sends(DANA, 'can Leo do wed 4');
  assert.match(r[0][1], /What grade is Leo in/, 'a brother is not booked under the first one\u2019s grade');
});
test('someone who never gives a name loses the hold and is told', async () => {
  await post(); await sends(DANA, 'tue 4pm');
  at('2027-01-04', '10:25'); await core.tick();
  assert.match((await texts(DANA)).at(-1), /let the Tue 1\/5 4pm hold go/);
  assert.equal((await core.publicWeek()).days[0].sessions[0].spots, 3);
  assert.equal((await mails('request')).length, 0);
});
test('no place: YES asks where, and the park finishes it', async () => {
  await post(); await sends(DANA, 'wed 4pm for Maya 7th grade');
  assert.match((await texts(LAURIE)).at(-1), /No place set yet. Text YES 11 and the park/);
  let r = await sends(LAURIE, 'yes 11');
  assert.match(r[0][1], /Where is Wed 1\/6 4pm/);
  r = await sends(LAURIE, 'troy');
  assert.match(r.find((x) => x[0] === 'dana')[1], /at Troy Park/);
  await sends('+14105550124', 'wed 4 for Leo grade 8');
  assert.match((await sends(LAURIE, 'YES 11'))[0][1], /no 11 waiting/, 'a second YES 11 never lands on the next family');
  r = await sends(LAURIE, 'YES 12');
  assert.match(r.at(-1)[1], /In: Leo/);
});
test('NO with a reason', async () => {
  await post(); await sends(DANA, 'tue 4 for Maya grade 7');
  const r = await sends(LAURIE, 'No 11 the 5pm group fits better');
  assert.match(r.find((x) => x[0] === 'dana')[1], /can't take Maya Tue 1\/5 4pm. "the 5pm group fits better"/);
  assert.equal((await core.publicWeek()).days[0].sessions[0].spots, 3);
});
test('two waiting: a bare yes is never guessed', async () => {
  await post(); await sends(DANA, 'tue 4 for Maya grade 9'); await sends('+14105550124', 'tue 4 for Leo grade 9');
  assert.match((await sends(LAURIE, 'yes'))[0][1], /Which one/);
  assert.equal((await q("select count(*)::int n from bookings where status='confirmed'"))[0].n, 0);
  await sends(LAURIE, 'yes all');
  assert.equal((await q("select count(*)::int n from bookings where status='confirmed'"))[0].n, 2);
});
test('full, waitlist, drop, take', async () => {
  await post(); await sends(DANA, 'sat 9 for Maya grade 7');
  let r = await sends('+14105550124', 'sat 9 for Leo grade 7');
  assert.match(r[0][1], /is full. Text WAITLIST/);
  await hold(parent({ slot: (await q("select id from slots where spots=1"))[0].id, phone: '410-555-0124', keeper: 'Leo', texts: true, waitlist: true }));
  r = await sends(DANA, 'DROP');
  assert.match(r.find((x) => x[0] === '+14105550124')[1], /a spot opened for Leo.*TAKE or PASS/);
  r = await sends('+14105550124', 'take');
  assert.ok(r.some((x) => x[0] === 'laurie' && /Leo/.test(x[1])));
});
test('"can\'t make it" asks before giving a spot away', async () => {
  await post(); await sends(DANA, 'tue 4 for Maya grade 9');
  const r = await sends(DANA, "Sorry we can't make it Tuesday");
  assert.match(r[0][1], /Text DROP 1/);
  assert.equal((await q("select status from bookings"))[0].status, 'held');
  await sends(DANA, 'drop 1');
  assert.equal((await q("select status from bookings"))[0].status, 'cancelled');
});
test('STOP, START, and a one-word CANCEL', async () => {
  await post(); await sends(DANA, 'tue 4 for Maya grade 9');
  let r = await sends(DANA, 'CANCEL');
  assert.deepEqual(r.map((x) => x[0]), ['laurie']); assert.match(r[0][1], /texted CANCEL. That only stops our texts/);
  r = await sends(LAURIE, 'yes 11'); assert.ok(!r.some((x) => x[0] === 'dana'), 'nothing more goes to a stopped phone');
  assert.deepEqual(await sends(DANA, 'open'), []);
  assert.deepEqual(await sends(DANA, 'START'), []);
  assert.match((await sends(DANA, 'open'))[0][1], /Open now/);
});
test('someone else can\'t run the week; a spoofed text can\'t finish a big change', async () => {
  await post();
  assert.ok(!/POST/.test((await sends(DANA, WEEK))[0]?.[1] || ''));
  for (const t of ['YES 11', 'OFF Tue 4pm', 'WEEK', 'BOOK Maya tue 4pm']) await sends('+14105550999', t);
  assert.equal((await q("select count(*)::int n from bookings where status='confirmed'"))[0].n, 0);
  assert.equal((await q("select count(*)::int n from slots where closed"))[0].n, 0);
  await sends(LAURIE, 'OFF Tue 4pm'); // the reply with the code goes to Laurie's real phone
  assert.equal((await q("select count(*)::int n from slots where closed"))[0].n, 0);
});
test('Laurie: BOOK, FULL, MOVE, PLACE, OFF, WEEK, MENU', async () => {
  await post();
  let r = await sends(LAURIE, 'Book Ava Tue 4pm 410-555-0124');
  assert.match(r.find((x) => x[0] === 'laurie')[1], /Ava is in, Tue 1\/5 4pm. 1 of 3 taken/);
  assert.match(r.find((x) => x[0] === '+14105550124')[1], /Ava is in! Tue 1\/5 4pm at Troy Park/);
  await sends(LAURIE, 'BOOK Sam tue 4pm');
  assert.match((await sends(LAURIE, 'WEEK'))[0][1], /4pm 2\/3 Ava, Sam/);
  await sends(LAURIE, 'full tue 4pm'); assert.equal((await core.publicWeek()).days[0].sessions[0].booked, true);
  r = await sends(LAURIE, 'move tue 4pm to 6pm'); assert.match(r[0][1], /2 families will be told/);
  r = await sends(LAURIE, codeIn(r)); assert.match(r.find((x) => x[0] === '+14105550124')[1], /Now Tue 1\/5 6pm/);
  r = await sends(LAURIE, 'Tue Covenant'); assert.match(r[0][1], /PLACE \d{6}/);
  r = await sends(LAURIE, codeIn(r)); assert.match(r.find((x) => x[0] === '+14105550124')[1], /at Covenant Park/);
  r = await sends(LAURIE, 'off tue 6pm lightning'); assert.match(r[0][1], /"lightning"/);
  r = await sends(LAURIE, codeIn(r)); assert.match(r.find((x) => x[0] === '+14105550124')[1], /is off for Ava. "lightning"/);
  assert.match((await sends(LAURIE, 'menu'))[0][1], /BOOK Maya/);
  assert.match((await sends(LAURIE, 'blah blah'))[0][1], /didn't catch/);
});
test('a flood stops: repeats, robots, and the daily cap', async () => {
  await post();
  await Promise.all([1, 2, 3].map(() => onText({ sid: 'SMsame0000000000', from: DANA, body: 'tue 4 for Maya grade 9' })));
  assert.equal((await q('select count(*)::int n from bookings'))[0].n, 1, 'one text delivered three times');
  let replies = 0; for (let i = 0; i < 45; i++) replies += (await sends('+14105550777', 'asdf qwer')).length;
  assert.ok(replies <= 3, `${replies} replies to a robot`);
  replies = 0; for (let i = 0; i < 45; i++) replies += (await sends('+14105550778', 'open')).length;
  assert.ok(replies <= 30);
  process.env.TEXT_CAP = '5'; process.env.TEXT_MODE = 'live'; const real = senders.text; let sent = 0; senders.text = async () => { sent++; };
  try { await flush(200, 20_000); } finally { senders.text = real; process.env.TEXT_MODE = 'standin'; delete process.env.TEXT_CAP; }
  assert.ok(sent <= 9 && sent >= 3, `${sent} sent`);
  assert.equal((await mails('cap')).length, 1);
  assert.deepEqual(await sends('+18765550123', 'open'), [], 'no texts to numbers at foreign prices');
  assert.deepEqual(await sends('12345', 'open'), []);
});
test('every text is plain letters, so none costs double', async () => {
  await post(); await sends(DANA, 'tue 4 for Maya grade 9'); await sends(LAURIE, 'no 11 it’s full – sorry'); await sends(DANA, 'open');
  for (const r of await q("select body_text from outbox where channel='text'")) assert.match(r.body_text, /^[\x20-\x7e\n]*$/, r.body_text);
});
test('Laurie\'s phone stays quiet at night unless it can\'t wait', async () => {
  await post(); at('2027-01-04', '23:30');
  await hold(parent({ slot: (await q('select id from slots order by starts_at limit 1'))[0].id }));
  assert.equal((await q("select next_try from outbox where kind='request' and channel='text'"))[0].next_try.toISOString(), '2027-01-05T12:00:00.000Z');
});

const maya = async () => { await post(); await sends(DANA, 'tue 4pm'); await sends(DANA, 'Maya 9'); };
const state = async (k = 'Maya') => (await q('select status from bookings where keeper=$1 order by seq', [k])).map((r) => r.status).join();
test('Laurie chatting never answers a family', async () => {
  await maya();
  for (const t of ['No worries, see you all Tuesday', 'No place yet for Saturday, working on it', 'OK thanks', 'Ok here is the plan', 'Yes we are on for camp', 'no school monday', 'Ok 5 more minutes']) {
    await sends(LAURIE, t);
    assert.equal(await state(), 'held', t);
  }
  const r = await sends(LAURIE, `Ok here's the week\n${WEEK}`);
  assert.match(r[0][1], /I read 5 times/); assert.equal(await state(), 'held');
  await sends(LAURIE, 'OFF Sat 9am'); await sends(LAURIE, 'No'); assert.equal(await state(), 'held');
  await sends(LAURIE, 'Yes post it'); assert.equal(await state(), 'held');
});
test('a bare yes to a question about something else repeats the code', async () => {
  await post();
  const r = await sends(LAURIE, 'OFF Sat 9am');
  assert.match((await sends(LAURIE, 'yes'))[0][1], new RegExp(`Text ${codeIn(r)}`));
  assert.match((await sends(LAURIE, 'no'))[0][1], /left it as it was/);
  assert.match((await sends(LAURIE, codeIn(r)))[0][1], /old/);
});
test('only a real place goes to a family', async () => {
  await post(); await sends(DANA, 'wed 4pm for Maya 7th grade');
  for (const t of ['YES 11 hopefully', 'yes 11', 'hang on let me check', 'Ok thanks', 'Is Troy Park open Wednesday?']) await sends(LAURIE, t);
  assert.equal(await state(), 'held');
  assert.equal((await q("select place from slots where starts_at='2027-01-06T21:00Z'"))[0].place, null);
  await sends(LAURIE, 'Wed 4pm Troy Park');
  assert.equal(await state(), 'confirmed');
});
test('YES with a different park asks before anything goes out', async () => {
  await maya();
  assert.match((await sends(LAURIE, 'YES 11 Covenant Park'))[0][1], /is set at Troy Park. To change that first/);
  assert.equal(await state(), 'held');
});
test('YES to two numbers', async () => {
  await maya(); await sends('+14105550124', 'tue 5pm for Leo grade 4');
  await sends(LAURIE, 'YES 11, 12'); assert.equal(await state(), 'confirmed'); assert.equal(await state('Leo'), 'confirmed');
});
test('a parent chatting never books or cancels', async () => {
  await maya(); await sends(LAURIE, 'yes 11');
  for (const t of ["We're running 5 min late", 'Thanks! See you at 5', "We can't do Wed 4pm anymore, sorry", 'Maya is sick, no Wednesday 4pm this week', 'Drop off at the field or the lot?', 'DROP Saturday', 'was that 4 or 5', 'ok', 'we had fun wed at 4']) {
    await sends(DANA, t);
    assert.equal(await state(), 'confirmed', t);
  }
  await sends(DANA, 'drop maya tuesday'); assert.equal(await state(), 'cancelled');
});
test('when a text could be an ask, it asks', async () => {
  await maya();
  let r = await sends(DANA, 'sat 9 works great for us');
  assert.match(r[0][1], /Hold Sat 1\/9 9am, gr 6-8, for Maya\? Text YES/); assert.equal(await state(), 'held');
  await sends(DANA, 'yes'); assert.equal(await state(), 'held,held');
});
test('names and grades people really send', async () => {
  for (const [t, k, g] of [['7th, thanks!', null, '7'], ['How much is it', null, null], ['Freshman', null, '9'], ['Zoe, kindergarten', 'Zoe', 'K'], ['K', null, 'K'], ['Hi its Maya 7', 'Maya', '7'], ['junior', null, '11']]) assert.deepEqual(readWho(t), { keeper: k, grade: g }, t);
  await post(); await sends(DANA, 'tue 4pm'); await sends(DANA, 'Maya'); await sends(DANA, '7th, thanks!');
  assert.deepEqual((await q('select keeper, grade from bookings')).map((r) => [r.keeper, r.grade]), [['Maya', '7']]);
  await sends('+14105550124', 'tue 5pm');
  assert.match((await sends('+14105550124', 'How much is it'))[0][1], /First, your keeper/);
  await sends('+14105550124', 'Actually wednesday at 4'); await sends('+14105550124', 'Leo 4');
  assert.deepEqual((await q("select s.starts_at from bookings b join slots s on s.id=b.slot_id where keeper='Leo'")).map((r) => r.starts_at.toISOString()), ['2027-01-06T21:00:00.000Z']);
});
test('a parent who signs the text is not booked as the keeper', async () => {
  for (const [t, known, keeper, parent] of [['6th. This is Sam', 'Leo', null, 'Sam'], ["6th, I'm Sam", 'Leo', null, 'Sam'], ['Sam here, 6th', 'Leo', null, 'Sam'], ['6th - Sam', 'Leo', null, 'Sam'], ['6th', 'Leo', null, undefined], ['Maya 6', 'Leo', 'Maya', undefined], ['This is Sam. Leo, 6th', null, 'Leo', 'Sam'], ['This is Zoe, 6th grade', null, 'Zoe', undefined], ["I'm Zoe, 6th", null, 'Zoe', undefined]]) {
    const r = readWho(t, known);
    assert.deepEqual([r.keeper, r.grade, r.parent], [keeper, '6', parent], t);
  }
  await post(); await sends('+14105550124', 'Can Leo do Tuesday 4pm?'); await sends('+14105550124', '6th. This is Sam');
  assert.deepEqual((await q('select keeper, grade, parent from bookings')).map((r) => [r.keeper, r.grade, r.parent]), [['Leo', '6', 'Sam']]);
});
test('if Laurie stops her own texts, she hears about it by email', async () => {
  await maya(); await sends(LAURIE, 'Cancel');
  assert.equal((await mails('stopped')).length, 1);
  assert.equal((await core.coachWeek()).textsStopped, true);
  await sends(LAURIE, 'START'); assert.equal((await core.coachWeek()).textsStopped, false);
});
test('a change to two sessions goes through together or not at all', async () => {
  await post();
  const ids = (await q('select id from slots order by starts_at limit 1')).map((r) => r.id);
  await assert.rejects(core.changeSlots([{ slot: ids[0], place: 'Covenant Park' }, { slot: 'zzz-missing', place: 'Covenant Park' }]));
  assert.equal((await q('select place from slots where id=$1', [ids[0]]))[0].place, 'Troy Park');
});

test('YES by name, and the number first', async () => {
  await maya(); await sends('+14105550124', 'tue 5pm for Leo grade 4');
  await sends(LAURIE, 'yes to Leo'); assert.equal(await state('Leo'), 'confirmed'); assert.equal(await state(), 'held');
  await sends(LAURIE, '11 yes'); assert.equal(await state(), 'confirmed');
});

test('the code has six digits, and five wrong ones end it', async () => {
  let r = await sends(LAURIE, WEEK); const code = codeIn(r); assert.match(code, /^POST \d{6}$/);
  const wrong = `POST ${code.endsWith('1') ? '222222' : '111111'}`;
  for (let i = 0; i < 4; i++) assert.match((await sends(LAURIE, wrong))[0][1], /old/);
  assert.match((await sends(LAURIE, code.replace(/(\d{3})$/, ' $1')))[0][1], /Up on the site/); // four tries is still fine, and so is a space in it
  r = await sends(LAURIE, 'OFF Tue 4pm rain'); const off = codeIn(r);
  for (let i = 0; i < 5; i++) await sends(LAURIE, 'OFF 111111');
  assert.match((await sends(LAURIE, off))[0][1], /old/);
  assert.equal((await q('select count(*)::int n from slots where closed'))[0].n, 0);
});
test('Laurie can text LINK to get into her page, and nobody else can', async () => {
  const mine = (await sends(LAURIE, 'link'))[0]; assert.equal(mine[0], 'laurie'); assert.match(mine[1], /coach#[\w-]{32}/);
  assert.ok(!(await sends(DANA, 'link')).some((m) => /coach#/.test(m[1])));
});
