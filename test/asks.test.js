// The small version's requests: a family asks, Laurie's phone hears, she answers; and keepers she adds or takes off herself
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes, createPublicKey, verify } from 'node:crypto';
import { q, at, fresh } from './setup.js';
delete process.env.BOOKING;
const { start } = await import('./serve.js');
const { hear, weekPlan } = await import('../api/_lib/hear.js');
const { apply, undo, board } = await import('../api/_lib/board.js');
const { publicWeek } = await import('../api/_lib/core.js');
const { ask, giveBack, look, tidy } = await import('../api/_lib/asks.js');
const { seal, keep, alert, publicKey, pass } = await import('../api/_lib/push.js');
const { makeLink, enter, switchOff, scramble } = await import('../api/_lib/door.js');
const { closeDb } = await import('../api/_lib/db.js');

const HOME = 'http://localhost:3997';
let server, n = 0;
const id = () => `asks-test-${String(++n).padStart(12, '0')}`;
const flat = (p) => p.ops.flatMap(({ also = [], line, ...o }) => [o, ...also]);
const WEEK = `Monday Troy Park
3pm HS room for 3
4pm middle school room for 1
Tuesday Troy Park
3pm open
4pm room for 2
Saturday Covenant Park
9am room for 2
10am booked waitlist`;
const reset = async () => { await fresh(); at('2027-01-04', '10:00'); await apply(flat(await weekPlan(WEEK)), id()); };
const slot = async (when) => (await board()).slots.find((x) => `${x.day} ${x.time}` === when);
const sees = async (when) => { const s = await slot(when); return `${s.state}: ${s.people.map((p) => `${p.keeper} ${p.status}`).join(', ')}`; };
const pub = async (d, t) => (await publicWeek()).days.find((x) => x.date === d).sessions.find((s) => s.time === t);
const say = async (text, picks) => { const r = await hear(text, picks); return r.ask ? `ASK ${r.ask.options.map((o) => o.label).join('|')}` : [...r.ops.map((o) => `${o.line.when} ${o.line.from}>${o.line.to}`), ...r.missed.map((m) => `! ${m}`)].join('; '); };
const go = async (text, picks) => apply(flat(await hear(text, picks)), id());
const sent = [];
const fine = { get: async (url, o) => { sent.push({ url, ...o }); return { status: 201 }; } };
const family = async (when, over = {}) => ask({ slot: (await slot(when)).id, idem: id(), keeper: 'Maya', grade: '7', parent: 'Dana Reed', phone: '410-555-0123', ...over }, fine);
const phone = () => { const e = createECDH('prime256v1'), auth = randomBytes(16); e.generateKeys(); return { e, auth, sub: { endpoint: `https://web.push.apple.com/${randomBytes(12).toString('hex')}`, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } } }; };
const open = (p, body) => { // what the phone itself does with an alert
  const salt = body.subarray(0, 16), theirs = body.subarray(21, 86), h = (k, s, i, l) => Buffer.from(hkdfSync('sha256', k, s, i, l));
  const ikm = h(p.e.computeSecret(theirs), p.auth, Buffer.concat([Buffer.from('WebPush: info\0'), p.e.getPublicKey(), theirs]), 32);
  const d = createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(body.subarray(-16));
  const t = Buffer.concat([d.update(body.subarray(86, -16)), d.final()]);
  assert.equal(t.at(-1), 2);
  return JSON.parse(t.subarray(0, -1));
};
before(async () => { await reset(); server = await start(3997); });
after(async () => { server.close(); await closeDb(); });

test('an alert is sealed the way the standard’s own example is, and signed', () => {
  const b = (x) => Buffer.from(x, 'base64url');
  assert.equal(seal('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { salt: b('DGv6ra1nlYgDCS1FRnbzlw'), own: b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') }).toString('base64url'),
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'); // RFC 8291, section 5
  const [, t, k] = pass('https://web.push.apple.com/abc').match(/^vapid t=(.+), k=(.+)$/), [h, c, s] = t.split('.'), raw = b(k);
  assert.equal(k, publicKey());
  assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } }), dsaEncoding: 'ieee-p1363' }, b(s)));
  assert.equal(JSON.parse(b(c)).aud, 'https://web.push.apple.com');
});

