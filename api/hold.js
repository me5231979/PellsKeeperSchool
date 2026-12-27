import { handle, json, body, token, ipKey } from './_lib/http.js';
import { hold, limit } from './_lib/core.js';
import { flush } from './_lib/mail.js';

export const POST = handle(async (request) => {
  const d = await body(request, 4_000);
  await limit(`hold:${ipKey(request)}`, 10, 1);
  await limit(`hold:${ipKey(request)}`, 25, 24);
  await limit('hold:everyone', 80, 1);
  const { b } = await hold(d);
  await flush(4).catch((e) => console.error(JSON.stringify({ flush: e.code || e.name }))); // the spot is safe even if an email isn't; the clock tries again
  return json({ status: b.status, link: `/booking#${token('parent', b.id)}` });
});
