import { handle, json } from './_lib/http.js';
import { publicWeek, bookingOn } from './_lib/core.js';

// The one list the site shows. The Sunday email is written from the same table.
// Vercel keeps each answer for 5 seconds. If the database can't be reached, it goes on handing out the last good one for up to two weeks,
// so this gives up quickly rather than keep a family waiting
export const GET = handle(async () => {
  let timer;
  const slow = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('slow'), { code: 'WEEK_SLOW' })), 4_500); });
  try {
    const week = await Promise.race([publicWeek(), slow]);
    return json(week, 200, bookingOn() ? {} : { 'cache-control': 'public, max-age=0, must-revalidate', 'vercel-cdn-cache-control': 'max-age=5, stale-if-error=1209600' });
  } finally { clearTimeout(timer); }
});