test('a request holds the spot, reaches her phone without a name on it, and Approve locks it in', async () => {
  const key = new URL((await makeLink('laurie', 'Laurie’s phone')).url).searchParams.get('setup');
  assert.equal((await publicWeek()).ask, undefined, 'no form that sends to nobody');
  const h = scramble(await enter(key)), p = phone();
  assert.equal((await publicWeek()).ask, true);
  await keep(h, p.sub); sent.length = 0;
  const r = await family('Monday 1/4 4pm');
  assert.equal(r.status, 'held');
  assert.equal(await sees('Monday 1/4 4pm'), '1 spot left: Maya held');
  const held = await pub('2027-01-04', '4pm');
  assert.deepEqual([held.spots, held.booked, held.asked], [1, undefined, true], 'the number waits for her answer, and nobody else can ask for it');
  assert.equal(sent.length, 1);
  const note = open(p, sent[0].body);
  assert.deepEqual([note.title, note.body, note.count], ['New request', 'Monday 1/4, 4pm, Red group. Tap to approve or decline.', 1]);
  assert.ok(!/maya|dana|555/i.test(JSON.stringify(note)));
  assert.ok(!sent[0].body.includes('Monday'));
  await assert.rejects(family('Monday 1/4 4pm', { keeper: 'Zoe', phone: '410-555-0177' }), (e) => e.code === 'taken' && /already asked for the last spot/.test(e.message));
  const heard = await hear('approve');
  assert.deepEqual([heard.now, heard.ops.length], [true, 1]);
  const c = await apply(flat(heard), id());
  assert.equal(c.what, 'Maya is in for Monday 1/4, 4pm');
  assert.equal((await look(r.t.split('.')[0])).b.status, 'confirmed');
  await assert.rejects(apply([{ do: 'no', person: r.t.split('.')[0] }], id()), { code: 'stale' });
  assert.equal((await pub('2027-01-04', '4pm')).booked, true);
  await undo(c.id);
  assert.equal(await sees('Monday 1/4 4pm'), '1 spot left: Maya held');
  await go('decline maya');
  assert.equal(await sees('Monday 1/4 4pm'), '1 spot left: ');
  // A phone that turned alerts off, or was switched off, gets nothing more
  await alert({ title: 'x' }, { get: async () => ({ status: 410 }) });
  assert.equal((await q('select count(*)::int n from pushes'))[0].n, 0);
  await keep(h, p.sub); await switchOff((await q('select setup_id from devices where h=$1', [h]))[0].setup_id); sent.length = 0;
  await alert({ title: 'x' }, fine); assert.equal(sent.length, 0);
  for (const bad of [{ endpoint: 'https://evil.example/x', keys: p.sub.keys }, { endpoint: 'https://web.push.apple.com.evil.example/x', keys: p.sub.keys }, { endpoint: 'http://web.push.apple.com/x', keys: p.sub.keys }, null]) await assert.rejects(keep(h, bad), { code: 'shape' });
});

test('the last spot, asked for by twelve families at once, goes to one', async () => {
  const s = await slot('Monday 1/4 4pm');
  const all = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => ask({ slot: s.id, idem: id(), keeper: 'Kit', grade: '6', parent: 'Pat Lee', phone: `410-555-01${10 + i}` }, fine)));
  assert.equal(all.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(all.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'taken'));
  // The same press twice is one request, and asking again never says a keeper is already in
  const idem = id(), one = await family('Tuesday 1/5 4pm', { idem }), two = await family('Tuesday 1/5 4pm', { idem }), three = await family('Tuesday 1/5 4pm');
  assert.equal(one.t, two.t);
  assert.deepEqual([three.status, (await look(three.t.split('.')[0])).b.status], ['held', 'held'], 'it looks like any other request');
  assert.equal(await sees('Tuesday 1/5 4pm'), '2 spots left: Maya held');
  // The parent gives it back, and her phone hears
  await giveBack(one.t.split('.')[0], fine); await giveBack(one.t.split('.')[0], fine);
  assert.equal(await sees('Tuesday 1/5 4pm'), '2 spots left: ');
  for (const bad of [{ keeper: 'www.x.com' }, { phone: '12' }, { grade: 'x' }, { parent: '' }, { website: 'x' }, { idem: 'x' }, { slot: 'nope' }]) await assert.rejects(family('Tuesday 1/5 4pm', bad), (e) => e.status >= 400 && e.status < 500, JSON.stringify(bad));
});

