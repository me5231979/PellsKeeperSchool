import { handle, json, body, readToken } from './_lib/http.js';
import { q } from './_lib/db.js';
import { clock } from './_lib/time.js';

// Mail apps with their own unsubscribe button post here directly, so this one takes requests from anywhere. The link is signed
export const POST = handle(async (request) => {
  const t = new URL(request.url).searchParams.get('t') || (await body(request, 2_000)).t;
  const email = Buffer.from(readToken('unsub', t), 'base64url').toString();
  await q('update families set unsub_at=coalesce(unsub_at, $2) where email=$1', [email, clock.now()]);
  return json({ ok: true });
}, { anyOrigin: true });
