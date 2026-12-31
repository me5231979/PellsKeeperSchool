// A family asks for a spot from the site and Laurie answers on her page. Used while full online booking is off: no emails, no texts.
// Asking holds the spot, with the session's row locked, so two families never get the last one.
import { q, tx } from './db.js';
import { Say, mac, token } from './http.js';
import { clock, HOUR, clockTime, dayAndDate, hourOf } from './time.js';
import { checkName, checkPhone, GRADES, limit, activeIn, insideOf, takesWait, shown } from './core.js';
export { shown };
import { alert } from './push.js';
import { newId } from './http.js';
import { match, isAuto } from './players.js';

const WAITING_AT_ONCE = 15; // unanswered at one time, so nobody can fill the week with invented ones
const KEEP = 30 * 24 * HOUR;
// A family can give back an approved spot on the site until a day before. After that they text Laurie, who can still do it from her page
export const tooSoon = (s) => +s.starts_at - +clock.now() < 24 * HOUR;
const LEVELS = { yellow: 'Yellow group', red: 'Red group', black: 'Black group', all: 'All levels' };
const about = (s) => `${dayAndDate(s.starts_at)}, ${clockTime(s.starts_at)}`;
const bump = (sql, s) => sql('update slots set rev=rev+1 where id=$1', [s.id]);
const waitingNow = async () => (await q("select count(*)::int n from bookings b join slots s on s.id=b.slot_id where b.status='held' and s.starts_at > $1", [clock.now()]))[0].n;
// Lock-screen words: the time and the group, never a name
export const tellLaurie = async (kind, s, id, opts) => alert({
  title: { ask: 'New request', auto: 'Booked automatically', cancel: 'A family cancelled', nudge: 'A request is still waiting' }[kind],
  body: `${about(s)}, ${s.label || LEVELS[s.level]}. ${{ cancel: 'The spot is open again.', auto: 'Tap to see it or change it.' }[kind] || 'Tap to approve or decline.'}`,
  url: `/coach?r=${id}`, tag: id, count: await waitingNow().catch(() => 0),
}, opts);

const PLAYED = ['new', 'under1', '1to3', 'over3'];
const AUTO_EACH = 3; // coming up for one player at a time. After that she's asked, so a borrowed name and number can't take a whole week
const mayAuto = async (sql, s, p, who, left) => {
  if (!p?.level || left <= 0 || s.label || !(s.level === 'all' || s.level === p.level) || !await isAuto(sql)) return false;
  if ((await sql("select 1 from bookings where slot_id=$1 and status='waiting' limit 1", [s.id])).length) return false; // someone was there first
  const theirs = await sql("select s.starts_at, b.auto from bookings b join slots s on s.id=b.slot_id where b.phone=$1 and lower(split_part(b.keeper,' ',1))=lower(split_part($2,' ',1)) and b.status in ('held','confirmed') and s.starts_at > $3", [who.phone, who.keeper, clock.now()]);
  return theirs.filter((x) => x.auto).length < AUTO_EACH && !theirs.some((x) => +x.starts_at === +s.starts_at);
};

