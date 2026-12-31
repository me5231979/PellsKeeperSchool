// Laurie's small page: what a sentence means, what a tap does, two phones at once, undo, sign-in links, and the public list
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { q, at, fresh } from './setup.js';
delete process.env.BOOKING; // the small version, on its own
const { start } = await import('./serve.js');
const { hear, weekPlan, orders } = await import('../api/_lib/hear.js');
const { apply, undo, board, state } = await import('../api/_lib/board.js');
const { publicWeek } = await import('../api/_lib/core.js');
const { makeLink } = await import('../api/_lib/door.js');
const { closeDb } = await import('../api/_lib/db.js');

const HOME = 'http://localhost:3998';
let server, n = 0;
const id = () => `board-test-${String(++n).padStart(12, '0')}`;
const flat = (p) => p.ops.flatMap(({ also = [], line, ...o }) => [o, ...also]);
const WEEK = `Hello! Here's this week.
Monday Troy Park
3pm HS room for 3
4pm open
Tuesday Troy Park
3pm open
5pm middle school room for 1
Wednesday Covenant Park
4pm elementary room for 2
5pm booked waitlist
Saturday Troy Park
9am open
10am college group
11am open`;
const reset = async () => { await fresh(); at('2027-01-04', '10:00'); await apply(flat(await weekPlan(WEEK)), id()); };
const heard = async (text, picks) => { const r = await hear(text, picks); return r.ask ? `ASK ${r.ask.options.map((o) => o.label).join('|')}` : [...r.ops.map((o) => `${o.line.when} ${o.line.from}>${o.line.to}`), ...r.missed.map((m) => `! ${m}`)].join('; '); };
const see = async (when) => { const s = (await board()).slots.filter((x) => `${x.day} ${x.time}` === when); return s.map((x) => x.state).join(','); };
before(async () => { await reset(); server = await start(3998); });
after(async () => { server.close(); await closeDb(); });

test('sentences: what she says is what it proposes, day and date in full', async () => {
  for (const [say, want, picks] of [
    ['3 pm is booked', 'ASK Monday 1/4, 3pm|Tuesday 1/5, 3pm'],
    ['3 pm is booked', 'Tuesday 1/5, 3pm 5 spots open>Booked', ['2027-01-05']],
    ['3 pm is booked', 'ASK One spot taken|It’s full', ['2027-01-04']],
    ['3 pm is booked', 'Monday 1/4, 3pm 3 spots left>2 spots left', ['2027-01-04', 'one']],
    ['3 pm is booked', 'Monday 1/4, 3pm 3 spots left>Booked', ['2027-01-04', 'full']],
    ['3 PM is book it', 'Tuesday 1/5, 3pm 5 spots open>Booked', ['2027-01-05']],
    ['tuesday three P.M. is booked.', 'Tuesday 1/5, 3pm 5 spots open>Booked'],
    ['cancel Saturday 9', 'Saturday 1/9, 9am 5 spots open>Off the site'],
    ['cancel Saturday nine and ten', 'Saturday 1/9, 9am 5 spots open>Off the site; Saturday 1/9, 10am 5 spots open>Off the site'],
    ['cancel Saturday, 9 and 10', 'Saturday 1/9, 9am 5 spots open>Off the site; Saturday 1/9, 10am 5 spots open>Off the site'],
    ['cancel saturday', 'Saturday 1/9, 9am 5 spots open>Off the site; Saturday 1/9, 10am 5 spots open>Off the site; Saturday 1/9, 11am 5 spots open>Off the site'],
    ['no 9 on saturday', 'Saturday 1/9, 9am 5 spots open>Off the site'],
    ['add Sunday 2 pm open, for 3', 'Sunday 1/10, 2pm New>3 spots left'],
    ['Thursday 6 pm open', 'Thursday 1/7, 6pm New>5 spots open'],
    ['add 6 pm', 'ASK Today, Monday 1/4|Tuesday 1/5|Wednesday 1/6|Thursday 1/7|Friday 1/8|Saturday 1/9|Sunday 1/10|Monday 1/11'],
    ['tuesday 3 and saturday 11 are booked', 'Tuesday 1/5, 3pm 5 spots open>Booked; Saturday 1/9, 11am 5 spots open>Booked'],
    ['monday 4 pm booked, cancel saturday 11', 'Monday 1/4, 4pm 5 spots open>Booked; Saturday 1/9, 11am 5 spots open>Off the site'],
    ['wednesday 4 has one spot left', 'Wednesday 1/6, 4pm 2 spots left>1 spot left'],
    ['one spot taken wednesday 4pm', 'Wednesday 1/6, 4pm 2 spots left>1 spot left'],
    ['wednesday 5 is not booked', 'Wednesday 1/6, 5pm Booked, waitlist>5 spots open'],
    ['move tuesday 5pm to 6', 'Tuesday 1/5, 5pm Move>Tuesday 1/5, 6pm'],
    ['move saturday 9am to sunday 10am', 'Saturday 1/9, 9am Move>Sunday 1/10, 10am'],
    ['Zoe took 5pm tuesday', 'Tuesday 1/5, 5pm 1 spot left>Booked'],
    ['1/9 9am booked', 'Saturday 1/9, 9am 5 spots open>Booked'],
  ]) assert.equal(await heard(say, picks), want, say);
});

