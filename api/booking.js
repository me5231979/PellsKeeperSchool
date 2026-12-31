import { handle, json, body, readToken, token, Say, ipKey } from './_lib/http.js';
import { lookUp, parentAct, answer, limit, bookingOn } from './_lib/core.js';
import { look, giveBack, tooSoon } from './_lib/asks.js';
import { flush, when, what, pretty } from './_lib/mail.js';
import { googleLink } from './_lib/calendar.js';
import { clock, byWhen, clockTime, dayAndDate } from './_lib/time.js';

// Both links in a message end up here: a family's own booking, and Laurie's accept or decline.
// Opening one only shows it. Nothing changes until someone presses a button, so a mail scanner can't answer for them.
const see = ({ s, b }, coach) => ({
  ask: !bookingOn() || undefined, // answered on this page, not by email
  status: s.closed && (b.status === 'declined' || !bookingOn()) ? 'off' : b.status, keeper: b.keeper, when: when(s), day: dayAndDate(s.starts_at), time: clockTime(s.starts_at), what: what(s), place: s.place, price: s.price,
  fixed: (!bookingOn() && b.status === 'confirmed' && tooSoon(s)) || undefined, // too close to cancel here
  reason: b.reason, over: +s.starts_at <= +clock.now(),
  until: b.offer_until && byWhen(b.offer_until), check: b.proof === 'asked' && ['offered', 'passed'].includes(b.status),
  ...(coach ? { parent: b.parent, phone: pretty(b.phone), grade: b.grade, spots: s.spots } : b.status === 'confirmed' && !s.closed ? { google: googleLink(s, b), ics: `/api/calendar?t=${token('calendar', b.id)}` } : {}),
});

export const POST = handle(async (request) => {
  const d = await body(request, 2_000);
  const coach = d.as === 'coach';
  const id = readToken(coach ? 'coach' : 'parent', d.t);
  if (!bookingOn()) {
    if (coach || (d.action && d.action !== 'cancel')) throw new Say(400, 'shape', 'Try that again.');
    if (d.action) await limit(`act:${ipKey(request)}`, 60, 1);
    return json(see(d.action ? await giveBack(id) : await look(id)));
  }
  if (!d.action) return json(see(await lookUp(id), coach));
  await limit(`act:${ipKey(request)}`, 60, 1);
  let out;
  if (coach) {
    if (!['accept', 'decline'].includes(d.action)) throw new Say(400, 'shape', 'Try that again.');
    out = await answer(id, d.action === 'accept', { reason: d.reason, place: d.place, keepClosed: d.keepClosed === true });
  } else out = await parentAct(id, d.action, { mailed: true });
  await flush(6).catch((e) => console.error(JSON.stringify({ flush: e.code || e.name })));
  return json(see(out, coach));
});
