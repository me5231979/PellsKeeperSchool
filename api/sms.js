import { createHmac } from 'node:crypto';
import { handle, same, Say, siteUrl } from './_lib/http.js';
import { onText } from './_lib/texts.js';
import { bookingOn } from './_lib/core.js';
import { flush } from './_lib/mail.js';

// Where the text service hands over each text. Its signature proves the text really came through it
export const POST = handle(async (request) => {
  const secret = process.env.TWILIO_AUTH_TOKEN;
  if (!bookingOn() || process.env.TEXT_MODE !== 'live' || !secret) throw new Say(404, 'off', 'Texts are off.');
  const raw = await request.text();
  if (raw.length > 20_000) throw new Say(413, 'big', 'Too long.');
  const p = new URLSearchParams(raw);
  const signed = `${siteUrl()}/api/sms${[...p.keys()].sort().map((k) => k + p.get(k)).join('')}`;
  if (!same(createHmac('sha1', secret).update(signed).digest('base64'), request.headers.get('x-twilio-signature') || '')) throw new Say(403, 'signature', 'Not signed.');
  await onText({ sid: p.get('MessageSid'), from: p.get('From'), body: p.get('Body') });
  await flush(4).catch((e) => console.error(JSON.stringify({ flush: e.code || e.name })));
  return new Response('<?xml version="1.0" encoding="UTF-8"?><Response/>', { headers: { 'content-type': 'text/xml' } });
}, { anyOrigin: true });
