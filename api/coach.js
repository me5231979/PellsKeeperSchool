import { handle, json, body, mac, same, Say, siteUrl, ipKey } from './_lib/http.js';
import * as core from './_lib/core.js';
import { q, tx } from './_lib/db.js';
import { write, flush } from './_lib/mail.js';
import { readWeek } from './_lib/read-week.js';
import { clock, isoDay } from './_lib/time.js';

// Laurie has no password. A link mailed or texted to her signs one phone in, once, and that phone stays signed in.
// Changing COACH_KEY signs every phone out, which is what to do if one is lost.
const COOKIE = 'pks_coach';
const key = () => { const k = process.env.COACH_KEY || ''; if (k.length < 32) throw new Error('COACH_KEY is missing or too short'); return k; };
const badge = () => mac(`coach:${key()}`);
const signedIn = (request) => same((request.headers.get('cookie') || '').match(/(?:^|;\s*)pks_coach=([\w-]+)/)?.[1] || '', badge());
const cookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${siteUrl().startsWith('https') ? '; Secure' : ''}`;
const who = (request) => { if (!signedIn(request)) throw new Say(401, 'signin', 'Open your private link on this phone to sign in.'); };

export const GET = handle(async (request) => { who(request); return json(await core.coachWeek()); });

export const POST = handle(async (request) => {
  const d = await body(request, 40_000);
  if (d.action === 'signin') {
    await core.limit(`signin:${ipKey(request)}`, 20, 1);
    if (!await core.useLink(d.key)) throw new Say(401, 'signin', 'That link has been used or has run out. Ask for a new one below.');
    return json({ ok: true }, 200, { 'set-cookie': cookie(badge(), 400 * 24 * 3600) });
  }
  if (d.action === 'sendlink') { // only ever goes to Laurie's own address
    await core.limit(`sendlink:${ipKey(request)}`, 4, 1);
    await core.limit('sendlink', 12, 24);
    const url = await core.signinLink();
    await tx((sql) => write(sql, 'link', null, null, { url }));
    await flush(2);
    return json({ ok: true });
  }
  who(request);
  let said;
  switch (d.action) {
    case 'signout': return json({ ok: true }, 200, { 'set-cookie': cookie('', 0) });
    case 'read': return json(readWeek(String(d.text || '').slice(0, 20_000), isoDay(clock.now()), (await q('select open_spots from settings'))[0].open_spots));
    case 'post': said = await core.postWeek(d.sessions, d.id); break;
    case 'answer': await core.answer(String(d.id), d.yes === true, { reason: d.reason, place: d.place, keepClosed: d.keepClosed === true }); break;
    case 'add': await core.addTexted(d); break;
    case 'slot': await core.changeSlot(d); break;
    case 'send': said = { sent: await core.sendWeek() }; break;
    case 'skip': await core.skipSunday(d.on === true); break;
    case 'families': said = await core.addFamilies(d.text); break;
    case 'settings': {
      const h = Math.trunc(+d.hold_hours), o = Math.trunc(+d.open_spots);
      if (!(h >= 1 && h <= 72) || !(o >= 1 && o <= 20) || !['keep', 'release'].includes(d.no_answer)) throw new Say(400, 'field', 'Hours go from 1 to 72, and spots from 1 to 20.');
      await q('update settings set hold_hours=$1, open_spots=$2, no_answer=$3', [h, o, d.no_answer]);
      break;
    }
    case 'dismiss': await q("delete from outbox where id=$1 and status='failed'", [Number.isSafeInteger(d.id) ? d.id : 0]); break;
    default: throw new Say(400, 'shape', 'Try that again.');
  }
  await flush(8).catch((e) => console.error(JSON.stringify({ flush: e.code || e.name })));
  return json({ ok: true, said, week: await core.coachWeek() });
});
