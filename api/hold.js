import { handle, json, body, ipKey } from './_lib/http.js';
import { hold, limit, bookingOn } from './_lib/core.js';
import { ask } from './_lib/asks.js';
import { flush } from './_lib/mail.js';

export const POST = handle(async (request) => {
  const d = await body(request, 4_000);
  await limit(`hold:${ipKey(request)}`, 10, 1);
  await limit(`hold:${ipKey(request)}`, 25, 24);
  if (!bookingOn()) return json(await ask(d)); // the family's own page is where they see the answer
  const { status } = await hold(d);
  await flush(4).catch((e) => console.error(JSON.stringify({ flush: e.code || e.name }))); // the spot is safe even if an email isn't; the clock tries again
  return json({ status }); // the link to the booking only ever goes to the family's own inbox
});
