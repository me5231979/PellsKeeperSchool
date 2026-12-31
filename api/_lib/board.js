// Laurie's own page for the schedule: one list of changes in, one row in the log out. Used while online booking is off.
// Every change names the version of the session it was looking at, so two phones can't undo each other by accident.
import { q, tx } from './db.js';
import { Say, newId } from './http.js';
import { clock, HOUR, eastern, isoDay, clockTime, dayAndDate } from './time.js';
import { roster, isAuto, enlist } from './players.js';
import { checkPlace, checkName, checkPhone, insideOf, IN, GRADES, takesWait } from './core.js';

const LEVELS = { yellow: 'Yellow group', red: 'Red group', black: 'Black group', all: 'All levels' };
const AHEAD = 60 * 24 * HOUR;
// What's stored is every spot there is; what she sees, and what parents see, is what's left once the players she said yes to are counted
export const LEFT = `select s.*, count(b.*) filter (where b.status in ${IN})::int active from slots s left join bookings b on b.slot_id=s.id`;
export const left = (s, active = s.active) => ({ ...s, active, spots: Math.max(0, s.spots - active), waitlist: takesWait(s, active) });
const plain = (s) => ({ id: s.id, rev: s.rev, at: s.starts_at, date: isoDay(s.starts_at), day: dayAndDate(s.starts_at), time: clockTime(s.starts_at), level: s.level, label: s.label, what: s.label || LEVELS[s.level], place: s.place, note: s.note, price: s.price, spots: s.spots, counted: s.counted, was: s.was, waitlist: s.waitlist, closed: s.closed, state: state(s) });
export const state = (s) => (s.gone ? 'Deleted' : s.closed ? 'Off the site' : s.spots === 0 ? (s.waitlist ? 'Booked, waitlist' : 'Booked') : !s.counted && !s.active ? `${s.spots} spot${s.spots === 1 ? '' : 's'} open` : s.spots === 1 ? '1 spot left' : `${s.spots} spots left`);

export async function board() {
  const now = clock.now();
  const slots = (await q(`${LEFT} where not s.gone and s.starts_at > $1 and s.starts_at < $2 group by s.id order by s.starts_at, s.created_at, s.id`, [now, new Date(+now + AHEAD)])).map((s) => left(s));
  // The last week, so a new one can start from a copy of it. Only what she offered, nobody's name
  const past = await q('select * from slots where not gone and not closed and starts_at > $1 and starts_at <= $2 order by starts_at', [new Date(+now - 8 * 24 * HOUR), now]);
  const people = await q("select id, slot_id, status, keeper, grade, parent, phone, added_by, created_at, kind, age, experience, listed, auto, seen_at from bookings where slot_id = any($1) and status in ('held','confirmed','waiting') order by seq", [slots.map((s) => s.id)]);
  const changes = await q('select id, at, what, undone_at from changes where at > $1 order by seq desc limit 12', [new Date(+now - 7 * 24 * HOUR)]);
  return {
    booking: false, now, today: isoDay(now), slots: slots.map((s) => ({ ...plain(s), people: people.filter((b) => b.slot_id === s.id).map((b) => ({ id: b.id, status: b.status, keeper: b.keeper, grade: b.grade, parent: b.parent, phone: b.phone, by: b.added_by, at: b.created_at, kind: b.kind, age: b.age, experience: b.experience, listed: b.listed, auto: b.auto && !b.seen_at })) })),
    past: past.map((s) => ({ ...plain(s), people: [] })),
    changes: changes.map((c) => ({ id: c.id, at: c.at, what: c.what, undone: !!c.undone_at })),
    auto: await isAuto(), players: await roster(),
    places: (await q('select place from slots where place is not null group by place order by count(*) desc limit 5')).map((r) => r.place),
  };
}

