import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { q, at, fresh, parent, mails, texts, hold } from './setup.js';
import * as core from '../api/_lib/core.js';
import { flush, senders } from '../api/_lib/mail.js';
import { closeDb } from '../api/_lib/db.js';

const slot = async (over = {}) => {
  await core.postWeek([{ date: '2027-01-05', time: '16:00', level: 'red', spots: 1, place: 'Troy Park', ...over }]);
  return (await q('select * from slots order by created_at desc limit 1'))[0];
};
const status = async (id) => (await q('select status from bookings where id=$1', [id]))[0]?.status;
beforeEach(async () => { await fresh(); at('2027-01-04', '10:00'); });
after(closeDb);

test('forty people tap the last spot at once: one gets it', async () => {
  const s = await slot();
  const all = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => hold(parent({ slot: s.id, phone: `410-555-${1000 + i}` }))));
  assert.equal(all.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(all.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'taken'));
  assert.equal((await mails('request')).length, 1);
});
test('a group fills to exactly its size', async () => {
  const s = await slot({ spots: 4 });
  await Promise.allSettled(Array.from({ length: 15 }, (_, i) => hold(parent({ slot: s.id, phone: `410-555-${1000 + i}` }))));
  assert.equal(await core.activeIn(q, s.id), 4);
  assert.equal((await core.publicWeek()).full, true);
});
test('the same tap sent five times books once', async () => {
  const s = await slot({ spots: 4 });
  const p = parent({ slot: s.id });
  const r = await Promise.all(Array.from({ length: 5 }, () => hold(p)));
  assert.equal(new Set(r.map((x) => x.b.id)).size, 1);
  // Booked again another way: nothing is taken, whoever is typing isn't told, and the family's inbox is
  assert.equal((await hold({ ...p, idem: 'another-key-another-key' })).b, null);
  assert.equal((await mails('already')).length, 1);
});
test('accept sends time, place and a calendar hold; nothing says confirmed before it', async () => {
  const s = await slot();
  const { b } = await hold(parent({ slot: s.id, texts: true }));
  assert.equal((await mails('confirmed')).length, 0);
  await core.answer(b.id, true);
  const [m] = await mails('confirmed');
  assert.match(m.subject, /Tuesday 1\/5 at 4pm, Troy Park/);
  assert.match(m.calendar, /METHOD:REQUEST[\s\S]*DTSTART:20270105T210000Z[\s\S]*DTEND:20270105T220000Z[\s\S]*LOCATION:Troy Park/);
  assert.match((await texts('+14105550123')).at(-1), /Maya is in! Tue 1\/5 4pm at Troy Park/);
  await core.answer(b.id, true);
  assert.equal((await mails('confirmed')).length, 1, 'pressing twice tells them once');
});
test('no place, no confirmation', async () => {
  const s = await slot({ place: 'TBD', spots: 2 });
  const { b } = await hold(parent({ slot: s.id }));
  await assert.rejects(core.answer(b.id, true), { code: 'place' });
  assert.equal(await status(b.id), 'held');
  await core.answer(b.id, true, { place: 'Covenant Park' });
  assert.equal(await status(b.id), 'confirmed');
  assert.equal((await mails('moved')).length, 0);
});
test('a decline reopens the spot and tells the parent why', async () => {
  const s = await slot();
  const { b } = await hold(parent({ slot: s.id }));
  assert.equal((await core.publicWeek()).days[0].sessions[0].booked, true);
  await core.answer(b.id, false, { reason: 'Red group is a better fit' });
  assert.equal((await core.publicWeek()).days[0].sessions[0].spots, 1);
  assert.match((await mails('declined'))[0].body_text, /Red group is a better fit/);
});
test('decline and keep it closed', async () => {
  const s = await slot();
  const { b } = await hold(parent({ slot: s.id }));
  await core.answer(b.id, false, { keepClosed: true });
  assert.equal((await core.publicWeek()).days[0].sessions[0].booked, true);
});
test('a freed spot goes to the waitlist first, then down the line', async () => {
  const s = await slot();
  const a = (await hold(parent({ slot: s.id }))).b;
  const w1 = (await hold(parent({ slot: s.id, phone: '410-555-2001', keeper: 'Leo', waitlist: true }))).b;
  const w2 = (await hold(parent({ slot: s.id, phone: '410-555-2002', keeper: 'Ava', waitlist: true }))).b;
  await core.parentAct(a.id, 'cancel');
  assert.equal(await status(w1.id), 'offered');
  await assert.rejects(hold(parent({ slot: s.id, phone: '410-555-2003' })), { code: 'taken' });
  at('2027-01-04', '13:01'); await core.tick();
  assert.equal(await status(w1.id), 'passed');
  assert.equal(await status(w2.id), 'offered');
  await core.parentAct(w2.id, 'take');
  assert.equal(await status(w2.id), 'held');
  await assert.rejects(core.parentAct(w1.id, 'take'), { code: 'gone' });
});
test('an offer made at night waits for morning', async () => {
  const s = await slot();
  at('2027-01-04', '22:00');
  const a = (await hold(parent({ slot: s.id }))).b;
  const w = (await hold(parent({ slot: s.id, phone: '410-555-2001', keeper: 'Leo', waitlist: true }))).b;
  await core.parentAct(a.id, 'cancel');
  at('2027-01-05', '02:00'); await core.tick();
  assert.equal(await status(w.id), 'offered');
});
test('no answer: a reminder, then it counts as yes', async () => {
  const s = await slot();
  const { b } = await hold(parent({ slot: s.id }));
  at('2027-01-04', '14:01'); await core.tick(); await core.tick();
  assert.equal((await mails('nudge')).length, 1);
  at('2027-01-04', '22:01'); await core.tick(); assert.equal(await status(b.id), 'held', 'her time never runs out overnight');
  at('2027-01-05', '09:01'); await core.tick();
  assert.equal(await status(b.id), 'confirmed');
});
test('no answer and no place: it stays held and Laurie is asked for the place', async () => {
  const s = await slot({ place: '' });
  const { b } = await hold(parent({ slot: s.id }));
  at('2027-01-05', '09:01'); await core.tick();
  assert.equal(await status(b.id), 'held');
  await core.changeSlot({ slot: s.id, place: 'Troy Park' });
  assert.equal(await status(b.id), 'confirmed', 'the place was all it was waiting for');
});
test('no answer can also mean no', async () => {
  await q("update settings set no_answer='release'");
  const s = await slot();
  const { b } = await hold(parent({ slot: s.id }));
  at('2027-01-05', '09:01'); await core.tick();
  assert.equal(await status(b.id), 'released');
});
test('a daytime deadline is left alone, and an early session still gets its answer before it starts', async () => {
  const s = await slot({ spots: 2 });
  at('2027-01-04', '07:00');
  const { b } = await hold(parent({ slot: s.id }));
  assert.equal(b.answer_by.toISOString(), '2027-01-05T00:00:00.000Z', '7pm the same day');
  const early = await slot({ time: '08:00' });
  at('2027-01-04', '18:00');
  const { b: e } = await hold(parent({ slot: early.id, phone: '410-555-0177', email: 'e@example.com' }));
  assert.ok(+e.answer_by < +early.starts_at);
});
test('accept and the clock racing never confirms and declines', async () => {
  const s = await slot();
  const { b } = await hold(parent({ slot: s.id }));
  at('2027-01-04', '22:01');
  await Promise.all([core.answer(b.id, false), core.tick(), core.answer(b.id, true), core.parentAct(b.id, 'cancel')]);
  const n = (await mails('confirmed')).length + (await mails('declined')).length + (await mails('cancelled')).length;
  const st = await status(b.id);
  assert.ok(['declined', 'cancelled'].includes(st) || n === 1, `${st} ${n}`);
  assert.ok(n <= 2);
});
test('moving a session moves the calendar hold; calling it off takes it away', async () => {
  const s = await slot({ spots: 2 });
  const { b } = await hold(parent({ slot: s.id }));
  await core.answer(b.id, true);
  const first = (await mails('confirmed'))[0].calendar;
  await core.changeSlot({ slot: s.id, time: '17:00', place: 'Covenant Park' });
  const [m] = await mails('moved');
  const seq = (c) => +c.match(/SEQUENCE:(\d+)/)[1], uid = (c) => c.match(/UID:(\S+)/)[1];
  assert.equal(uid(m.calendar), uid(first)); assert.ok(seq(m.calendar) > seq(first));
  assert.match(m.calendar, /DTSTART:20270105T220000Z/);
  await core.changeSlot({ slot: s.id, off: true, reason: 'Lightning' });
  const [c] = await mails('calledoff');
  assert.match(c.calendar, /METHOD:CANCEL[\s\S]*STATUS:CANCELLED/); assert.ok(seq(c.calendar) > seq(m.calendar));
  assert.equal((await core.publicWeek()).days.length, 0);
});
test('posting again keeps bookings and means "this many more"', async () => {
  const s = await slot({ spots: 3 });
  await hold(parent({ slot: s.id }));
  assert.deepEqual(await core.postWeek([{ date: '2027-01-05', time: '16:00', level: 'red', spots: 2, place: '' }, { date: '2027-01-06', time: '16:00', level: 'all', spots: 5 }]), { added: 1, updated: 1 });
  const wk = await core.publicWeek();
  assert.equal(wk.days[0].sessions[0].spots, 2); assert.equal(wk.days[0].location, 'Troy Park');
  await Promise.all([1, 2].map(() => core.postWeek([{ date: '2027-01-07', time: '16:00', level: 'all', spots: 5 }])));
  assert.equal((await q("select count(*)::int n from slots where starts_at > '2027-01-07'"))[0].n, 1, 'two taps on Post make one session');
});
test('names that could be links, bad addresses and robots are refused', async () => {
  const s = await slot();
  for (const bad of [{ keeper: 'win.com' }, { keeper: 'http://x' }, { parent: '<b>x</b>' }, { parent: '' }, { email: 'a@b' }, { email: 'a@b.com, c@d.com' }, { phone: '12' }, { grade: '99' }, { website: 'x' }, { idem: '' }, { keeper: 'x'.repeat(61) }]) await assert.rejects(hold(parent({ slot: s.id, ...bad })), { status: 400 }, JSON.stringify(bad));
  for (const good of ["Zoë", "O’Brien", 'Mary-Kate', 'José Luis']) assert.equal(core.checkName(good, 'x', 'x'), good);
  await assert.rejects(hold(parent({ slot: { a: 1 } })), { code: 'gone' });
});
test('closed two hours before', async () => {
  const s = await slot();
  at('2027-01-05', '14:01');
  await assert.rejects(hold(parent({ slot: s.id })), { code: 'late' });
});
test('one family can hold ten, not eleven', async () => {
  await core.postWeek(Array.from({ length: 11 }, (_, i) => ({ date: '2027-01-06', time: `${String(8 + i).padStart(2, '0')}:00`, level: 'all', spots: 5 })));
  const slots = await q('select id from slots order by starts_at');
  for (const s of slots.slice(0, 10)) await hold(parent({ slot: s.id, email: 'same@example.com' }));
  await assert.rejects(hold(parent({ slot: slots[10].id, email: 'same@example.com' })), { code: 'many' });
});
test('Sunday: reminder at 3, email at 6, once, and only what is open', async () => {
  await core.addFamilies('Pat <pat@example.com>, sam@example.com; PAT@example.com');
  at('2027-01-10', '15:10'); await core.tick();
  assert.equal((await mails('noweek')).length, 1);
  await core.postWeek([{ date: '2027-01-12', time: '16:00', level: 'red', spots: 1, place: 'Troy Park' }, { date: '2027-01-12', time: '17:00', level: 'black', spots: 3 }]);
  const wk = await core.publicWeek();
  at('2027-01-10', '17:59'); await core.tick(); assert.equal((await mails('week')).length, 0);
  at('2027-01-10', '18:00'); await Promise.all([core.tick(), core.tick()]); await core.tick();
  const sent = await mails('week');
  assert.equal(sent.length, 2);
  for (const s of wk.days[0].sessions) assert.ok(sent[0].body_text.includes(`hold=${s.id}`), 'the email lists what the site lists');
  assert.ok(!sent[0].body_html.includes('sam@example.com'), 'nobody sees anyone else');
});
test('Sunday across the clock change still goes at 6 Eastern', async () => {
  await core.addFamilies('pat@example.com');
  at('2027-03-14', '10:00');
  await core.postWeek([{ date: '2027-03-16', time: '16:00', level: 'red', spots: 1 }]);
  at('2027-03-14', '17:30'); await core.tick(); assert.equal((await mails('week')).length, 0);
  at('2027-03-14', '18:00'); await core.tick(); assert.equal((await mails('week')).length, 1);
});
test('skip this Sunday, and unsubscribed stays unsubscribed', async () => {
  await core.addFamilies('pat@example.com');
  await core.postWeek([{ date: '2027-01-12', time: '16:00', level: 'red', spots: 1 }]);
  await core.skipSunday(true);
  at('2027-01-10', '18:00'); await core.tick(); assert.equal((await mails('week')).length, 0);
  await q('update families set unsub_at=now()');
  assert.deepEqual(await core.addFamilies('pat@example.com'), { added: 0, already: 1 });
  await assert.rejects(async () => { if (!(await core.sendWeek())) throw new Error('none sent'); }, /none sent/);
});
test('a failed email is tried again, gives up in the end, and Laurie sees it', async () => {
  process.env.MAIL_MODE = 'live';
  const real = senders.email; let tries = 0;
  senders.email = async (m) => { tries++; if (m.kind === 'held') throw new Error('http 500'); };
  try {
    const s = await slot();
    await hold(parent({ slot: s.id }));
    await flush(); assert.equal((await mails('request'))[0].status, 'sent'); assert.equal((await mails('held'))[0].status, 'queued');
    await flush(); assert.equal(tries, 2, 'not again straight away');
    for (const [d, t] of [['2027-01-04', '10:02'], ['2027-01-04', '10:20'], ['2027-01-04', '11:30'], ['2027-01-04', '16:00'], ['2027-01-05', '08:00']]) { at(d, t); await flush(); }
    assert.equal((await mails('held'))[0].status, 'failed');
    const wk = await core.coachWeek();
    assert.equal(wk.failed[0].keeper, 'Maya'); assert.equal(wk.failed[0].phone, '+14105550123');
  } finally { senders.email = real; process.env.MAIL_MODE = 'standin'; }
});
test('two servers sending at once never send twice', async () => {
  process.env.MAIL_MODE = 'live';
  const real = senders.email; const seen = [];
  senders.email = async (m) => { await new Promise((r) => setTimeout(r, 15)); seen.push(m.id); };
  try {
    const s = await slot({ spots: 10 });
    for (let i = 0; i < 6; i++) await hold(parent({ slot: s.id, phone: `410-555-${3000 + i}` }));
    await Promise.all([flush(20), flush(20), flush(20)]);
    assert.equal(seen.length, 12); assert.equal(new Set(seen).size, 12);
  } finally { senders.email = real; process.env.MAIL_MODE = 'standin'; }
});
test('if the clock was down for days, nobody hears about a session that already happened', async () => {
  const s = await slot();
  await hold(parent({ slot: s.id }));
  at('2027-01-08', '10:00'); await core.tick();
  assert.equal((await mails('confirmed')).length, 0); assert.equal((await mails('nudge')).length, 0);
});
test('details are gone 30 days after the session', async () => {
  const s = await slot();
  await hold(parent({ slot: s.id })); await flush();
  at('2027-02-03', '10:00'); await core.tick(); assert.equal((await q('select count(*)::int n from bookings'))[0].n, 1);
  at('2027-02-05', '10:00'); await core.tick();
  assert.equal((await q('select count(*)::int n from bookings'))[0].n, 0);
  assert.equal((await q('select count(*)::int n from outbox'))[0].n, 0);
});