test('on a Thursday with next week already up, a day’s name finds the week that has it', async () => {
  await fresh(); at('2026-12-31', '11:00'); await apply(flat(await weekPlan(WEEK)), id());
  for (const [say, want, picks] of [
    ['cancel Saturday 9', 'Saturday 1/9, 9am 5 spots open>Off the site'],
    ['Saturday 1/9 9am is booked', 'Saturday 1/9, 9am 5 spots open>Booked'],
    ['cancel saturday', 'Saturday 1/9, 9am 5 spots open>Off the site; Saturday 1/9, 10am 5 spots open>Off the site; Saturday 1/9, 11am 5 spots open>Off the site'],
    ['next saturday 9 is booked', 'Saturday 1/9, 9am 5 spots open>Booked'],
    ['add saturday 1 pm', 'ASK Saturday 1/2|Saturday 1/9'],
    ['add sunday 2 pm', 'Sunday 1/3, 2pm New>5 spots open'],
    ['add monday 6 pm', 'Monday 1/4, 6pm New>5 spots open'],
    ['move saturday 9am to sunday 10am', 'Saturday 1/9, 9am Move>Sunday 1/10, 10am'],
    ['saturday 8 is booked', '! There’s no 8 on Saturday 1/9 on the site.'],
    ['sat nine is book it and wensday for is full', 'Saturday 1/9, 9am 5 spots open>Booked; ! There’s no 4 on Saturday 1/9 on the site.'],
    ['saturday 9 is booked and wensday is full', 'Saturday 1/9, 9am 5 spots open>Booked; ! I didn’t understand “wensday is full”.'],
  ]) assert.equal(await heard(say, picks), want, say);
  await apply(flat(await weekPlan('Saturday 1/2 Troy Park\n10am open')), id());
  assert.equal(await heard('saturday 10 is booked'), 'Saturday 1/2, 10am 5 spots open>Booked');
  assert.equal(await heard('saturday 9 is booked'), 'ASK Saturday 1/9');
  await reset();
});