const text = (v, max) => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max) || null;
const level = (v) => (LEVELS[v] ? v : 'all');
const count = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 20) throw new Say(400, 'field', 'Spots has to be a number from 0 to 20.'); return n; };
const moment = (date, time) => {
  if (!/^20\d\d-\d\d-\d\d$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) throw new Say(400, 'field', 'I can’t read that date or time.');
  const at = eastern(date, time), now = +clock.now();
  if (isoDay(at) !== date) throw new Say(400, 'field', 'I can’t read that date or time.');
  if (+at <= now) throw new Say(400, 'field', `${dayAndDate(at)} at ${clockTime(at)} has already passed.`);
  if (+at > now + AHEAD) throw new Say(400, 'field', `${dayAndDate(at)} is more than two months away. Check the date.`);
  return at;
};
const STALE = () => new Say(409, 'stale', 'Someone changed that session a moment ago. Here’s how it looks now. Nothing else was changed.');
const COLS = ['starts_at', 'level', 'label', 'note', 'price', 'place', 'spots', 'counted', 'was', 'waitlist', 'closed', 'gone'];
const save = async (sql, s, over) => (await sql(`update slots set ${COLS.map((c, i) => `${c}=$${i + 2}`).join(', ')}, rev=rev+1, version=version+1 where id=$1 returning *`, [s.id, ...COLS.map((c) => (c in over ? over[c] : s[c]))]))[0];

// All of it goes through or none of it does. The same press sent twice counts once
export const apply = (list, id) => tx(async (sql) => {
  if (!Array.isArray(list) || !list.length || list.length > 80 || !/^[\w-]{16,64}$/.test(id || '')) throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.');
  await sql('select pg_advisory_xact_lock(7311)');
  const [again] = await sql('select id, what from changes where id=$1', [id]);
  if (again) return again;
  const before = new Map(), now = new Map(), had = new Map(), plainly = new Set(), people = [], tales = [];
  const reach = async (slot) => {
    if (now.has(slot)) return now.get(slot);
    const [s] = await sql('select * from slots where id=$1 for update', [String(slot ?? '')]);
    if (!s || s.gone) throw new Say(409, 'stale', 'That session isn’t on the list anymore. Nothing was changed.');
    if (+s.starts_at <= +clock.now()) throw new Say(409, 'late', 'That session has already started. Nothing was changed.');
    before.set(s.id, s); now.set(s.id, s); had.set(s.id, await insideOf(sql, s.id));
    return s;
  };
  for (const d of list) {
    if (PEOPLE.includes(d?.do)) {
      const r = await person(sql, d, reach);
      now.set(r.s.id, await save(sql, r.s, r.over || {}));
      if (r.to) now.set(r.to.id, await save(sql, r.to, {}));
      people.push(r.move); tales.push(r.tale);
      continue;
    }
    if (d?.do === 'add') {
      const at = moment(d.date, d.time);
      const [twin] = await sql("select 1 from slots where starts_at=$1 and not closed and level=$2 and coalesce(label,'')=coalesce($3::text,'')", [at, level(d.level), text(d.label, 40)]);
      if (twin) throw new Say(409, 'stale', `There’s already a ${clockTime(at)} on ${dayAndDate(at)}. Nothing was changed.`);
      const [s] = await sql('insert into slots (id, starts_at, level, label, note, price, place, spots, counted, waitlist) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *',
        [newId(), at, level(d.level), text(d.label, 40), text(d.note, 160), text(d.price, 20), checkPlace(d.place), count(d.spots), d.counted !== false, d.waitlist === true]);
      before.set(s.id, null); now.set(s.id, s); had.set(s.id, 0); plainly.add(s.id);
      continue;
    }
    const first = !now.has(d?.slot), s = await reach(d?.slot);
    if (first && s.rev !== d.rev) throw STALE();
    plainly.add(s.id);
    const over = {};
    if (d.do === 'set') { const n = count(d.spots), inn = await insideOf(sql, s.id); over.spots = n + inn; over.counted = n === 0 ? s.counted : d.counted !== false; over.was = n === 0 ? (Math.max(0, s.spots - inn) || s.was || (inn ? 1 : null)) : null; if (d.waitlist !== undefined) over.waitlist = d.waitlist === true; } else if (d.do === 'off') over.closed = true;
    else if (d.do === 'on') over.closed = false;
    else if (d.do === 'delete') { // nobody can be left waiting for an answer she can no longer see
      over.closed = over.gone = true;
      for (const b of await sql("select id, status from bookings where slot_id=$1 and status in ('held','waiting')", [s.id])) {
        await sql("update bookings set status='declined', changed_at=$2 where id=$1", [b.id, clock.now()]);
        people.push({ id: b.id, was: b.status, now: 'declined' });
      }
    }
    else if (d.do === 'edit') {
      if (d.date || d.time) over.starts_at = moment(d.date || isoDay(s.starts_at), d.time || eastTime(s.starts_at));
      if (d.place !== undefined) over.place = checkPlace(d.place);
      if (d.level !== undefined) over.level = level(d.level);
      for (const [k, max] of [['label', 40], ['note', 160], ['price', 20]]) if (d[k] !== undefined) over[k] = text(d[k], max);
    } else throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.');
    now.set(s.id, await save(sql, s, over));
  }
  const pairs = [...now].map(([k, s]) => [before.get(k), s]);
  const plainPairs = [];
  for (const [a, b] of pairs) if (plainly.has(b.id)) plainPairs.push([a && left(a, had.get(b.id)), left(b, await insideOf(sql, b.id))]);
  const what = [...tales, plainPairs.length > 3 ? `${plainPairs.length} sessions ${list.every((o) => o.do === 'add') ? 'added' : list.every((o) => o.do === 'delete') ? 'deleted' : 'changed'}` : plainPairs.map(tell).join('. ')].filter(Boolean).join('. ');
  await sql('insert into changes (id, at, what, before, after, people) values ($1,$2,$3,$4,$5,$6)', [id, clock.now(), what, JSON.stringify(pairs.map((p) => p[0])), JSON.stringify(pairs.map((p) => p[1])), JSON.stringify(people)]);
  return { id, what };
});

