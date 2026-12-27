import { handle, json, same, Say } from './_lib/http.js';
import { tick } from './_lib/core.js';
import { flush } from './_lib/mail.js';

export const GET = handle(async (request) => {
  const s = process.env.CRON_SECRET || '';
  if (s.length < 16 || !same(request.headers.get('authorization') || '', `Bearer ${s}`)) throw new Say(401, 'cron', 'No.');
  await tick();
  return json({ ok: true, sent: await flush(120, 50_000) });
});
