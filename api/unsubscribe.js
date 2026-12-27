import { handle, json, body, readToken } from './_lib/http.js';
import { q } from './_lib/db.js';
import { clock } from './_lib/time.js';

// Mail apps with their own unsubscribe button post here directly, so this one takes requests from anywhere. The link is signed
export const POST = handle(async (request) => {
  const inLink = new URL(request.url).searchParams.get('t');
  const d = inLink ? { t: inLink } : await body(request, 2_000);
  const id = readToken('unsub', d.t);
  if (d.start === true) await q('update families set unsub_at=null where id=$1', [id]);
  else await q('update families set unsub_at=coalesce(unsub_at, $2) where id=$1', [id, clock.now()]);
  return json({ ok: true });
}, { anyOrigin: true });