// ---------- Who's in ----------
const PEOPLE = ['join', 'yes', 'no', 'leave', 'give', 'move'];
const GONE = () => new Say(409, 'stale', 'That has already been answered or changed. Here’s how it looks now.');
async function person(sql, d, reach) {
  const at = clock.now();
  if (d.do === 'join') { // Laurie's own word, so there's nothing to approve
    const s = await reach(d.slot), keeper = checkName(d.keeper, 'keeper', 'Who is it? A first name is enough.');
    if (s.closed) throw new Say(409, 'late', `${name(s)} is off the site. Put it back first.`);
    if ((await sql("select 1 from bookings where slot_id=$1 and lower(keeper)=lower($2) and status in ('held','confirmed','waiting','offered')", [s.id, keeper])).length) throw new Say(409, 'twice', `${keeper} is already in ${name(s)}. If this is a different ${keeper}, add the first letter of the last name.`);
    const full = s.spots - await insideOf(sql, s.id) <= 0;
    if (full && !['wait', 'anyway'].includes(d.over)) throw new Say(409, 'full', `${name(s)} is full. Nothing was changed.`);
    const status = full && d.over === 'wait' ? 'waiting' : 'confirmed';
    const [b] = await sql(`insert into bookings (id, slot_id, status, phone, keeper, grade, added_by, idem, created_at, changed_at) values ($1,$2,$3,$4,$5,$6,'laurie',$1,$7,$7) returning id`,
      [newId(), s.id, status, String(d.phone || '').trim() ? checkPhone(d.phone) : null, keeper, GRADES.includes(d.grade) ? d.grade : null, at]);
    return { s, over: full && status === 'confirmed' ? { spots: s.spots + 1 } : {}, move: { id: b.id, was: null, now: status }, tale: status === 'waiting' ? `${keeper} is on the waitlist for ${name(s)}` : `${keeper} added to ${name(s)}` };
  }
  const [b0] = await sql('select slot_id from bookings where id=$1', [String(d.person ?? '')]);
  if (!b0) throw GONE();
  const s = await reach(b0.slot_id);
  const [b] = await sql('select * from bookings where id=$1', [d.person]);
  if (!b || !{ yes: ['held'], move: ['confirmed'], no: b?.auto ? ['held', 'confirmed'] : ['held'], give: ['waiting'], leave: ['held', 'confirmed', 'waiting'] }[d.do].includes(b.status)) throw GONE();
  if (d.do === 'move') {
    const to = await reach(d.slot);
    if (to.id === s.id) throw GONE();
    if (to.closed) throw new Say(409, 'late', `${name(to)} is off the site. Put it back first.`);
    if ((await sql("select 1 from bookings where slot_id=$1 and lower(keeper)=lower($2) and status in ('held','confirmed','waiting','offered')", [to.id, b.keeper])).length) throw new Say(409, 'twice', `${b.keeper} is already in ${name(to)}.`);
    if (to.spots - await insideOf(sql, to.id) <= 0) throw new Say(409, 'full', `${name(to)} is full. Nothing was changed.`);
    await sql('update bookings set slot_id=$2, seen_at=$3, changed_at=$3 where id=$1', [b.id, to.id, at]);
    return { s, to, move: { id: b.id, was: b.status, now: b.status, from: s.id, to: to.id }, tale: `${b.keeper} moved to ${name(to)}` };
  }
  const active = await insideOf(sql, s.id), over = {};
  if (d.do === 'give' && s.spots - active <= 0) throw new Say(409, 'full', `${name(s)} is full again. Nothing was changed.`);
  if (d.do === 'yes' && s.spots <= active) over.spots = active + 1; // it's full, and she said yes anyway
  const status = { yes: 'confirmed', give: 'confirmed', no: 'declined', leave: 'cancelled' }[d.do];
  await sql('update bookings set status=$2, changed_at=$3 where id=$1', [b.id, status, at]);
  // Once she says yes to a family, that player is on her list for next time
  const player = d.do === 'yes' && b.kind && !b.listed && b.phone ? await enlist(sql, { keeper: b.keeper, phone: b.phone, level: s.level }) : undefined;
  return { s, over, move: { id: b.id, was: b.status, now: status, ...(player && { player }) }, tale: `${b.keeper} ${{ yes: 'is in for', give: 'got the spot,', no: 'can’t have', leave: b.status === 'waiting' ? 'is off the waitlist for' : 'is out of' }[d.do]} ${name(s)}${player ? ', and on your player list' : ''}` };
}
const eastTime = (d) => new Date(d).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
const name = (s) => `${dayAndDate(new Date(s.starts_at))}, ${clockTime(new Date(s.starts_at))}`;
// "Tuesday 1/5, 3pm: Booked"
export function tell([a, b]) {
  if (!a) return `${name(b)} added: ${state(b)}`;
  if (+new Date(a.starts_at) !== +new Date(b.starts_at)) return `${name(a)} moved to ${name(b)}`;
  const bits = [state(a) !== state(b) && state(b), a.place !== b.place && (b.place || 'no place yet'), (a.level !== b.level || a.label !== b.label) && (b.label || LEVELS[b.level])].filter(Boolean);
  return `${name(b)}: ${bits.join(', ') || 'details changed'}`;
}

