// Laurie's own page for the schedule: one list of changes in, one row in the log out. Used while online booking is off.
// Every change names the version of the session it was looking at, so two phones can't undo each other by accident.
import { q, tx } from './db.js';
import { Say, newId } from './http.js';
import { clock, HOUR, eastern, isoDay, clockTime, dayAndDate } from './time.js';
import { checkPlace } from './core.js';

const LEVELS = { yellow: 'Yellow group', red: 'Red group', black: 'Black group', all: 'All levels' };
const AHEAD = 60 * 24 * HOUR;
const plain = (s) => ({ id: s.id, rev: s.rev, at: s.starts_at, date: isoDay(s.starts_at), day: dayAndDate(s.starts_at), time: clockTime(s.starts_at), level: s.level, label: s.label, what: s.label || LEVELS[s.level], place: s.place, note: s.note, price: s.price, spots: s.spots, counted: s.counted, was: s.was, waitlist: s.waitlist, closed: s.closed, state: state(s) });
export const state = (s) => (s.closed ? 'Off the site' : s.spots === 0 ? (s.waitlist ? 'Booked, waitlist' : 'Booked') : !s.counted ? 'Open' : s.spots === 1 ? '1 spot left' : `${s.spots} spots left`);

export async function board() {
  const now = clock.now();
  const slots = await q('select * from slots where starts_at > $1 and starts_at < $2 order by starts_at, created_at, id', [now, new Date(+now + AHEAD)]);
  const changes = await q('select id, at, what, undone_at from changes where at > $1 order by seq desc limit 12', [new Date(+now - 7 * 24 * HOUR)]);
  return {
    booking: false, now, today: isoDay(now), slots: slots.map(plain),
    changes: changes.map((c) => ({ id: c.id, at: c.at, what: c.what, undone: !!c.undone_at })),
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
const COLS = ['starts_at', 'level', 'label', 'note', 'price', 'place', 'spots', 'counted', 'was', 'waitlist', 'closed'];
const save = async (sql, s, over) => (await sql(`update slots set ${COLS.map((c, i) => `${c}=$${i + 2}`).join(', ')}, rev=rev+1, version=version+1 where id=$1 returning *`, [s.id, ...COLS.map((c) => (c in over ? over[c] : s[c]))]))[0];

// All of it goes through or none of it does. The same press sent twice counts once
export const apply = (list, id) => tx(async (sql) => {
  if (!Array.isArray(list) || !list.length || list.length > 80 || !/^[\w-]{16,64}$/.test(id || '')) throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.');
  await sql('select pg_advisory_xact_lock(7311)');
  const [again] = await sql('select id, what from changes where id=$1', [id]);
  if (again) return again;
  const before = new Map(), now = new Map();
  for (const d of list) {
    if (d?.do === 'add') {
      const at = moment(d.date, d.time);
      const [twin] = await sql("select 1 from slots where starts_at=$1 and not closed and level=$2 and coalesce(label,'')=coalesce($3::text,'')", [at, level(d.level), text(d.label, 40)]);
      if (twin) throw new Say(409, 'stale', `There’s already a ${clockTime(at)} on ${dayAndDate(at)}. Nothing was changed.`);
      const [s] = await sql('insert into slots (id, starts_at, level, label, note, price, place, spots, counted, waitlist) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *',
        [newId(), at, level(d.level), text(d.label, 40), text(d.note, 160), text(d.price, 20), checkPlace(d.place), count(d.spots), d.counted !== false, d.waitlist === true]);
      before.set(s.id, null); now.set(s.id, s);
      continue;
    }
    let s = now.get(d?.slot);
    if (!s) {
      [s] = await sql('select * from slots where id=$1 for update', [String(d?.slot ?? '')]);
      if (!s) throw new Say(409, 'stale', 'That session isn’t on the list anymore. Nothing was changed.');
      if (s.rev !== d.rev) throw STALE();
      if (+s.starts_at <= +clock.now()) throw new Say(409, 'late', 'That session has already started. Nothing was changed.');
      before.set(s.id, s);
    }
    const over = {};
    if (d.do === 'set') { over.spots = count(d.spots); over.counted = over.spots === 0 ? s.counted : d.counted !== false; over.was = over.spots === 0 ? (s.spots || s.was) : null; if (d.waitlist !== undefined) over.waitlist = d.waitlist === true; } else if (d.do === 'off') over.closed = true;
    else if (d.do === 'on') over.closed = false;
    else if (d.do === 'edit') {
      if (d.date || d.time) over.starts_at = moment(d.date || isoDay(s.starts_at), d.time || eastTime(s.starts_at));
      if (d.place !== undefined) over.place = checkPlace(d.place);
      if (d.level !== undefined) over.level = level(d.level);
      for (const [k, max] of [['label', 40], ['note', 160], ['price', 20]]) if (d[k] !== undefined) over[k] = text(d[k], max);
    } else throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.');
    now.set(s.id, await save(sql, s, over));
  }
  const pairs = [...now].map(([k, s]) => [before.get(k), s]);
  const what = pairs.length > 3 ? `${pairs.length} sessions ${list.every((o) => o.do === 'add') ? 'added' : 'changed'}` : pairs.map(tell).join('. ');
  await sql('insert into changes (id, at, what, before, after) values ($1,$2,$3,$4,$5)', [id, clock.now(), what, JSON.stringify(pairs.map((p) => p[0])), JSON.stringify(pairs.map((p) => p[1]))]);
  return { id, what };
});
const eastTime = (d) => new Date(d).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
const name = (s) => `${dayAndDate(new Date(s.starts_at))}, ${clockTime(new Date(s.starts_at))}`;
// "Tuesday 1/5, 3pm: Booked"
export function tell([a, b]) {
  if (!a) return `${name(b)} added: ${state(b)}`;
  if (+new Date(a.starts_at) !== +new Date(b.starts_at)) return `${name(a)} moved to ${name(b)}`;
  const bits = [state(a) !== state(b) && state(b), a.place !== b.place && (b.place || 'no place yet'), (a.level !== b.level || a.label !== b.label) && (b.label || LEVELS[b.level])].filter(Boolean);
  return `${name(b)}: ${bits.join(', ') || 'details changed'}`;
}

export const undo = (id) => tx(async (sql) => {
  await sql('select pg_advisory_xact_lock(7311)');
  const [c] = await sql('select * from changes where id=$1', [String(id ?? '')]);
  if (!c) throw new Say(404, 'gone', 'I can’t find that change anymore.');
  if (c.undone_at) return c;
  for (let i = 0; i < c.after.length; i++) {
    const was = c.before[i], is = c.after[i];
    const [s] = await sql('select * from slots where id=$1 for update', [is.id]);
    if (!s || s.rev !== is.rev) throw new Say(409, 'stale', 'One of those sessions has changed again since, so I left everything alone. Change it back in the list.');
    if (was) await save(sql, s, was);
    else if ((await sql('select 1 from bookings where slot_id=$1 limit 1', [s.id])).length) await save(sql, s, { closed: true });
    else await sql('delete from slots where id=$1', [s.id]);
  }
  await sql('update changes set undone_at=$2 where id=$1', [c.id, clock.now()]);
  return c;
});
