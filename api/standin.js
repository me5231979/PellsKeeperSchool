import { handle, json, body, Say } from './_lib/http.js';
import { q } from './_lib/db.js';
import { onText } from './_lib/texts.js';
import { tick } from './_lib/core.js';
import { flush, textLine } from './_lib/mail.js';
import { randomUUID } from 'node:crypto';

// The preview's pretend phones and inbox. They need STANDIN=1 on a preview or on this computer, and nothing that really sends.
// Anything else, a setting nobody thought of included, keeps them shut
const only = () => { if (process.env.STANDIN !== '1' || !['preview', 'development'].includes(process.env.VERCEL_ENV) || process.env.MAIL_MODE === 'live' || process.env.TEXT_MODE === 'live') throw new Say(404, 'gone', 'Not here.'); };
export const GET = handle(async () => {
  only();
  return json({
    coach: process.env.COACH_PHONE, line: textLine(),
    out: await q('select id, channel, kind, to_addr, subject, body_text, body_html, calendar_method, status, created_at, next_try from outbox order by id desc limit 80'),
    in: await q('select sid, phone, body, at from inbound order by at desc limit 80'),
  });
});
export const POST = handle(async (request) => {
  only();
  const d = await body(request, 5_000);
  if (d.tick) await tick(); else await onText({ sid: `pretend-${randomUUID()}`, from: d.from, body: d.body });
  await flush(50);
  return json({ ok: true });
});