test('half-heard or wrong: it asks or says so, and never guesses', async () => {
  for (const say of ['tuesday 3 is bucked', "don't cancel saturday 9", 'saturday 9']) assert.match(await heard(say), /^ASK Mark it booked\|Open it\|Take it off/, say);
  for (const say of ['banana', 'booked', '7 pm is booked', '3:30 pm booked', 'hey laurie here', 'friday is booked', 'move tuesday 5pm', '99 pm booked', '', '💥', '3pm '.repeat(400), 'thursday 9am open yesterday 2/30']) {
    const r = await hear(say);
    assert.ok(r.ask || r.missed.length || !r.ops.length || /^thursday/.test(say) || /^3pm/.test(say), say);
  }
  const mixed = await hear('tuesday 5pm is booked, wednesday 7pm is booked');
  assert.deepEqual([mixed.ops.length, mixed.missed.length], [1, 1]);
  assert.equal(await heard('monday 8am booked'), '! There’s no 8am on Monday 1/4 on the site.');
  assert.match(await heard('add today 9am'), /already passed/);
  assert.ok(orders('3 and 4 are booked today', '2027-01-04').every((o) => o.day === '2027-01-04' && o.verb === 'full'));
  assert.equal(await see('Tuesday 1/5 5pm'), '1 spot left', 'hearing changes nothing');
});

test('a change shows on the public list, undo puts it back, and the count she had comes back too', async () => {
  const pub = async (d, t) => (await publicWeek()).days.find((x) => x.date === d).sessions.find((s) => s.time === t);
  assert.equal((await pub('2027-01-05', '3pm')).spots, 5, '“open” starts at five');
  assert.equal((await pub('2027-01-06', '5pm')).waitlist, true);
  const c = await apply(flat(await hear('wednesday 4pm is full')), id());
  assert.equal((await pub('2027-01-06', '4pm')).booked, true);
  assert.equal((await pub('2027-01-06', '4pm')).waitlist, undefined, 'no waitlist unless she says so');
  assert.equal(await heard('wednesday 4pm is open'), 'Wednesday 1/6, 4pm Booked>2 spots left');
  await undo(c.id); await undo(c.id);
  assert.equal((await pub('2027-01-06', '4pm')).spots, 2);
  const gone = await apply(flat(await hear('cancel saturday')), id());
  assert.equal((await publicWeek()).days.some((d) => d.date === '2027-01-09'), false);
  await undo(gone.id);
  assert.equal((await publicWeek()).days.find((d) => d.date === '2027-01-09').sessions.length, 3);
  const add = await apply(flat(await hear('add sunday 2pm for 3')), id());
  await undo(add.id);
  assert.equal(await see('Sunday 1/10 2pm'), '');
});

test('two changes at once: one goes through, the other is told, and the same press twice counts once', async () => {
  const [s] = (await board()).slots.filter((x) => x.day === 'Wednesday 1/6' && x.time === '4pm');
  const op = (spots) => [{ do: 'set', slot: s.id, rev: s.rev, spots, counted: true }];
  const both = await Promise.allSettled([apply(op(1), id()), apply(op(0), id())]);
  assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(both.find((r) => r.status === 'rejected').reason.code, 'stale');
  const same = id(), tues = flat(await hear('tuesday 3 is booked'));
  await Promise.all([apply(tues, same), apply(tues, same), apply(tues, same)]);
  assert.equal((await q('select count(*)::int n from changes where id=$1', [same]))[0].n, 1);
  const adds = flat(await hear('add friday 4pm'));
  const two = await Promise.allSettled([apply(adds, id()), apply(adds, id())]);
  assert.equal(two.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await see('Friday 1/8 4pm'), '5 spots open');
  // One bad item stops the whole list
  const list = flat(await hear('saturday 9 and 10 are booked')); list[1].rev += 1;
  await assert.rejects(apply(list, id()), { code: 'stale' });
  assert.equal(await see('Saturday 1/9 9am'), '5 spots open');
  // Undo steps aside if the session has moved on
  const a = await apply(flat(await hear('saturday 9 is booked')), id()); await apply(flat(await hear('saturday 9 is open')), id());
  await assert.rejects(undo(a.id), { code: 'stale' });
});