export async function ask(d, opts) {
  if (d.website) throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.'); // only a robot fills this in
  const who = {
    keeper: checkName(d.keeper, 'keeper', 'Enter your keeper’s first name.'), grade: GRADES.includes(d.grade) ? d.grade : null,
    kind: ['returning', 'new'].includes(d.kind) ? d.kind : null, age: null, experience: null, parent: null, phone: null,
  };
  if (who.kind === 'new') {
    who.age = Math.trunc(+d.age);
    if (!(who.age >= 4 && who.age <= 25)) throw new Say(400, 'field', 'Enter your keeper’s age.', { field: 'age' });
    if (!PLAYED.includes(d.experience)) throw new Say(400, 'field', 'Choose how long your keeper has played in goal.', { field: 'experience' });
    who.experience = d.experience;
  }
  if (who.kind !== 'returning') who.parent = checkName(d.parent, 'parent', 'Enter your name so Laurie knows who’s asking.');
  who.phone = checkPhone(d.phone);
  if (!who.kind && !who.grade) throw new Say(400, 'field', 'Choose a grade so Laurie can place your keeper.', { field: 'grade' });
  if (!/^[\w-]{16,64}$/.test(d.idem || '')) throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.');
  await limit(`to:${mac(who.phone)}`, 12, 24);
  const out = await tx(async (sql) => {
    const [s] = await sql('select * from slots where id=$1 for update', [String(d.slot ?? '')]);
    if (!s || s.closed) throw new Say(409, 'gone', 'That session isn’t on the schedule anymore. Pick another time.');
    const [again] = await sql('select * from bookings where idem=$1', [d.idem]);
    if (again) return { s, b: again, again: true }; // the same press sent twice
    const now = clock.now();
    if (+s.starts_at <= +now) throw new Say(409, 'late', 'That session has already started.');
    const taken = await activeIn(sql, s.id), left = s.spots - taken, wait = takesWait(s, taken);
    if (left <= 0 && !(d.waitlist === true && wait)) throw new Say(409, 'taken', await insideOf(sql, s.id) < s.spots ? 'Another family has already asked for the last spot. If Laurie can’t fit them in, it opens again here.' : 'Someone just took the last spot.', { waitlist: wait });
    const status = left > 0 ? 'held' : 'waiting'; // what the family is told, whoever they are
    // Whoever is typing hears what anyone would, so the form never tells a stranger where a keeper is
    if ((await sql("select 1 from bookings where slot_id=$1 and phone=$2 and lower(keeper)=lower($3) and status in ('held','confirmed','waiting','offered')", [s.id, who.phone, who.keeper])).length) {
      const [t] = await sql('insert into twins (id, slot_id, keeper, status) values ($1,$2,$3,$4) returning id', [newId(), s.id, who.keeper, status]);
      return { s, status, twin: t.id };
    }
    await sql('select pg_advisory_xact_lock(7312)');
    if ((await sql("select count(*)::int n from bookings where status='held' and added_by='parent'"))[0].n >= WAITING_AT_ONCE) throw new Say(429, 'slow', 'Laurie has a lot of requests to answer right now. Text her at (908) 338-7026.');
    const p = who.kind ? await match(sql, who.phone, who.keeper) : null;
    const auto = who.kind === 'returning' && await mayAuto(sql, s, p, who, left);
    const [b] = await sql(`insert into bookings (id, slot_id, status, parent, phone, keeper, grade, idem, created_at, changed_at, kind, age, experience, listed, auto) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10,$11,$12,$13,$14) returning *`,
      [newId(), s.id, auto ? 'confirmed' : status, who.parent, who.phone, who.keeper, who.kind ? null : who.grade, d.idem, now, who.kind, who.age, who.experience, p ? p.level || 'none' : null, auto]);
    await bump(sql, s);
    return { s, b };
  });
  if (out.b && out.b.status !== 'waiting' && !out.again) await tellLaurie(out.b.auto ? 'auto' : 'ask', out.s, out.b.id, opts); // the request is safe even if the alert isn't: it waits at the top of her page
  return { status: out.b ? shown(out.b).status : out.status, t: token('parent', out.b?.id || out.twin) };
}

const find = async (id) => {
  const [b] = [...await q('select * from bookings where id=$1', [id]), ...await q('select * from twins where id=$1', [id])];
  const [s] = b ? await q('select * from slots where id=$1', [b.slot_id]) : [];
  if (!s) throw new Say(404, 'gone', 'This request is over, and its details have been deleted.');
  return { s, b };
};
export const look = async (id) => { const { s, b } = await find(id); return { s, b: shown(b) }; };
export async function giveBack(id, opts) {
  const was = await tx(async (sql) => {
    if ((await sql("update twins set status='cancelled' where id=$1 returning id", [id])).length) return null;
    const [b0] = await sql('select slot_id from bookings where id=$1', [id]);
    const [s] = b0 ? await sql('select * from slots where id=$1 for update', [b0.slot_id]) : [];
    if (!s) throw new Say(404, 'gone', 'This request is over, and its details have been deleted.');
    if (+s.starts_at <= +clock.now()) throw new Say(409, 'late', 'This session has already started.');
    const [b] = await sql('select * from bookings where id=$1', [id]);
    if (!['held', 'confirmed', 'waiting'].includes(b.status)) return null;
    if (shown(b).status === 'confirmed' && tooSoon(s)) throw new Say(409, 'soon', 'It’s less than 24 hours away. To cancel, text Laurie at (908) 338-7026.'); // a request she hasn't answered can go any time
    await sql("update bookings set status='cancelled', changed_at=$2 where id=$1", [id, clock.now()]);
    await bump(sql, s);
    return b.status;
  });
  const now = await find(id);
  if (was && was !== 'waiting') await tellLaurie('cancel', now.s, id, opts);
  return now;
}

// Every half hour: one reminder for a request left three hours in the daytime, and old details go
export async function tidy(opts) {
  const now = clock.now(), h = hourOf(now), old = new Date(+now - KEEP);
  if (h >= 8 && h < 21) for (const b of await q("update bookings b set nudged_at=$1 from slots s where s.id=b.slot_id and b.status='held' and b.nudged_at is null and b.created_at <= $2 and s.starts_at > $1 returning b.id, b.slot_id", [now, new Date(+now - 3 * HOUR)])) {
    const { s } = await find(b.id);
    await tellLaurie('nudge', s, b.id, opts);
  }
  await forget(old);
}
export const forget = async (old = new Date(+clock.now() - KEEP)) => {
  await q('delete from bookings b using slots s where s.id=b.slot_id and s.starts_at < $1', [old]);
  await q('delete from changes where at < $1', [old]);
  await q('delete from slots where gone and starts_at < $1', [old]);
};
