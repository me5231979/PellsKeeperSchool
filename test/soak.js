// Everybody at once for 20 seconds: DATABASE_URL=…_test node test/soak.js. Looks for deadlocks, too many keepers in a session, and shared short numbers
import { q, at, fresh, parent, hold } from './setup.js';
import * as core from '../api/_lib/core.js';
import { flush } from '../api/_lib/mail.js';
import { closeDb } from '../api/_lib/db.js';

await fresh(); at('2027-01-04', '10:00');
const week = [16, 17, 18, 19].flatMap((h) => ['05', '06'].map((d) => ({ date: `2027-01-${d}`, time: `${h}:00`, level: 'red', spots: 2, place: 'Troy Park' })));
await core.postWeek(week);
const ids = (await q('select id from slots')).map((r) => r.id);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const some = async (st) => pick(await q('select id from bookings where status = any($1) order by random() limit 5', [st]))?.id;
let n = 0; const bad = {}; const count = {};
const jobs = {
  hold: () => { n++; return hold(parent({ slot: pick(ids), keeper: `K${'abcdefghij'[n % 10]}${'abcdefghij'[(n / 10 | 0) % 10]}`, phone: `410-${200 + (n % 700)}-${1000 + (n % 9000)}`, waitlist: n % 3 === 0 })); },
  answer: async () => { const id = await some(['held']); if (id) await core.answer(id, n % 2 === 0); },
  cancel: async () => { const id = await some(['held', 'confirmed', 'offered', 'waiting']); if (id) await core.parentAct(id, 'cancel'); },
  tick: () => core.tick(),
  post: () => core.postWeek([...week].sort(() => Math.random() - 0.5).map((s) => ({ ...s, spots: 0 }))),
  places: () => core.changeSlots([...ids].sort(() => Math.random() - 0.5).slice(0, 3).map((slot) => ({ slot, place: pick(['Troy Park', 'Covenant Park']) }))),
  flush: () => flush(5),
};
const end = Date.now() + 20_000;
await Promise.all(Array.from({ length: 12 }, async () => {
  while (Date.now() < end) { const k = pick(['hold', 'hold', 'hold', 'answer', 'answer', 'cancel', 'tick', 'post', 'places', 'flush']); count[k] = (count[k] || 0) + 1; try { await jobs[k](); } catch (e) { if (!e.status) bad[e.code || e.message] = (bad[e.code || e.message] || 0) + 1; } }
}));
const [over] = await q(`select count(*)::int n from (select s.id from slots s join bookings b on b.slot_id=s.id and b.status in ${core.ACTIVE} group by s.id having count(*) > s.spots) x`);
const [twin] = await q("select count(*)::int n from (select n from bookings where status='held' group by n having count(*) > 1) x");
console.log({ count, errors: bad, sessionsOverfull: over.n, sharedNumbers: twin.n });
await closeDb();
process.exit(over.n || twin.n || Object.keys(bad).length ? 1 : 0);
