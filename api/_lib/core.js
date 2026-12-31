// The rules of booking. Every change to a session's spots happens while that session's row is locked,
// so two people tapping at the same moment are answered one after the other.
import { tx, q } from './db.js';
import { makeLink } from './door.js';
import { Say, newId, mac, siteUrl } from './http.js';
import { clock, HOUR, addDays, eastern, isoDay, hourOf, weekday, clockTime, dayAndDate } from './time.js';
import { write, writeSunday, textLine } from './mail.js';

const ACTIVE = "('held','confirmed','offered')";
const CUTOFF = 2 * HOUR;      // online booking closes this long before a session
const LAST_CALL = 1 * HOUR;   // nobody is left guessing closer to a session than this
const PROVE = 2 * HOUR;       // how long a new family has to tap the button in their email
const UNPROVEN = 12;         // spots new families can hold at once before they've tapped it, so nobody can fill the week with invented ones
const OFFER = 3 * HOUR;       // how long a waitlist family has to answer
const NUDGE = 4 * HOUR;       // when Laurie is reminded about a booking
const KEEP_DAYS = 30;         // how long a family's details are kept after the session

export const groupOf = (g) => (g === 'College' || +g >= 9 ? 'black' : +g >= 6 ? 'red' : 'yellow');
const earlier = (a, b) => (+a < +b ? a : b);

