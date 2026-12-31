// Returning or New, Laurie's own list, and booking her players without her pressing anything
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { q, at, fresh } from './setup.js';
delete process.env.BOOKING;
const { weekPlan } = await import('../api/_lib/hear.js');
const { apply, undo, board } = await import('../api/_lib/board.js');
const { publicWeek } = await import('../api/_lib/core.js');
const { ask, look, giveBack } = await import('../api/_lib/asks.js');
const { readPlayers, addPlayers, changePlayer, setAuto } = await import('../api/_lib/players.js');
const { keep } = await import('../api/_lib/push.js');
const { makeLink, enter, scramble } = await import('../api/_lib/door.js');
const { closeDb } = await import('../api/_lib/db.js');
let n = 0; const id = () => `plyr-test-${String(++n).padStart(12, '0')}`;
const flat = (p) => p.ops.flatMap(({ also = [], line, ...o }) => [o, ...also]);
const slot = async (when) => (await board()).slots.find((x) => `${x.day} ${x.time}` === when);
const sees = async (when) => { const s = await slot(when); return `${s.state}: ${s.people.map((p) => `${p.keeper} ${p.status}`).join(', ')}`; };
const back = async (when, over = {}) => ask({ slot: (await slot(when)).id, idem: id(), kind: 'returning', keeper: 'Emma', phone: '410-555-0123', ...over }, {});
const fam = (r) => look(r.t.split('.')[0]).then((x) => x.b.status);
const names = async () => (await board()).players.map((p) => `${p.keeper} ${p.level || '-'}`);
before(async () => {
  await fresh(); at('2027-01-04', '10:00');
  await apply(flat(await weekPlan('Monday Troy Park\n3pm elementary room for 3\n4pm HS room for 3\n5pm elementary room for 1\nTuesday\n3pm elementary room for 2\n4pm room for 5\nWednesday\n3pm elementary room for 2\n4pm elementary room for 2')), id());
});
after(closeDb);

test('she pastes her players any way she writes them', async () => {
  const { players, skipped } = readPlayers('Emma Smith, Yellow, 410-555-0123\n1. Leo Park (410) 555-0177 red group\nMaya - 7th grade - 4105550188\nJack Black yellow 410.555.0166\n\nBlack:\nZoë O’Neil\t+1 410 555 0155\nNora 410-555-0144\nno number here\n410-555-0199\nEmma Smith, Yellow, 410-555-0123');
  assert.deepEqual(players.map((p) => `${p.keeper}|${p.level}|${p.phone.slice(-4)}`), ['Emma Smith|yellow|0123', 'Leo Park|red|0177', 'Maya|red|0188', 'Jack Black|yellow|0166', 'Zoë O’Neil|black|0155', 'Nora|black|0144']);
  assert.deepEqual(skipped, ['no number here', '410-555-0199']);
  await addPlayers('Emma Smith, Yellow, 410-555-0123\nAva Smith, 410-555-0123\nLeo Park, Red, 410-555-0177');
  assert.deepEqual(await names(), ['Ava Smith -', 'Emma Smith yellow', 'Leo Park red']);
  await addPlayers('emma smith, 410-555-0123'); // pasted again without a group, she keeps the one she had
  assert.deepEqual(await names(), ['Ava Smith -', 'emma smith yellow', 'Leo Park red']);
});

test('off to start: everyone waits, and nobody can tell who is on the list', async () => {
  const yes = await back('Monday 1/4 3pm'), no = await back('Monday 1/4 3pm', { keeper: 'Emma', phone: '410-555-0999'.replace('0999', '0111') });
  assert.deepEqual([yes.status, no.status, Object.keys(yes).join()], ['held', 'held', Object.keys(no).join()]);
  const p = (await slot('Monday 1/4 3pm')).people;
  assert.deepEqual(p.map((x) => [x.status, x.listed, x.auto]), [['held', 'yellow', false], ['held', null, false]]);
  await giveBack(yes.t.split('.')[0]); await giveBack(no.t.split('.')[0]);
});