test('a session with no place never borrows the day’s', async () => {
  await fresh(); at('2027-01-04', '12:00');
  await core.postWeek([{ date: '2027-01-05', time: '16:00', level: 'black', spots: 3, place: 'Troy Park' }, { date: '2027-01-05', time: '17:00', level: 'red', spots: 1 }]);
  const [d] = (await core.publicWeek()).days;
  assert.equal(d.location, 'Troy Park');
  assert.deepEqual(d.sessions.map((s) => s.location), ['Troy Park', 'Location to come']);
  assert.match(d.sessions[1].about, /Location to come/);
});

test('the form can’t be pointed at a stranger over and over', async () => {
  const s = await slot({ spots: 20 }); let n = 0;
  for (let i = 0; i < 15; i++) { try { const { b } = await hold(parent({ slot: s.id, email: 'victim@example.com', phone: '410-555-0177', texts: true })); await core.parentAct(b.id, 'cancel'); n++; } catch (e) { assert.equal(e.code, 'slow'); } }
  assert.equal(n, 12);
  await assert.rejects(hold(parent({ slot: s.id, keeper: 'Call Bank Security now please' })), { code: 'field' });
});
test('posting the same week twice doesn’t add spots', async () => {
  const list = [{ date: '2027-01-05', time: '16:00', level: 'red', spots: 1, place: 'Troy Park' }];
  await core.postWeek(list, 'draft-00000001');
  const [s] = await q('select id from slots');
  await hold(parent({ slot: s.id }));
  assert.equal((await core.postWeek(list, 'draft-00000001')).again, true);
  await assert.rejects(hold(parent({ slot: s.id, keeper: 'Zoe', phone: '410-555-0188' })), { code: 'taken' });
});
test('news that was overtaken isn’t sent', async () => {
  const s = await slot(); const { b } = await hold(parent({ slot: s.id }));
  await core.answer(b.id, true); await core.changeSlot({ slot: s.id, time: '17:00' }); await core.changeSlot({ slot: s.id, off: true });
  await flush(50);
  assert.deepEqual((await q("select kind, status from outbox where to_addr like 'dana%' order by id")).map((r) => `${r.kind} ${r.status}`), ['held skipped', 'confirmed skipped', 'moved skipped', 'calledoff standin']);
});
test('messages that are stuck show up for Laurie within the hour', async () => {
  const s = await slot(); await hold(parent({ slot: s.id }));
  process.env.MAIL_MODE = 'live'; const real = senders.email; senders.email = async () => { throw new Error('http 401'); };
  try { await flush(10); } finally { senders.email = real; process.env.MAIL_MODE = 'standin'; }
  assert.equal((await core.coachWeek()).late, 0);
  at('2027-01-04', '11:30'); assert.ok((await core.coachWeek()).late > 0);
});
test('nobody can put someone back on the Sunday list but themselves', async () => {
  const s = await slot({ spots: 5 });
  await core.addFamilies('gone@example.com'); await q('update families set unsub_at=now()');
  await hold(parent({ slot: s.id, email: 'gone@example.com', weekly: true }));
  assert.ok((await q('select unsub_at from families'))[0].unsub_at);
});
test('sent by hand on Saturday, the Sunday email doesn’t go again', async () => {
  at('2027-01-09', '19:00'); await slot({ date: '2027-01-12' }); await core.addFamilies('a@example.com');
  await core.sendWeek(); at('2027-01-10', '18:10'); await core.tick();
  assert.equal((await mails('week')).length, 1);
});