test('junk never gets in', async () => {
  const [s] = (await board()).slots;
  for (const bad of [[], null, [{ do: 'set', slot: s.id, rev: s.rev, spots: 99 }], [{ do: 'set', slot: s.id, rev: s.rev, spots: 'x' }], [{ do: 'drop', slot: s.id, rev: s.rev }], [{ do: 'add', date: '2027-02-30', time: '10:00', spots: 1 }], [{ do: 'add', date: '2027-01-04', time: '08:00', spots: 1 }], [{ do: 'add', date: '2029-01-04', time: '08:00', spots: 1 }], [{ do: 'off', slot: "x' or 1=1", rev: 0 }], [null]]) await assert.rejects(apply(bad, id()), (e) => e.status >= 400 && e.status < 500, JSON.stringify(bad));
  await assert.rejects(apply([{ do: 'off', slot: s.id, rev: s.rev }], 'x'), { code: 'shape' });
});

test('posting the week again: only what’s different changes, and what’s missing is asked about', async () => {
  await reset();
  const again = await weekPlan(WEEK);
  assert.deepEqual([again.ops.length, again.extra.length, again.same], [0, 0, 9]);
  const p = await weekPlan(WEEK.replace('room for 2', 'booked').replace('\n11am open', '').replace('Covenant', 'Blandair').replace('4pm open', '4pm open\n6pm open'));
  assert.deepEqual(p.ops.map((o) => `${o.line.when} ${o.line.from}>${o.line.to}`), ['Monday 1/4, 6pm New>5 spots open', 'Wednesday 1/6, 4pm 2 spots left>Booked', 'Wednesday 1/6, 5pm Booked, waitlist>Booked, waitlist']);
  assert.deepEqual(p.extra.map((o) => o.line.when), ['Saturday 1/9, 11am']);
  const c = await apply([...flat(p), ...p.extra.map(({ line, ...o }) => o)], id());
  assert.equal(await see('Saturday 1/9 11am'), 'Off the site');
  assert.equal((await board()).slots.find((s) => s.day === 'Wednesday 1/6' && s.time === '4pm').place, 'Blandair Park');
  await undo(c.id);
  assert.deepEqual([(await weekPlan(WEEK)).ops.length, (await weekPlan(WEEK)).same], [0, 9]);
});

test('the site keeps its own file until the first week is posted, and after that never goes blank', async () => {
  await fresh();
  assert.deepEqual(await publicWeek(), { live: false });
  await reset(); at('2027-01-20', '10:00');
  assert.deepEqual(await publicWeek(), { live: true, days: [] }); // the page says “Ask for this week’s times”
  at('2027-01-04', '10:00');
  const r = await fetch(`${HOME}/api/week`);
  assert.match(r.headers.get('vercel-cdn-cache-control'), /max-age=1, stale-if-error=1209600/);
});