test('on: her player, own group, open spot. Anything else waits for her', async () => {
  await setAuto(true);
  const sent = [], fine = { get: async (url, o) => { sent.push(o); return { status: 201 }; } };
  const r = await back('Monday 1/4 3pm');
  assert.equal(await sees('Monday 1/4 3pm'), '2 spots left: Emma confirmed');
  assert.equal(r.status, 'held', 'the form says the same to everyone');
  assert.equal(await fam(r), 'held');
  at('2027-01-04', '10:09'); assert.equal(await fam(r), 'confirmed'); at('2027-01-04', '10:10');
  for (const [when, over, why] of [
    ['Monday 1/4 4pm', {}, 'not her group'],
    ['Tuesday 1/5 3pm', { keeper: 'Ava' }, 'no group yet'],
    ['Tuesday 1/5 3pm', { phone: '410-555-0112' }, 'another number'],
    ['Tuesday 1/5 3pm', { keeper: 'Zoe' }, 'another name'],
    ['Tuesday 1/5 4pm', { kind: 'new', age: '9', experience: 'under1', parent: 'Dana', keeper: 'Emma' }, 'said new'],
  ]) {
    const x = await back(when, over), b = (await q('select * from bookings order by seq desc limit 1'))[0];
    assert.deepEqual([x.status, b.status, b.auto], ['held', 'held', false], why);
    await giveBack(b.id);
  }
  // Three coming up for one player, then she's asked. Asking twice looks like any other request
  await back('Tuesday 1/5 3pm'); await back('Wednesday 1/6 3pm'); await back('Wednesday 1/6 4pm');
  assert.equal(await sees('Tuesday 1/5 3pm'), '1 spot left: Emma confirmed');
  assert.equal(await sees('Wednesday 1/6 4pm'), '2 spots left: Emma held');
  const twin = await back('Tuesday 1/5 3pm'); assert.equal(await fam(twin), 'held'); await giveBack(twin.t.split('.')[0]); assert.equal(await fam(twin), 'cancelled');
  assert.equal(await sees('Tuesday 1/5 3pm'), '1 spot left: Emma confirmed');
  assert.ok(!/emma|ava|leo/i.test(JSON.stringify(await publicWeek())));
  // The alert says so, without a name
  const h = scramble(await enter(new URL((await makeLink('laurie', 'L')).url).searchParams.get('setup')));
  const { createECDH, randomBytes } = await import('node:crypto'); const e = createECDH('prime256v1'); e.generateKeys();
  await keep(h, { endpoint: 'https://web.push.apple.com/x1', keys: { p256dh: e.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } });
  await ask({ slot: (await slot('Tuesday 1/5 4pm')).id, idem: id(), kind: 'returning', keeper: 'Leo', phone: '410-555-0177' }, fine);
  assert.equal(await sees('Tuesday 1/5 4pm'), '4 spots left: Leo confirmed');
  // The number on the site moves when the family's page does, or it would tell a stranger who's on her list
  const left = async () => (await publicWeek()).days.find((x) => x.date === '2027-01-05').sessions.find((x) => x.time === '4pm').spots;
  assert.equal(await left(), 5);
  at('2027-01-04', '10:09'); assert.equal(await left(), 4); at('2027-01-04', '10:00');
  assert.equal(sent.length, 1);
});

test('the last spot goes to one of twelve, and a waitlist comes first', async () => {
  await addPlayers(Array.from({ length: 12 }, (_, i) => `Kit, Yellow, 410-555-02${10 + i}`).join('\n'));
  const s = await slot('Monday 1/4 5pm');
  const all = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => ask({ slot: s.id, idem: id(), kind: 'returning', keeper: 'Kit', phone: `410-555-02${10 + i}` }, {})));
  assert.equal(all.filter((r) => r.status === 'fulfilled').length, 1);
  const [k] = (await slot('Monday 1/4 5pm')).people; assert.equal(k.status, 'confirmed');
  await apply([{ do: 'join', slot: s.id, keeper: 'Wren', over: 'wait' }], id());
  await apply([{ do: 'no', person: k.id }], id()); // she can take out one that was booked for her
  await ask({ slot: s.id, idem: id(), kind: 'returning', keeper: 'Kit', phone: '410-555-0219' }, {});
  assert.equal(await sees('Monday 1/4 5pm'), '1 spot left: Wren waiting, Kit held');
});

test('she moves one, and Undo puts it back', async () => {
  const leo = (await slot('Tuesday 1/5 4pm')).people[0], to = await slot('Monday 1/4 4pm');
  await apply([{ do: 'yes', person: (await slot('Monday 1/4 5pm')).people.find((p) => p.keeper === 'Kit').id }], id());
  await assert.rejects(apply([{ do: 'move', person: leo.id, slot: (await slot('Monday 1/4 5pm')).id }], id()), { code: 'full' });
  const c = await apply([{ do: 'move', person: leo.id, slot: to.id }], id());
  assert.equal(c.what, 'Leo moved to Monday 1/4, 4pm');
  assert.deepEqual([await sees('Tuesday 1/5 4pm'), await sees('Monday 1/4 4pm')], ['5 spots left: ', '2 spots left: Leo confirmed']);
  await undo(c.id);
  assert.deepEqual([await sees('Tuesday 1/5 4pm'), await sees('Monday 1/4 4pm')], ['4 spots left: Leo confirmed', '3 spots left: ']);
});

test('saying yes to a new family puts the player on her list; Undo takes it off', async () => {
  const s = await slot('Tuesday 1/5 3pm');
  for (const bad of [{ age: '2' }, { age: '' }, { experience: 'x' }, { parent: '' }]) await assert.rejects(ask({ slot: s.id, idem: id(), kind: 'new', keeper: 'Ivy', age: '9', experience: 'new', parent: 'Sam', phone: '410-555-0300', ...bad }, {}), { code: 'field' });
  await ask({ slot: s.id, idem: id(), kind: 'new', keeper: 'Ivy', age: '9', experience: 'new', parent: 'Sam', phone: '410-555-0300' }, {});
  const ivy = (await slot('Tuesday 1/5 3pm')).people.find((p) => p.keeper === 'Ivy');
  assert.deepEqual([ivy.status, ivy.age, ivy.experience, ivy.listed], ['held', 9, 'new', null]);
  const c = await apply([{ do: 'yes', person: ivy.id }], id());
  assert.equal(c.what, 'Ivy is in for Tuesday 1/5, 3pm, and on your player list');
  assert.ok((await names()).includes('Ivy yellow'));
  await undo(c.id); assert.ok(!(await names()).includes('Ivy yellow'));
  await apply([{ do: 'yes', person: ivy.id }], id());
  const p = (await board()).players.find((x) => x.keeper === 'Ivy');
  await changePlayer({ id: p.id, level: 'red' }); assert.ok((await names()).includes('Ivy red'));
  await changePlayer({ id: p.id, remove: true }); assert.ok(!(await names()).some((x) => x.startsWith('Ivy')));
});
