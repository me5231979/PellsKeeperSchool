import { handle, json, same, Say } from './_lib/http.js';
import { tick, bookingOn } from './_lib/core.js';
import { tidy } from './_lib/asks.js';
import { flush } from './_lib/mail.js';

export const GET = handle(async (request) => {
  const s = process.env.CRON_SECRET || '';
  if (s.length < 16 || !same(request.headers.get('authorization') || '', `Bearer ${s}`)) throw new Say(401, 'cron', 'No.');
  if (!bookingOn()) { await tidy(); return json({ ok: true }); }
  let ticked = true;
  try { await tick(); } catch (e) { ticked = false; console.error(JSON.stringify({ tick: 'failed', kind: e.code || e.name })); }
  return json({ ok: ticked, sent: await flush(120, 35_000) }, ticked ? 200 : 500); // messages still go out
});