test('an approved spot can be cancelled on the site until 24 hours before, and a request any time', async () => {
  await reset();
  const yes = async (when, over) => { const f = await family(when, over), x = f.t.split('.')[0]; await apply([{ do: 'yes', person: x }], id()); return x; };
  const st = async (x) => (await look(x)).b.status;
  const far = await yes('Tuesday 1/5 4pm'), near = await yes('Tuesday 1/5 4pm', { keeper: 'Kit' });
  assert.deepEqual([await st(far), await st(near)], ['confirmed', 'confirmed']);
  assert.equal((await pub('2027-01-05', '4pm')).soon, undefined);
  at('2027-01-04', '16:00'); await giveBack(far, fine); assert.equal(await st(far), 'cancelled', 'exactly a day before still works');
  at('2027-01-04', '16:01');
  assert.equal((await pub('2027-01-05', '4pm')).soon, true);
  await assert.rejects(giveBack(near, fine), (e) => e.code === 'soon' && /text Laurie at \(908\) 338-7026/.test(e.message));
  assert.equal(await st(near), 'confirmed', 'nothing changed');
  // Not answered yet: it can go at the last minute
  const asked = (await family('Tuesday 1/5 4pm', { keeper: 'Zoe' })).t.split('.')[0];
  await giveBack(asked, fine); assert.equal(await st(asked), 'cancelled');
  // Laurie still can, from her page
  await go('Kit cancelled Tuesday 4pm'); assert.equal(await st(near), 'cancelled');
});

test('she adds and takes off by name, and sees it in full first', async () => {
  await reset();
  for (const [text, want, picks] of [
    ['add Emma to Monday 4 pm', 'Monday 1/4, 4pm 1 spot left>Emma is in, booked'],
    ['add emma to monday at 4', 'Monday 1/4, 4pm 1 spot left>Emma is in, booked'],
    ['put Emma in Saturday 9', 'Saturday 1/9, 9am 2 spots left>Emma is in, 1 spot left'],
    ['Add Emma and Zoe to Saturday 9am', 'Saturday 1/9, 9am 2 spots left>Emma is in, 1 spot left; Saturday 1/9, 9am 1 spot left>Zoe is in, booked'],
    ['add Emma to the 3 pm', 'ASK Monday 1/4, 3pm, Black group|Tuesday 1/5, 3pm'],
    ['add Emma', '! Which session is Emma in? Say the day and time too, like “add Emma to Monday 4 pm”.'],
    ['add Emma to Friday 4pm', '! There’s no session on Friday at 4pm on the site.'],
    ['add Emma to Saturday 10', 'ASK Put on the waitlist|Add anyway'],
    ['add Emma to Saturday 10', 'Saturday 1/9, 10am Booked, waitlist>Emma on the waitlist', ['wait']],
    ['add Emma to the waitlist for Saturday 10', 'Saturday 1/9, 10am Booked, waitlist>Emma on the waitlist'],
    ['add Emma to Saturday 10', 'Saturday 1/9, 10am Booked, waitlist>Emma is in', ['anyway']],
    ['Emma cancelled Monday 4 pm', '! I don’t see Emma in any session. If you never added the name, tap the session and open a spot.'],
    ['approve', '! No requests are waiting for an answer.'],
    // These are still about sessions
    ['add Sunday 2 pm open, for 3', 'Sunday 1/10, 2pm New>3 spots left'],
    ['cancel Saturday 9', 'Saturday 1/9, 9am 2 spots left>Off the site'],
    ['no 9 on saturday', 'Saturday 1/9, 9am 2 spots left>Off the site'],
    ['3 o’clock tuesday is booked', 'Tuesday 1/5, 3pm 5 spots open>Booked'],
  ]) assert.equal(await say(text, picks), want, text);
  await go('add Emma to Monday 4 pm'); await go('add Emma to Saturday 9'); await go('add Zoe to Saturday 9');
  assert.equal((await pub('2027-01-04', '4pm')).booked, true);
  assert.ok(!/emma|zoe/i.test(JSON.stringify(await publicWeek())), 'names never leave her page');
  for (const [text, want, picks] of [
    ['Emma cancelled Monday 4 pm', 'Monday 1/4, 4pm Booked, waitlist>Emma is out, 1 spot left'],
    ['emma can’t make it saturday', 'Saturday 1/9, 9am Booked, waitlist>Emma is out, 1 spot left'],
    ['take Emma off Monday', 'Monday 1/4, 4pm Booked, waitlist>Emma is out, 1 spot left'],
    ['Emma’s mom cancelled monday at 4', 'Monday 1/4, 4pm Booked, waitlist>Emma is out, 1 spot left'],
    ['Emma cancelled', 'ASK Monday 1/4, 4pm, Emma|Saturday 1/9, 9am, Emma'],
    ['remove Zoey', 'ASK Zoe'],
    ['remove Zoey', 'Saturday 1/9, 9am Booked, waitlist>Zoe is out, 1 spot left', ['Zoe']],
    ['someone cancelled Saturday 9', 'ASK Saturday 1/9, 9am, Emma|Saturday 1/9, 9am, Zoe'],
    ['Emma cancelled Tuesday 3', '! Emma isn’t in a session Tuesday at 3. I have Monday 1/4, 4pm and Saturday 1/9, 9am.'],
    ['add Emma to Monday 4 pm', '! Emma is already in Monday 1/4, 4pm. If this is a different Emma, add the first letter of the last name.'],
    ['Emma cancelled Monday 4, add Kate to Monday 4', 'Monday 1/4, 4pm Booked, waitlist>Emma is out, 1 spot left; Monday 1/4, 4pm 1 spot left>Kate is in, booked'],
    ['Emily and her sister cancelled Monday 4', '! I didn’t understand “Emily”.; ! I didn’t understand “her”, so I left that session alone.'],
    ['add May to Monday 3 pm', 'Monday 1/4, 3pm 3 spots left>May is in, 2 spots left'],
    ['cancel Bartholomew from Monday', '! I don’t see Bartholomew in any session. If you never added the name, tap the session and open a spot.'],
  ]) assert.equal(await say(text, picks), want, text);
});