const MOVED = () => new Say(409, 'stale', 'One of those sessions has changed again since, so I left everything alone. Change it back in the list.');
export const undo = (id) => tx(async (sql) => {
  await sql('select pg_advisory_xact_lock(7311)');
  const [c] = await sql('select * from changes where id=$1', [String(id ?? '')]);
  if (!c) throw new Say(404, 'gone', 'I can’t find that change anymore.');
  if (c.undone_at) return c;
  await sql('select 1 from slots where id = any($1) order by id for update', [c.after.map((s) => s.id)]); // sessions first, like everything else
  for (const p of c.people || []) {
    const done = p.was ? await sql('update bookings set status=$3, changed_at=$4, slot_id=coalesce($5, slot_id) where id=$1 and status=$2 and ($6::text is null or slot_id=$6) returning id', [p.id, p.now, p.was, clock.now(), p.from || null, p.to || null]) : await sql('delete from bookings where id=$1 and status=$2 returning id', [p.id, p.now]);
    if (!done.length) throw MOVED();
    if (p.player) await sql('delete from players where id=$1', [p.player]);
  }
  for (let i = 0; i < c.after.length; i++) {
    const was = c.before[i], is = c.after[i];
    const [s] = await sql('select * from slots where id=$1 for update', [is.id]);
    if (!s || s.rev !== is.rev) throw MOVED();
    if (was) await save(sql, s, was);
    else if ((await sql('select 1 from bookings where slot_id=$1 limit 1', [s.id])).length) await save(sql, s, { closed: true });
    else await sql('delete from slots where id=$1', [s.id]);
  }
  await sql('update changes set undone_at=$2 where id=$1', [c.id, clock.now()]);
  return c;
});
