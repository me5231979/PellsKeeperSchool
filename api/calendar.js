import { handle, readToken, Say } from './_lib/http.js';
import { lookUp } from './_lib/core.js';
import { ics } from './_lib/calendar.js';
import { shown } from './_lib/asks.js';
import { clock } from './_lib/time.js';

export const GET = handle(async (request) => {
  const { s, b } = await lookUp(readToken('calendar', new URL(request.url).searchParams.get('t')));
  if (shown(b).status !== 'confirmed') throw new Say(409, 'gone', 'This booking isn’t confirmed, so there’s nothing to add to your calendar.');
  return new Response(ics(s, b, 'PUBLISH', clock.now()), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="pells-session.ics"', 'cache-control': 'no-store' } });
});