// ---------- Checking what people type ----------
const line = (v, max) => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max + 1);
export const checkName = (v, field, message) => {
  const s = line(v, 40);
  // Names go into emails, so nothing that could be a link gets through
  if (!s || s.length > 40 || s.split(' ').length > (field === 'keeper' ? 3 : 4) || !/^[\p{L}\p{M}][\p{L}\p{M} .,'’&()-]*$/u.test(s) || /\.\p{L}{2,}/u.test(s)) throw new Say(400, 'field', message, { field });
  return s;
};
export const checkEmail = (v) => {
  const s = line(v, 254).toLowerCase();
  if (s.length > 254 || !/^[^\s@,;<>"()]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s) || s.includes('..')) throw new Say(400, 'field', 'Check the email address. That’s where the confirmation goes.', { field: 'email' });
  return s;
};
export const checkPhone = (v) => {
  const d = line(v, 40).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) throw new Say(400, 'field', 'Enter a phone number with area code, like 410-555-0123.', { field: 'phone' });
  return `+1${d}`;
};
export const GRADES = ['K', ...Array.from({ length: 12 }, (_, i) => String(i + 1)), 'College'];
export const checkPlace = (v) => { const s = line(v, 80); return !s || /\btb[da]\b/i.test(s) ? null : s.slice(0, 80); };
const checkNote = (v, max = 200) => line(v, max).slice(0, max) || null;

const SLOW = 'That’s a lot of bookings at once. Text Laurie at (908) 338-7026 and you’ll get sorted.';
export async function limit(k, max, hours) {
  const slice = Math.floor(+clock.now() / (hours * HOUR));
  const [r] = await q('insert into limits (k, slice, n) values ($1,$2,1) on conflict (k, slice) do update set n = limits.n + 1 returning n', [`${k}:${hours}`, slice]);
  if (r.n > max) throw new Say(429, 'slow', SLOW);
}

// ---------- Inside a lock ----------
const lockSlot = async (sql, id) => {
  const [s] = await sql('select * from slots where id=$1 for update', [String(id ?? '')]);
  if (!s) throw new Say(404, 'gone', 'That session isn’t on the schedule anymore.');
  return s;
};
const lockBooking = async (sql, id) => {
  const [b0] = await sql('select slot_id from bookings where id=$1', [id]);
  if (!b0) throw new Say(404, 'gone', 'This booking is over, and its details have been deleted.');
  const s = await lockSlot(sql, b0.slot_id);
  const [b] = await sql('select * from bookings where id=$1', [id]);
  if (!b) throw new Say(404, 'gone', 'This booking is over, and its details have been deleted.');
  return [s, b];
};
const activeIn = async (sql, slotId) => (await sql(`select count(*)::int n from bookings where slot_id=$1 and status in ${ACTIVE}`, [slotId]))[0].n;
const set = async (sql, b, fields) => {
  const all = { ...fields, changed_at: clock.now() };
  const keys = Object.keys(all);
  const [r] = await sql(`update bookings set ${keys.map((k, i) => `${k}=$${i + 2}`).join(', ')} where id=$1 returning *`, [b.id, ...Object.values(all)]);
  return r;
};
const answerBy = async (sql, s) => {
  const [{ hold_hours }] = await sql('select hold_hours from settings');
  let by = new Date(+clock.now() + hold_hours * HOUR);
  const h = hourOf(by);
  if (h >= 21 || h < 9) by = eastern(h >= 21 ? addDays(isoDay(by), 1) : isoDay(by), '09:00'); // her time never runs out while she's asleep
  return earlier(by, new Date(+s.starts_at - LAST_CALL));
};

// A freed spot goes to the first family waiting before anyone else sees it
async function refill(sql, s) {
  const now = clock.now();
  if (s.closed) return;
  while (+s.starts_at - CUTOFF > +now && await activeIn(sql, s.id) < s.spots) {
    const [next] = await sql("select * from bookings where slot_id=$1 and status='waiting' order by seq limit 1", [s.id]);
    if (!next) return;
    let until = new Date(+now + OFFER);
    const h = hourOf(now);
    if (h >= 21 || h < 7) until = eastern(h >= 21 ? addDays(isoDay(now), 1) : isoDay(now), '10:00'); // nobody loses a spot in their sleep
    const b = await set(sql, next, { status: 'offered', offer_until: earlier(until, new Date(+s.starts_at - LAST_CALL)) });
    await write(sql, 'offered', s, b, { quiet: true });
  }
}
const confirm = async (sql, s, b, quiet) => {
  const done = await set(sql, b, { status: 'confirmed', answer_by: null, offer_until: null });
  await write(sql, 'confirmed', s, done, { quiet });
  return done;
};
const placeIt = async (sql, s, place) => {
  if (s.place || !place) return s;
  const [r] = await sql('update slots set place=$2, version=version+1 where id=$1 returning *', [s.id, place]);
  return r;
};
const NEEDS_PLACE = () => new Say(409, 'place', 'Where is this session? The family’s confirmation needs it.');

// ---------- A parent ----------
export async function hold(d) {
  if (d.website) throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.'); // only a robot fills this in
  const who = {
    parent: checkName(d.parent, 'parent', 'Enter your name so Laurie knows who’s asking.'),
    phone: checkPhone(d.phone), email: checkEmail(d.email),
    keeper: checkName(d.keeper, 'keeper', 'Enter your keeper’s first name.'),
    grade: GRADES.includes(d.grade) ? d.grade : null,
  };
  if (!who.grade) throw new Say(400, 'field', 'Choose a grade so Laurie can place your keeper.', { field: 'grade' });
  const idem = /^[\w-]{16,64}$/.test(d.idem || '') ? d.idem : null;
  if (!idem) throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.');
  who.texts = d.texts === true;
  // Nobody can point the form at someone else and keep pressing. Counts bookings that were canceled too
  await limit(`to:${mac(who.email)}`, 12, 24);
  await limit(`to:${mac(who.phone)}`, 12, 24);
  // Laurie's own list, or someone who has used a link we mailed to this address. Everyone else has to, before the spot is really theirs
  const known = (await q("select 1 from families where email=$1 union all select 1 from bookings where email=$1 and proof='yes' and added_by='parent' limit 1", [who.email])).length > 0;
  if (!known) await limit('new:everyone', 40, 24); // each one costs an email. Families we know are never held up by strangers
  return tx(async (sql) => {
    const s = await lockSlot(sql, d.slot);
    if (!known) {
      await sql('select pg_advisory_xact_lock(7312)'); // counted one at a time
      if ((await sql("select count(*)::int n from bookings where status='offered' and proof='asked'"))[0].n >= UNPROVEN) throw new Say(429, 'slow', SLOW);
    }
    try {
      const b = await place(sql, s, who, { idem, waitlist: d.waitlist === true, unproven: !known, weekly: d.weekly === true });
      if (known && d.weekly === true) await joinSunday(sql, who.email);
      return { s, b, status: b.status === 'waiting' ? 'waiting' : 'held' };
    } catch (e) {
      if (e.code !== 'twice') throw e;
      // Whoever is typing hears what anyone else would. Only the family's own inbox learns the keeper is already in
      const free = await activeIn(sql, s.id) < s.spots;
      if (!free && d.waitlist !== true) throw TAKEN();
      if (e.dup.email) await write(sql, 'already', s, e.dup, { once: `already:${e.dup.id}:${isoDay(clock.now())}`, loose: true });
      return { s, b: null, status: free ? 'held' : 'waiting' };
    }
  });
}
const TAKEN = () => new Say(409, 'taken', 'Someone just took the last spot.');
// Someone who stopped these can only start them again from their own link
const joinSunday = (sql, email) => sql("insert into families (email, added_by, added_at) values ($1,'parent',$2) on conflict (email) do nothing", [email, clock.now()]);

// So a family that texts next week isn't asked for the same details again. Only filled from texts, because only a text proves whose phone it is
export const remember = (sql, who) => sql(`insert into phones (phone, keeper, grade, parent, email, used_at) values ($1,$2,$3,$4,$5,$6)
  on conflict (phone) do update set keeper=coalesce(phones.keeper, $2), grade=case when lower(coalesce(phones.keeper, $2))=lower($2) then $3 else phones.grade end, parent=coalesce($4, phones.parent), email=coalesce($5, phones.email), used_at=$6`,
[who.phone, who.keeper, who.grade, who.parent ?? null, who.email ?? null, clock.now()]);

// Takes a spot, or a place in line. The session is already locked. The site and texts both come through here
export async function place(sql, s, who, { idem, waitlist, halfway, unproven, weekly }) {
  const now = clock.now();
  const [again] = await sql('select * from bookings where idem=$1', [idem]);
  if (again) return again; // the same tap sent twice, or a retry after a dropped connection
  if (s.closed) throw new Say(409, 'gone', 'Laurie closed that session. Pick another time.');
  if (+s.starts_at - CUTOFF <= +now) throw new Say(409, 'late', 'Online booking closes 2 hours before a session. Text Laurie at (908) 338-7026.');
  const [dup] = await sql(`select * from bookings where slot_id=$1 and (email=$2 or phone=$3) and lower(keeper)=lower($4) and status in ('held','confirmed','waiting','offered')`, [s.id, who.email ?? null, who.phone, who.keeper]);
  if (dup) throw Object.assign(new Say(409, 'twice', dup.status === 'waiting' ? `${who.keeper} is already on this waitlist.` : `${who.keeper} already has a spot in this session.`), { dup });
  const [{ n }] = await sql(`select count(*)::int n from bookings b join slots s on s.id=b.slot_id where (b.email=$1 or b.phone=$2) and b.status in ('held','waiting','offered','confirmed') and s.starts_at > $3`, [who.email ?? null, who.phone, now]);
  if (n >= 10) throw new Say(409, 'many', SLOW);
  const free = await activeIn(sql, s.id) < s.spots;
  if (!free && !waitlist) throw TAKEN();
  const status = !free ? 'waiting' : halfway || unproven ? 'offered' : 'held';
  const until = status !== 'offered' ? null : halfway ? new Date(+now + halfway) : earlier(new Date(+now + PROVE), new Date(+s.starts_at - LAST_CALL));
  const [b] = await sql(`insert into bookings (id, slot_id, status, parent, phone, email, texts, keeper, grade, idem, answer_by, offer_until, n, created_at, changed_at, proof, weekly)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,$15,$16) returning *`,
  [newId(), s.id, status, who.parent ?? null, who.phone, who.email ?? null, !!who.texts, who.keeper, who.grade ?? null, idem,
    status === 'held' ? await answerBy(sql, s) : null, until, status === 'held' ? await shortNumber(sql) : null, now, !unproven ? 'yes' : status === 'offered' ? 'asked' : 'no', !!weekly]);
  if (status !== 'offered') await write(sql, status, s, b);
  else if (unproven) await write(sql, 'check', s, b);
  if (status === 'held') await write(sql, 'request', s, b);
  return b;
}
// Laurie answers "YES 12". Numbers run 11 to 99 and round again, so a late or repeated YES never lands on a newer family
const shortNumber = async (sql) => {
  const [{ last_n }] = await sql('select last_n from settings for update');
  const taken = new Set((await sql("select n from bookings where status='held' and n is not null")).map((r) => r.n));
  let n = last_n;
  do n = n >= 99 && taken.size < 80 ? 11 : n >= 999 ? 11 : n + 1; while (taken.has(n));
  await sql('update settings set last_n=$1', [n]);
  return n;
};
// The keeper's name and grade arrived for a spot that was held mid-conversation
export const finishHold = (id, who) => tx(async (sql) => {
  const [s, b] = await lockBooking(sql, id);
  if (b.status !== 'offered' || b.keeper !== HALFWAY) throw new Say(409, 'gone', 'That hold ran out. Text the time again.');
  const [dup] = await sql("select 1 from bookings where slot_id=$1 and phone=$2 and lower(keeper)=lower($3) and status in ('held','confirmed','waiting','offered')", [s.id, b.phone, who.keeper]);
  if (dup) { await set(sql, b, { status: 'passed', offer_until: null }); await refill(sql, s); throw new Say(409, 'twice', `${who.keeper} already has a spot in this session.`); }
  const held = await set(sql, b, { ...who, status: 'held', offer_until: null, answer_by: await answerBy(sql, s), n: await shortNumber(sql) });
  await remember(sql, held);
  await write(sql, 'held', s, held);
  await write(sql, 'request', s, held);
  return { s, b: held };
});
export const HALFWAY = 'Texting now';

// "mailed": they pressed the button behind the link in their email, so the address is really theirs
export const parentAct = (id, action, { mailed } = {}) => tx(async (sql) => {
  const [s, b] = await lockBooking(sql, id);
  if (+s.starts_at <= +clock.now()) throw new Say(409, 'late', 'This session has already started.');
  if (action === 'cancel') {
    if (['held', 'confirmed', 'waiting', 'offered'].includes(b.status)) {
      const took = b.status !== 'waiting';
      const gone = await set(sql, b, { status: b.status === 'offered' ? 'passed' : 'cancelled', answer_by: null, offer_until: null });
      if (['held', 'confirmed'].includes(b.status)) {
        await write(sql, 'cancelled', s, gone, { wasConfirmed: b.status === 'confirmed' });
        await write(sql, 'dropped', s, gone);
      }
      if (took) await refill(sql, s);
    }
  } else if (action === 'take') {
    if (b.status === 'offered') {
      const held = await set(sql, b, { status: 'held', offer_until: null, answer_by: await answerBy(sql, s), n: await shortNumber(sql), ...(mailed ? { proof: 'yes' } : {}) });
      if (mailed && b.weekly && b.email) await joinSunday(sql, b.email);
      await write(sql, 'held', s, held);
      await write(sql, 'request', s, held);
    } else if (!['held', 'confirmed'].includes(b.status)) throw new Say(409, 'gone', 'That spot has gone to the next family.');
  } else throw new Say(400, 'shape', 'Try that again.');
  return look(sql, id);
});
const look = async (sql, id) => {
  const [b] = await sql('select * from bookings where id=$1', [id]);
  if (!b) throw new Say(404, 'gone', 'This booking is over, and its details have been deleted.');
  const [s] = await sql('select * from slots where id=$1', [b.slot_id]);
  return { s, b };
};
// Who Laurie has said yes to. The number of spots left goes by these: a request that's still waiting doesn't move it
const IN = "('confirmed','offered')";
const insideOf = async (sql, slotId) => (await sql(`select count(*)::int n from bookings where slot_id=$1 and status in ${IN}`, [slotId]))[0].n;
// A time that fills up takes a waitlist by itself. One she marked Booked by hand (it remembers what it was) only does when she says so
export const takesWait = (s, taken) => s.waitlist || (s.was == null && taken > 0 && taken >= s.spots);
// Everyone who asks sees "Request sent" first, and an automatic yes shows a few minutes later, like one of Laurie's. Showing it at once would tell a stranger the child is on her list
const pause = (id) => (2 + parseInt(Buffer.from(mac(`pause:${id}`)).toString('hex').slice(0, 6), 16) % 6) * 60_000;
export const shown = (b) => (b.auto && b.status === 'confirmed' && +clock.now() < +b.created_at + pause(b.id) ? { ...b, status: 'held' } : b);
export { openNow, activeIn, ACTIVE, insideOf, IN };
export const lookUp = (id) => look(q, id);

// ---------- Laurie ----------
export const answer = (id, yes, { reason, place, keepClosed } = {}) => tx(async (sql) => {
  let [s, b] = await lockBooking(sql, id);
  if (yes) {
    if (b.status === 'held') {
      s = await placeIt(sql, s, checkPlace(place));
      if (!s.place) throw NEEDS_PLACE();
      await confirm(sql, s, b);
      if (checkPlace(place)) await confirmStuck(sql, s, id);
    }
  } else if (['held', 'confirmed', 'offered', 'waiting'].includes(b.status)) {
    const no = await set(sql, b, { status: 'declined', reason: checkNote(reason), answer_by: null, offer_until: null });
    await write(sql, 'declined', s, no, { wasConfirmed: b.status === 'confirmed' });
    if (keepClosed && b.status !== 'waiting') s = (await sql('update slots set spots=greatest(spots-1,0) where id=$1 returning *', [s.id]))[0];
    await refill(sql, s);
  }
  return look(sql, id);
});
// Bookings that ran past their time only because the session had no place
const confirmStuck = async (sql, s, not) => {
  const [{ no_answer }] = await sql('select no_answer from settings');
  if (no_answer !== 'keep') return;
  for (const b of await sql("select * from bookings where slot_id=$1 and status='held' and answer_by <= $2 and id <> $3", [s.id, clock.now(), not])) await confirm(sql, s, b);
};

export const addTexted = (d) => tx(async (sql) => {
  let s = await lockSlot(sql, d.slot);
  if (+s.starts_at <= +clock.now()) throw new Say(409, 'late', 'That session has already started.');
  const keeper = checkName(d.keeper, 'keeper', 'Who is it? A first name is enough.');
  const email = String(d.email || '').trim() ? checkEmail(d.email) : null;
  const phone = String(d.phone || '').trim() ? checkPhone(d.phone) : null;
  if (email || phone) {
    s = await placeIt(sql, s, checkPlace(d.place));
    if (!s.place) throw NEEDS_PLACE();
  }
  const now = clock.now();
  const [b] = await sql(`insert into bookings (id, slot_id, status, email, phone, texts, keeper, grade, added_by, idem, created_at, changed_at)
    values ($1,$2,'confirmed',$3,$4,$4::text is not null,$5,$6,'laurie',$7,$8,$8) on conflict (idem) do nothing returning *`,
  [newId(), s.id, email, phone, keeper, GRADES.includes(d.grade) ? d.grade : null, /^[\w-]{16,64}$/.test(d.idem || '') ? d.idem : newId(), now]);
  if (b) await write(sql, 'confirmed', s, b);
  return { s, b };
});

// Several changes go through together or not at all
export const changeSlots = (list) => tx(async (sql) => { if (list.length > 1) await sql('select pg_advisory_xact_lock(7311)'); for (const d of [...list].sort((a, b) => (a.slot < b.slot ? -1 : 1))) await change(sql, d); });
export const changeSlot = (d) => changeSlots([d]);
const change = async (sql, d) => {
  let s = await lockSlot(sql, d.slot);
  const old = s;
  if (d.spots !== undefined) {
    const n = Number(d.spots);
    if (!Number.isInteger(n) || n < 0 || n > 40) throw new Say(400, 'field', 'Spots has to be a number from 0 to 40.');
    [s] = await sql('update slots set spots=$2 where id=$1 returning *', [s.id, n]);
  }
  if (d.place !== undefined || d.time !== undefined || d.date !== undefined) {
    const place = d.place === undefined ? s.place : checkPlace(d.place);
    if (s.place && !place) throw new Say(400, 'field', 'Type the new location.');
    const at = d.time === undefined ? s.starts_at : moment(d.date || isoDay(s.starts_at), d.time);
    if (+at !== +s.starts_at && +at <= +clock.now()) throw new Say(400, 'field', 'That time has already passed.');
    if (+at !== +s.starts_at || place !== s.place) {
      [s] = await sql('update slots set place=$2, starts_at=$3, version=version+1 where id=$1 returning *', [s.id, place, at]);
      const timeMoved = +at !== +old.starts_at;
      for (const b of await sql("select * from bookings where slot_id=$1 and status in ('held','confirmed')", [s.id])) {
        if (b.status === 'confirmed' && (old.place || timeMoved)) await write(sql, 'moved', s, b);
        else if (b.status === 'held' && timeMoved) await write(sql, 'held', s, b, { moved: true });
      }
      if (timeMoved) await sql(`update bookings set answer_by = least(answer_by, $2::timestamptz) where slot_id=$1 and status='held'`, [s.id, new Date(+s.starts_at - LAST_CALL)]);
      if (place) await confirmStuck(sql, s, '');
    }
  }
  if (d.off === true && !s.closed) {
    const reason = checkNote(d.reason);
    [s] = await sql('update slots set closed=true where id=$1 returning *', [s.id]);
    for (const b of await sql(`select * from bookings where slot_id=$1 and status in ${ACTIVE.replace(')', ",'waiting')")}`, [s.id])) {
      const off = await set(sql, b, { status: 'declined', reason, answer_by: null, offer_until: null });
      await write(sql, 'calledoff', s, off);
    }
  }
  if (d.off === false) [s] = await sql('update slots set closed=false where id=$1 returning *', [s.id]);
  await refill(sql, s);
};

const moment = (date, time) => {
  if (!/^20\d\d-\d\d-\d\d$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '') || isoDay(eastern(date, '12:00')) !== date) throw new Say(400, 'field', 'One of the sessions has a date or time I can’t read.');
  return eastern(date, time);
};

// Posting again only adds and updates. A session left out of the new list stays as it is.
export const postWeek = (list, id) => tx(async (sql) => {
  if (!Array.isArray(list) || !list.length || list.length > 80) throw new Say(400, 'shape', 'There are no sessions to post.');
  const now = clock.now();
  await sql('select pg_advisory_xact_lock(7311)');
  // The same list pressed twice, or sent again after a dropped connection, counts once
  if (/^[\w-]{8,64}$/.test(id || '') && !(await sql('insert into limits (k, slice, n) values ($1, $2, 1) on conflict do nothing returning n', [`post:${id}:24`, Math.floor(+now / (24 * HOUR))])).length) return { added: 0, updated: 0, again: true };
  let added = 0, updated = 0;
  const used = new Set();
  for (const x of list) {
    const at = moment(x.date, x.time);
    if (+at <= +now) continue;
    if (+at > +now + 60 * 24 * HOUR) throw new Say(400, 'field', `${x.date} is more than two months away. Check the date.`);
    const level = ['yellow', 'red', 'black', 'all'].includes(x.level) ? x.level : 'all';
    const spots = Math.max(0, Math.min(20, Math.trunc(+x.spots || 0)));
    const place = checkPlace(x.place);
    const row = [level, checkNote(x.label, 40), checkNote(x.note, 160), checkNote(x.price, 20)];
    const there = (await sql('select * from slots where starts_at=$1 and not closed order by created_at, id for update', [at])).filter((s) => !used.has(s.id));
    const s = there.find((o) => o.level === level) || there[0];
    if (s) {
      // "Room for 2" means two more, on top of the families already in from the site
      const booked = await activeIn(sql, s.id);
      let [n] = await sql('update slots set level=$2, label=$3, note=$4, price=$5, spots=$6 where id=$1 returning *', [s.id, ...row, booked + spots]);
      used.add(s.id);
      if (place && place !== s.place) {
        const [m] = await sql('update slots set place=$2, version=version+1 where id=$1 returning *', [s.id, place]);
        if (s.place) for (const b of await sql("select * from bookings where slot_id=$1 and status='confirmed'", [s.id])) await write(sql, 'moved', m, b);
        await confirmStuck(sql, m, '');
        n = m;
      }
      await refill(sql, n);
      updated++;
    } else {
      const id = newId();
      await sql('insert into slots (id, starts_at, level, label, note, price, spots, place) values ($1,$2,$3,$4,$5,$6,$7,$8)', [id, at, ...row, spots, place]);
      used.add(id);
      added++;
    }
  }
  if (!added && !updated) throw new Say(400, 'field', 'Every session in that list has already passed. Check the dates.');
  return { added, updated };
});

// ---------- What people see ----------
const slotsFrom = (from, to) => q(`select s.*, count(b.*) filter (where b.status in ${ACTIVE})::int active, count(b.*) filter (where b.status in ${IN})::int inn,
    (array_agg(b.grade order by b.created_at) filter (where b.status in ('held','confirmed') and b.grade is not null))[1] first_grade
  from slots s left join bookings b on b.slot_id=s.id where not s.gone and s.starts_at > $1 and s.starts_at < $2 group by s.id order by s.starts_at, s.created_at`, [from, to]);

// Online booking is its own switch. Without it the site still shows the live schedule, and families ask for a spot the way they do today
export const bookingOn = () => process.env.BOOKING === 'on';
export async function publicWeek() {
  const now = clock.now(), on = bookingOn();
  const rows = (await slotsFrom(now, new Date(+now + (on ? 14 : 60) * 24 * HOUR))).filter((s) => !s.closed);
  // An automatic yes doesn't move the number until the family can see it, or the number would give it away
  if (!on) for (const b of await q("select id, slot_id, auto, status, created_at from bookings where auto and status='confirmed' and created_at > $1", [new Date(+now - 10 * 60_000)])) { const s = rows.find((x) => x.id === b.slot_id); if (s && shown(b).status === 'held') s.inn--; }
  const days = [...Map.groupBy(rows, (s) => isoDay(s.starts_at))].map(([date, list]) => {
    const places = [...new Set(list.map((s) => s.place))];
    const main = places.length === 1 ? places[0] : list.map((s) => s.place).sort((a, b) => list.filter((s) => s.place === b).length - list.filter((s) => s.place === a).length)[0];
    return {
      day: weekday(list[0].starts_at), date, location: main || 'Location to come',
      sessions: list.map((s) => {
        const left = Math.max(0, s.spots - (on ? s.active : s.inn)), asked = !on && left > 0 && s.active >= s.spots; // asked: every spot left has a family waiting for Laurie's answer
        return {
          id: s.id, time: clockTime(s.starts_at), level: s.level, label: s.label || undefined, price: s.price || undefined,
          about: [s.place === main ? '' : s.place ? `This session is at ${s.place}.` : 'Location to come for this one.', s.note || ''].filter(Boolean).join(' ') || undefined,
          tag: s.level === 'all' && s.first_grade ? `${{ yellow: 'Yellow', red: 'Red', black: 'Black' }[groupOf(s.first_grade)]} so far` : undefined,
          location: s.place || (main ? 'Location to come' : undefined),
          ...(!left ? { booked: true } : { spots: left }), open: (!on && left > 0 && !s.counted && !s.inn) || undefined, asked: asked || undefined,
          waitlist: ((!left && on) || ((!left || asked) && takesWait(s, s.active))) || undefined, late: (on && +s.starts_at - CUTOFF <= +now) || undefined, soon: (!on && +s.starts_at - +now < 24 * HOUR) || undefined,
        };
      }),
    };
  });
  // Families can ask from the site once Laurie's own phone is there to hear about it. Until then the form opens their texts or email, as before
  const ask = !on && (await q("select 1 from devices d join setups s on s.id=d.setup_id where s.role='laurie' and d.off_at is null limit 1")).length > 0;
  if (!on) return rows.length || (await q('select 1 from slots limit 1')).length ? { live: true, ...(ask && { ask }), days } : { live: false }; // nothing posted here yet: the site keeps the schedule in its own file
  return { live: true, booking: true, line: textLine() || undefined, full: rows.length > 0 && rows.every((s) => s.active >= s.spots), days };
}

const openNow = async () => {
  const now = clock.now();
  const rows = (await slotsFrom(new Date(+now + CUTOFF), new Date(+now + 8 * 24 * HOUR))).filter((s) => !s.closed).map((s) => ({ ...s, left: Math.max(0, s.spots - s.active) }));
  return [rows.filter((s) => s.left > 0), rows.filter((s) => !s.left)];
};
const nextSunday = (now) => { let d = isoDay(now); while (new Date(`${d}T12:00:00Z`).getUTCDay()) d = addDays(d, 1); return d; };

export async function coachWeek() {
  const now = clock.now();
  const slots = await slotsFrom(new Date(+now - 3 * HOUR), new Date(+now + 21 * 24 * HOUR));
  const people = await q("select * from bookings where slot_id = any($1) and status in ('held','confirmed','waiting','offered') order by seq", [slots.map((s) => s.id)]);
  const [st] = await q('select * from settings');
  const [fam] = await q('select count(*) filter (where unsub_at is null)::int n from families');
  const failed = await q(`select o.id, o.kind, o.to_addr, b.parent, b.phone, b.keeper from outbox o left join bookings b on b.id=o.booking_id where o.status='failed' order by o.id desc limit 20`);
  const [hb] = await q('select at from heartbeat');
  const [late] = await q("select count(*)::int n from outbox where status in ('queued','sending') and tries > 0 and created_at < $1", [new Date(+now - HOUR)]);
  const [quiet] = await q('select stopped_at from phones where phone=$1', [process.env.COACH_PHONE || '']);
  const [open] = await openNow();
  const sunday = nextSunday(now);
  return {
    slots: slots.map((s) => ({
      id: s.id, date: isoDay(s.starts_at), day: dayAndDate(s.starts_at), time: clockTime(s.starts_at), at: s.starts_at, level: s.level, label: s.label, place: s.place, spots: s.spots, active: s.active, closed: s.closed, price: s.price,
      people: people.filter((b) => b.slot_id === s.id).map((b) => ({ id: b.id, status: b.status, keeper: b.keeper, grade: b.grade, parent: b.parent, phone: b.phone, email: b.email, by: b.added_by, check: b.proof === 'asked' && b.status === 'offered', answerBy: b.answer_by, offerUntil: b.offer_until })),
    })),
    settings: { hold_hours: st.hold_hours, no_answer: st.no_answer, open_spots: st.open_spots },
    places: (await q('select place, count(*) n from slots where place is not null group by place order by n desc limit 5')).map((r) => r.place),
    email: { families: fam.n, open: open.length, date: sunday, done: st.sunday_done && st.sunday_done >= sunday, skip: !!st.skip_sunday && st.skip_sunday === sunday, isToday: sunday === isoDay(now) },
    failed, late: late.n, textsStopped: !!quiet?.stopped_at, stuck: process.env.VERCEL_ENV === 'production' && (!hb.at || +now - +hb.at > 3 * HOUR),
    standin: process.env.MAIL_MODE !== 'live',
  };
}

export async function sendWeek() {
  const now = clock.now();
  const [open, full] = await openNow();
  if (!open.length) throw new Say(409, 'none', 'Nothing is open right now, so there’s nothing to send.');
  return tx(async (sql) => {
    const n = await writeSunday(sql, open, full, isoDay(now));
    // Sent on Friday, Saturday or Sunday, this is the week's email, so Sunday's doesn't go out on top of it
    if (['Friday', 'Saturday', 'Sunday'].includes(weekday(now))) await sql('update settings set sunday_done=$1', [nextSunday(now)]);
    return n;
  });
}
export const skipSunday = (on) => q('update settings set skip_sunday=$1', [on ? nextSunday(clock.now()) : null]);

export async function addFamilies(text) {
  const found = [...new Set(String(text).slice(0, 20_000).toLowerCase().match(/[^\s@,;<>"()]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [])].slice(0, 500);
  if (!found.length) throw new Say(400, 'field', 'I couldn’t find any email addresses in that.');
  const rows = await q("insert into families (email, added_by, added_at) select unnest($1::text[]), 'laurie', $2 on conflict (email) do nothing returning email", [found, clock.now()]);
  return { added: rows.length, already: found.length - rows.length };
}

// ---------- The clock's work: runs every half hour ----------
export async function tick() {
  const now = clock.now();
  const each = async (rows, work) => { // one bad row never stops the rest
    for (const r of rows) await tx((sql) => work(sql, r.id)).catch((e) => console.error(JSON.stringify({ tick: r.id, kind: e.code || e.name })));
  };
  await each(await q("select id from bookings where status='offered' and offer_until <= $1 order by offer_until", [now]), async (sql, id) => {
    const [s, b] = await lockBooking(sql, id);
    if (b.status !== 'offered' || +b.offer_until > +now) return;
    const out = await set(sql, b, { status: 'passed', offer_until: null });
    if (b.keeper === HALFWAY) await write(sql, 'ranout', s, out);
    await refill(sql, s);
  });
  await each(await q("select id from bookings where status='held' and answer_by <= $1", [now]), async (sql, id) => {
    const [s, b] = await lockBooking(sql, id);
    if (b.status !== 'held' || +b.answer_by > +now) return;
    if (+s.starts_at <= +now) { await set(sql, b, { status: 'confirmed', answer_by: null }); return; } // the clock was down; no point in telling anyone now
    const [{ no_answer }] = await sql('select no_answer from settings');
    if (no_answer === 'keep' && s.place) await confirm(sql, s, b, true);
    else if (no_answer === 'keep') await write(sql, 'nudge', s, b, { once: `noplace:${b.id}:${isoDay(now)}` });
    else if (no_answer === 'release') { await write(sql, 'released', s, await set(sql, b, { status: 'released', answer_by: null }), { quiet: true }); await refill(sql, s); }
  });
  const h = hourOf(now);
  if (h >= 8 && h < 21) await each(await q("select id from bookings where status='held' and nudged_at is null and changed_at <= $1 and answer_by > $2", [new Date(+now - NUDGE), now]), async (sql, id) => {
    const [s, b] = await lockBooking(sql, id);
    if (b.status !== 'held' || b.nudged_at) return;
    await write(sql, 'nudge', s, await set(sql, b, { nudged_at: now }));
  });
  if (weekday(now) === 'Sunday') {
    const today = isoDay(now);
    const [st] = await q('select * from settings');
    const done = st.sunday_done && st.sunday_done === today, skip = st.skip_sunday && st.skip_sunday === today;
    const [open] = await openNow();
    if (h >= 15 && h < 18 && !open.length && !done && !skip) await tx((sql) => write(sql, 'noweek', null, null, { once: `noweek:${today}` }));
    if (h >= 18 && h < 22 && open.length && !done && !skip) await sendWeek();
  }
  const old = new Date(+now - KEEP_DAYS * 24 * HOUR);
  await q('delete from bookings b using slots s where s.id=b.slot_id and s.starts_at < $1', [old]);
  await q("delete from outbox where created_at < $1", [old]);
  await q('delete from phones where used_at < $1 and stopped_at is null', [old]);
  await q('update phones set keeper=null, grade=null, parent=null, email=null, talk=null, talk_data=null where used_at < $1 and stopped_at is not null', [old]);
  await q('update inbound set body=null where at < $1 and body is not null', [new Date(+now - 24 * HOUR)]);
  await q('delete from inbound where at < $1', [new Date(+now - 7 * 24 * HOUR)]);
  await q('delete from setups s where until < $1 and not exists (select 1 from devices d where d.setup_id=s.id)', [now]);
  await q('delete from limits where slice < 0 or ctid in (select ctid from limits where split_part(k, \':\', array_length(string_to_array(k, \':\'), 1))::int * slice * 3600000 < $1)', [+now - 48 * HOUR]);
  await q('update heartbeat set at=$1', [now]); // last, so it only says all is well when it is
}

// ---------- Laurie's sign-in ----------
// Mailed or texted to her: once, within half an hour
export const signinLink = async () => (await makeLink('laurie', 'Laurie', { hours: 0.5, uses: 1 })).url.replace('?setup=', '#');
