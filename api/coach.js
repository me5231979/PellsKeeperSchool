import { handle, json, body, Say, ipKey, siteUrl } from './_lib/http.js';
import * as door from './_lib/door.js';
import * as boards from './_lib/board.js';
import { hear, weekPlan } from './_lib/hear.js';
import * as core from './_lib/core.js';
import { publicKey, keep, isOn, alert } from './_lib/push.js';
import { forget } from './_lib/asks.js';
import { readPlayers, addPlayers, changePlayer, setAuto } from './_lib/players.js';
import { q, tx } from './_lib/db.js';
import { write, flush } from './_lib/mail.js';
import { readWeek } from './_lib/read-week.js';
import { clock, isoDay } from './_lib/time.js';

// Laurie's page. While online booking is off it's a plain board for the schedule; with it on, it's the full week.
const full = () => { if (!core.bookingOn()) throw new Say(404, 'off', 'Online booking isn’t switched on.'); };
const view = async (me) => ({
  ...(core.bookingOn() ? { booking: true, ...(await core.coachWeek()) } : { ...(await boards.board()), alerts: { key: publicKey(), on: await isOn(me.h) } }),
  site: process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : siteUrl()), // for families, so never a preview's own address
  me: { role: me.role, name: me.name, setup: me.id },
  ...(me.role === 'owner' ? { phones: await door.phones() } : {}),
});

// Each visit renews the phone's sign-in, so it only runs out after more than a year away
export const GET = handle(async (request) => { const me = await door.who(request); if (!core.bookingOn()) await forget(); return json(await view(me), 200, { 'set-cookie': door.stay(me.value) }); });

export const POST = handle(async (request) => {
  const d = await body(request, 40_000);
  if (d.action === 'signin') {
    await core.limit(`signin:${ipKey(request)}`, 20, 1);
    return json({ ok: true }, 200, { 'set-cookie': door.stay(await door.enter(d.key)) });
  }
  if (d.action === 'sendlink') { // only ever goes to Laurie's own address
    full();
    await core.limit(`sendlink:${ipKey(request)}`, 4, 1);
    await core.limit('sendlink', 12, 24);
    const url = await core.signinLink();
    await tx((sql) => write(sql, 'link', null, null, { url }));
    await flush(2);
    return json({ ok: true });
  }
  const me = await door.who(request);
  if (d.action === 'signout') { await door.signOut(me); return json({ ok: true }, 200, { 'set-cookie': door.leave() }); }
  if (['invite', 'switchoff'].includes(d.action)) {
    if (me.role !== 'owner') throw new Say(403, 'owner', 'Only the person who looks after the site can do that.');
    if (d.action === 'switchoff' && String(d.id) === me.id) throw new Say(400, 'self', 'That’s the phone you’re on.');
    const link = d.action === 'invite' ? await door.makeLink('laurie', 'Laurie’s phone') : await door.switchOff(String(d.id ?? ''));
    return json({ ok: true, link: link?.url, week: await view(me) });
  }
  if (d.action === 'alerts') { // this phone said yes. The first one goes out right away, so she sees that they work
    await keep(me.h, d.sub);
    const sent = d.quiet === true ? null : await alert({ title: 'Alerts are on', body: 'This is how a new request will look.', url: '/coach', tag: 'hello' }, { device: me.h });
    return json({ ok: true, sent, week: await view(me) });
  }
  if (['players', 'player', 'auto', 'seen'].includes(d.action)) {
    if (core.bookingOn()) throw new Say(409, 'on', 'Online booking is on now. Reload this page.');
    if (d.action === 'players' && d.check === true) return json(readPlayers(d.text));
    let added;
    if (d.action === 'players') added = await addPlayers(d.text);
    else if (d.action === 'player') await changePlayer(d);
    else if (d.action === 'auto') await setAuto(d.on);
    else await q('update bookings set seen_at=$2 where id=$1 and auto', [String(d.id ?? ''), clock.now()]);
    return json({ ok: true, added, week: await view(me) });
  }
  if (['hear', 'week', 'do', 'undo'].includes(d.action)) {
    if (core.bookingOn()) throw new Say(409, 'on', 'Online booking is on now. Reload this page.');
    if (d.action === 'hear') return json(await hear(d.text, d.picks));
    if (d.action === 'week') return json(await weekPlan(d.text));
    const said = d.action === 'do' ? await boards.apply(d.ops, d.id) : await boards.undo(d.id);
    return json({ ok: true, said: { id: said.id, what: said.what }, week: await view(me) });
  }
  full();
  let said;
  switch (d.action) {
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
  return json({ ok: true, said, week: await view(me) });
});