test('a last-minute cancel opens the spot, the waitlist can have it, and Undo puts it all back', async () => {
  await go('add Emma to Saturday 10', ['wait']);
  const was = await go('Emma cancelled Monday 4 pm');
  assert.equal(was.what, 'Emma is out of Monday 1/4, 4pm');
  assert.equal((await pub('2027-01-04', '4pm')).spots, 1);
  await undo(was.id);
  assert.equal(await sees('Monday 1/4 4pm'), 'Booked, waitlist: Emma confirmed');
  const s = await slot('Saturday 1/9 10am');
  await assert.rejects(apply([{ do: 'give', person: s.people[0].id }], id()), { code: 'full' });
  await apply([{ do: 'set', slot: s.id, rev: s.rev, spots: 1, counted: true }], id());
  const g = await apply([{ do: 'give', person: s.people[0].id }], id());
  assert.equal(await sees('Saturday 1/9 10am'), 'Booked, waitlist: Emma confirmed');
  await undo(g.id);
  assert.equal(await sees('Saturday 1/9 10am'), '1 spot left: Emma waiting');
  const add = await go('add Lena to Tuesday 4'); await undo(add.id);
  assert.equal(await sees('Tuesday 1/5 4pm'), '2 spots left: ');
  // "Add anyway" to a full one doesn't open a spot for anyone else
  const over = await apply([{ do: 'join', slot: (await slot('Monday 1/4 4pm')).id, keeper: 'Kate', over: 'anyway' }], id());
  assert.equal(await sees('Monday 1/4 4pm'), 'Booked, waitlist: Emma confirmed, Kate confirmed');
  await undo(over.id);
  await assert.rejects(apply([{ do: 'join', slot: (await slot('Monday 1/4 4pm')).id, keeper: 'Kate' }], id()), { code: 'full' });
  // Two phones take the same keeper off
  const [m] = (await slot('Monday 1/4 4pm')).people, both = await Promise.allSettled([apply([{ do: 'leave', person: m.id }], id()), apply([{ do: 'leave', person: m.id }], id())]);
  assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1);
});

test('numbers she sets are what’s left, whoever is already in', async () => {
  await reset();
  await go('add Emma to Monday 3 pm'); // room for 3
  assert.equal(await sees('Monday 1/4 3pm'), '2 spots left: Emma confirmed');
  await go('monday 3 pm is full'); assert.equal(await sees('Monday 1/4 3pm'), 'Booked: Emma confirmed');
  await go('Emma cancelled monday 3'); assert.equal(await sees('Monday 1/4 3pm'), '1 spot left: ');
  await family('Monday 1/4 3pm', { phone: '410-555-0188' });
  await go('monday 3 pm for 2'); assert.equal(await sees('Monday 1/4 3pm'), '2 spots left: Maya held');
  const [h] = (await slot('Monday 1/4 3pm')).people;
  await apply([{ do: 'yes', person: h.id }], id());
  assert.equal(await sees('Monday 1/4 3pm'), '1 spot left: Maya confirmed');
  assert.equal((await weekPlan(WEEK.replace('room for 3', 'room for 1'))).ops.length, 0);
});

