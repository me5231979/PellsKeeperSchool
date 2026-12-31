import { handle, json, body, ipKey, Say } from './_lib/http.js';
import { hold, limit, bookingOn } from './_lib/core.js';
import { flush } from './_lib/mail.js';

export const POST = handle(async (request) => {
  if (!bookingOn()) throw new Say(404, 'off', 'Online booking isn’t open yet. Text Laurie at (908) 338-7026.');
  const d = await body(request, 4_000);
  await limit(`hold:${ipKey(request)}`, 10, 1);
  await limit(`hold:${ipKey(request)}`, 25, 24);
  const { status } = await hold(d);
  await flush(4).catch((e) => console.error(JSON.stringify({ flush: e.code || e.name }))); // the spot is safe even if an email isn't; the clock tries again
  return json({ status }); // the link to the booking only ever goes to the family's own inbox
});