const post = (data, cookie = '', headers = {}) => fetch(`${HOME}/api/coach`, { method: 'POST', headers: { 'content-type': 'application/json', origin: HOME, cookie, ...headers }, body: JSON.stringify(data) });
const enter = async (url) => { const r = await post({ action: 'signin', key: new URL(url).searchParams.get('setup') }); return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] }; };
const mine = (cookie) => fetch(`${HOME}/api/coach`, { headers: { cookie } });
test('the setup link: works in Safari and again from the icon, runs out, and Matt can switch it off', async () => {
  const boss = await enter((await makeLink('owner', 'Owner')).url);
  const made = await (await post({ action: 'invite' }, boss.cookie)).json();
  assert.match(made.link, /\/coach\?setup=[\w-]{32}$/);
  assert.ok(!JSON.stringify(await q('select * from setups')).includes(new URL(made.link).searchParams.get('setup')), 'only a scrambled copy is kept');
  const safari = await enter(made.link), icon = await enter(made.link);
  assert.deepEqual([safari.status, icon.status, (await mine(safari.cookie)).status, (await mine(icon.cookie)).status], [200, 200, 200, 200]);
  assert.notEqual(safari.cookie, icon.cookie);
  const sees = await (await mine(icon.cookie)).json();
  assert.equal(sees.phones, undefined, 'only the owner sees the phones');
  for (const a of ['invite', 'switchoff']) assert.equal((await post({ action: a, id: sees.me.setup }, icon.cookie)).status, 403);
  at('2027-01-05', '10:01');
  assert.equal((await enter(made.link)).status, 401, 'a day after it was first opened');
  assert.equal((await mine(icon.cookie)).status, 200, 'the phone stays in');
  assert.equal((await post({ action: 'switchoff', id: sees.me.setup }, boss.cookie)).status, 200);
  assert.deepEqual([(await mine(safari.cookie)).status, (await mine(icon.cookie)).status, (await mine(boss.cookie)).status], [401, 401, 200]);
  assert.equal((await post({ action: 'do', id: id(), ops: [] }, icon.cookie)).status, 401);
  const unused = (await (await post({ action: 'invite' }, boss.cookie)).json()).link;
  at('2027-01-12', '10:02');
  assert.equal((await enter(unused)).status, 401, 'a week unopened');
  at('2027-01-04', '10:00');
});
test('the doors: no phone, no changes, and the booking half stays shut', async () => {
  for (const a of ['hear', 'week', 'do', 'undo', 'invite', 'switchoff', 'signout', 'post', 'families']) assert.equal((await post({ action: a })).status, 401, a);
  const boss = await enter((await makeLink('owner', 'Owner')).url);
  for (const a of ['post', 'send', 'families', 'answer', 'add', 'settings']) assert.equal((await post({ action: a }, boss.cookie)).status, 404, a);
  assert.equal((await post({ action: 'sendlink' })).status, 404);
  assert.equal((await post({ action: 'hear', text: '3pm booked' }, boss.cookie, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${HOME}/api/hold`, { method: 'POST', headers: { origin: HOME }, body: '{}' })).status, 400);
  const r = await (await post({ action: 'hear', text: 'tuesday 3 is booked' }, boss.cookie)).json();
  const did = await (await post({ action: 'do', id: id(), ops: r.ops.map(({ line, ...o }) => o) }, boss.cookie)).json();
  assert.equal(did.said.what, 'Tuesday 1/5, 3pm: Booked');
  assert.ok(!JSON.stringify(await q('select * from changes')).includes('is booked'), 'her words aren’t kept');
  assert.equal((await post({ action: 'signout' }, boss.cookie)).status, 200);
  assert.equal((await mine(boss.cookie)).status, 401);
  assert.equal(state({ spots: 3, counted: true }), '3 spots left');
});

test('delete takes a time off her list for good: one, a whole day, or said out loud, and Undo brings it all back', async () => {
  await reset();
  const mine = async () => (await board()).slots.filter((s) => s.date === '2027-01-09').map((s) => [s.time, s.state]);
  const all = await mine();
  const day = (await board()).slots.filter((s) => s.date === '2027-01-09');
  await apply([{ do: 'off', slot: day[2].id, rev: day[2].rev }], id());
  await q("insert into bookings (id, slot_id, status, parent, phone, keeper, created_at, changed_at) values ('del-held',$1,'held','Dana','+14105550123','Maya',now(),now()), ('del-in',$1,'confirmed','Sam','+14105550144','Ivy',now(),now())", [day[0].id]);
  for (const say of ['delete saturday', 'delete saturday 9, delete saturday 10, delete saturday 11']) assert.deepEqual((await hear(say)).ops.map((o) => [o.do, o.line.to]), [['delete', 'Deleted'], ['delete', 'Deleted'], ['delete', 'Deleted']], say);
  assert.deepEqual((await hear('cancel saturday 9')).ops.map((o) => o.do), ['off']);
  const said = await apply(flat(await hear('delete saturday')), id());
  assert.deepEqual(await mine(), []);
  assert.ok(!(await publicWeek()).days.some((d) => d.date === '2027-01-09'));
  assert.deepEqual((await q("select id, status from bookings where id like 'del-%' order by id")).map((b) => b.status), ['declined', 'confirmed']);
  await assert.rejects(apply([{ do: 'on', slot: day[0].id, rev: day[0].rev + 1 }], id()), /isn’t on the list/);
  await undo(said.id);
  assert.deepEqual(await mine(), [['9am', '4 spots left'], ['10am', all[1][1]], ['11am', 'Off the site']]);
  assert.equal((await q("select status from bookings where id='del-held'"))[0].status, 'held');
  await q("delete from bookings where id like 'del-%'");
});
test('one day changed in one Save: its own place for each time, one off, one new, and Undo takes it all back', async () => {
  await reset();
  const mine = async () => (await board()).slots.filter((s) => s.date === '2027-01-09');
  const [a, b, c] = await mine();
  const said = await apply([
    { do: 'off', slot: c.id, rev: c.rev },
    { do: 'set', slot: a.id, rev: a.rev, spots: 2, counted: true },
    { do: 'edit', slot: a.id, rev: a.rev, date: a.date, time: '08:30', level: 'red', label: '' },
    { do: 'edit', slot: b.id, rev: b.rev, place: 'Covenant Park' },
    { do: 'add', date: a.date, time: '14:00', level: 'yellow', place: 'Sports World', spots: 5, counted: false, waitlist: false },
  ], id());
  const day = (await publicWeek()).days.find((d) => d.date === '2027-01-09');
  assert.deepEqual(day.sessions.map((s) => [s.time, s.level, s.location, s.spots]), [['8:30am', 'red', 'Troy Park', 2], ['10am', 'black', 'Covenant Park', 5], ['2pm', 'yellow', 'Sports World', 5]]);
  await undo(said.id);
  assert.deepEqual((await mine()).map((s) => [s.time, s.place, s.state]), [['9am', 'Troy Park', '5 spots open'], ['10am', 'Troy Park', '5 spots open'], ['11am', 'Troy Park', '5 spots open']]);
});

test('several weeks up at once: a new one leaves the others alone, parents see them all, and a day that fits two weeks is asked about', async () => {
  await reset();
  const before = (await board()).slots.map((s) => [s.id, s.rev]);
  await apply([['2027-01-11', '15:00'], ['2027-01-13', '16:00'], ['2027-01-31', '10:00']].map(([date, time]) => ({ do: 'add', date, time, level: 'red', place: 'Troy Park', spots: 3 })), id());
  const now = (await board()).slots;
  assert.deepEqual(now.filter((s) => before.some(([i]) => i === s.id)).map((s) => [s.id, s.rev]), before);
  assert.deepEqual((await publicWeek()).days.map((d) => d.date), ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-09', '2027-01-11', '2027-01-13', '2027-01-31']);
  assert.equal(await heard('next monday 3 pm is booked'), 'ASK Monday 1/4|Monday 1/11');
  assert.equal(await heard('monday 1/11 3 pm is full'), 'Monday 1/11, 3pm 3 spots left>Booked');
  await apply([{ do: 'add', date: '2027-01-10', time: '08:00', level: 'red', place: 'Troy Park', spots: 3 }], id());
  assert.equal(await heard('move sunday 1/10 8am to thursday'), 'Sunday 1/10, 8am Move>Thursday 1/14, 8am'); // Sunday starts the week
  assert.equal(await heard('move monday 1/11 3pm to sunday 4pm'), 'Monday 1/11, 3pm Move>Sunday 1/10, 4pm');
  assert.equal(await heard('move saturday 1/9 9am to sunday'), 'Saturday 1/9, 9am Move>Sunday 1/10, 9am');
  at('2027-01-12', '10:00');
  assert.deepEqual([...new Set((await board()).past.map((s) => s.date))], ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-09', '2027-01-10', '2027-01-11']);
  assert.equal((await publicWeek()).days[0].date, '2027-01-13');
  at('2027-01-04', '10:00');
});