test('an open time counts down from five as she says yes, and back up again', async () => {
  await reset();
  const T = 'Tuesday 1/5 3pm', look3 = async () => { const p = await pub('2027-01-05', '3pm'); return [(await slot(T)).state, p.booked ? 0 : p.spots, !!p.open, !!p.asked, !!p.waitlist]; };
  assert.deepEqual(await look3(), ['5 spots open', 5, true, false, false]);
  const fam = [];
  for (const [i, keeper] of ['Ada', 'Bea', 'Cal', 'Dee', 'Eve'].entries()) fam.push((await family(T, { keeper, phone: `410-555-013${i}` })).t.split('.')[0]);
  assert.deepEqual(await look3(), ['5 spots open', 5, true, true, true], 'five waiting: still five open, and the sixth is told');
  await assert.rejects(family(T, { keeper: 'Fay', phone: '410-555-0139' }), (e) => e.code === 'taken' && /already asked/.test(e.message));
  const seen = [];
  for (const person of fam.slice(0, 4)) { await apply([{ do: 'yes', person }], id()); seen.push((await look3())[1]); }
  assert.deepEqual(seen, [4, 3, 2, 1]);
  const last = await apply([{ do: 'yes', person: fam[4] }], id());
  assert.deepEqual(await look3(), ['Booked, waitlist', 0, false, false, true]);
  await undo(last.id); await apply([{ do: 'no', person: fam[4] }], id());
  assert.deepEqual(await look3(), ['1 spot left', 1, false, false, false]);
  await go('Ada cancelled'); assert.equal((await look3())[1], 2);
  assert.equal((await weekPlan(WEEK)).ops.length, 0, '“open” in the same list again leaves the players and the number alone');
  await apply([{ do: 'set', slot: (await slot(T)).id, rev: (await slot(T)).rev, spots: 0, counted: true, waitlist: false }], id());
  assert.deepEqual(await look3(), ['Booked', 0, false, false, false], 'marked Booked by hand: no waitlist unless she says so');
  // She fills the last spot herself while a family is asking: her yes still goes through
  await reset(); const r = await family('Monday 1/4 4pm'); await go('add Emma to Monday 4 pm');
  assert.equal(await sees('Monday 1/4 4pm'), 'Booked, waitlist: Maya held, Emma confirmed');
  await apply([{ do: 'yes', person: r.t.split('.')[0] }], id());
  assert.equal((await slot('Monday 1/4 4pm')).spots, 0);
});

test('one reminder after three hours, and a family’s details go after 30 days', async () => {
  await reset(); await keep(scramble(await enter(new URL((await makeLink('laurie', 'L')).url).searchParams.get('setup'))), phone().sub);
  const r = await family('Saturday 1/9 9am'); sent.length = 0;
  await tidy(fine); assert.equal(sent.length, 0);
  at('2027-01-04', '13:01'); await tidy(fine); await tidy(fine); assert.equal(sent.length, 1);
  at('2027-02-10', '09:00'); await tidy(fine);
  assert.equal((await q('select count(*)::int n from bookings'))[0].n, 0);
  assert.ok(!/maya|dana/i.test(JSON.stringify(await q('select * from changes'))));
  await assert.rejects(look(r.t.split('.')[0]), { code: 'gone' });
  at('2027-01-04', '10:00');
});

test('over the wire: the form, the family’s page, and no way to answer from it', async () => {
  await reset(); const s = await slot('Saturday 1/9 9am');
  const post = async (path, data, cookie = '') => { const r = await fetch(`${HOME}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: HOME, cookie }, body: JSON.stringify(data) }); return { status: r.status, ...(await r.json()) }; };
  const r = await post('hold', { slot: s.id, idem: id(), keeper: 'Maya', grade: '7', parent: 'Dana Reed', phone: '4105550123' });
  assert.equal(r.status, 'held');
  const page = await post('booking', { t: r.t });
  assert.deepEqual([page.ask, page.status, page.keeper, page.phone], [true, 'held', 'Maya', undefined]);
  assert.equal((await post('booking', { t: r.t, action: 'take' })).error, 'shape');
  assert.equal((await post('booking', { t: r.t, as: 'coach', action: 'accept' })).error, 'badlink');
  assert.equal((await post('booking', { t: `${r.t}x` })).error, 'badlink');
  assert.equal((await post('coach', { action: 'alerts', sub: phone().sub })).error, 'signin');
  await go('approve');
  const done = await post('booking', { t: r.t });
  assert.equal(done.status, 'confirmed'); assert.ok(done.google && done.ics);
  assert.equal((await fetch(`${HOME}${done.ics}`)).status, 200);
  await go('cancel saturday 9');
  assert.equal((await post('booking', { t: r.t })).status, 'off');
});