// ---------- Families nobody has seen before ----------
test('a new family’s spot is held at once, but it isn’t theirs, and Laurie isn’t asked, until they tap', async () => {
  const s = await slot(); const { b, status: told } = await core.hold(parent({ slot: s.id, weekly: true, texts: true }));
  assert.equal(told, 'held');
  assert.equal((await core.publicWeek()).days[0].sessions[0].booked, true);
  assert.equal((await mails('request')).length, 0);
  assert.match((await mails('check'))[0].subject, /One tap to keep it/);
  assert.match((await texts('+14105550123'))[0], /Text TAKE to keep it/);
  assert.equal((await q('select 1 from families')).length, 0); // nor signed up for anything
  await core.parentAct(b.id, 'take', { mailed: true });
  assert.equal(await status(b.id), 'held');
  assert.equal((await mails('request')).length, 1);
  assert.equal((await q('select 1 from families')).length, 1);
  // From then on it's one step
  const t = await slot({ time: '17:00' });
  assert.equal((await core.hold(parent({ slot: t.id, email: b.email }))).b.status, 'held');
});
test('an invented booking never turns into a yes, and gives the spot back in 2 hours', async () => {
  const s = await slot(); const { b } = await core.hold(parent({ slot: s.id }));
  at('2027-01-04', '11:30'); await core.tick(); assert.equal(await status(b.id), 'offered');
  at('2027-01-04', '12:00'); await core.tick(); assert.equal(await status(b.id), 'passed');
  at('2027-01-05', '09:30'); await core.tick();
  assert.equal((await mails('confirmed')).length + (await mails('request')).length, 0);
  assert.equal((await core.publicWeek()).days[0].sessions[0].spots, 1);
  await assert.rejects(core.parentAct(b.id, 'take', { mailed: true }), { code: 'gone' });
});
test('strangers can’t fill the week, and families Laurie knows still get in', async () => {
  const s = await slot({ spots: 20 }); await core.addFamilies('known@example.com');
  const r = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => core.hold(parent({ slot: s.id, phone: `410-555-${4000 + i}` }))));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 12);
  assert.ok(r.filter((x) => x.status === 'rejected').every((x) => x.reason.code === 'slow'));
  assert.equal((await core.hold(parent({ slot: s.id, email: 'known@example.com', phone: '410-555-0166' }))).b.status, 'held');
});
test('the form answers a stranger the same way whether or not a child is booked', async () => {
  const s = await slot({ spots: 3 }); const p = parent({ slot: s.id });
  const { b } = await hold(p); await core.answer(b.id, true);
  const probe = async (over) => { const { status: told } = await core.hold(parent({ slot: s.id, ...over })); return told; };
  assert.equal(await probe({ email: p.email }), 'held');              // the parent's address, Maya
  assert.equal(await probe({ email: 'someone@example.com' }), 'held'); // the parent's phone, Maya
  assert.equal(await probe({ email: 'nobody@example.com', phone: '410-555-0199' }), 'held'); // neither
  const told = await mails('already');
  assert.deepEqual(told.map((m) => m.to_addr), [p.email]); // once a day, and only to the family
  assert.equal(await status(b.id), 'confirmed');
  assert.equal((await q("select status from outbox where kind='confirmed' and channel='email'"))[0].status, 'queued');
  await flush(50);
  assert.equal((await mails('confirmed'))[0].status, 'standin'); // the note about it never pushes the real confirmation aside
});
test('a new family on the waitlist proves their address by taking the spot', async () => {
  const s = await slot(); const { b: a } = await hold(parent({ slot: s.id }));
  const { b: w } = await core.hold(parent({ slot: s.id, keeper: 'Leo', phone: '410-555-2001', waitlist: true }));
  assert.equal(w.status, 'waiting');
  await core.parentAct(a.id, 'cancel'); assert.equal(await status(w.id), 'offered');
  await core.parentAct(w.id, 'take', { mailed: true });
  assert.equal((await q('select proof from bookings where id=$1', [w.id]))[0].proof, 'yes');
});
