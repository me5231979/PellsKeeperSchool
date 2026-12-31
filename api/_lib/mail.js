import { clock, dayAndDate, clockTime, byWhen, HOUR, hourOf, isoDay, addDays, eastern, weekday, shortDate } from './time.js';
import { siteUrl, token } from './http.js';
import { q } from './db.js';
import { ics, googleLink } from './calendar.js';

const PHONE = '(908) 338-7026';
const SMS = 'sms:+19083387026';
const e = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const LEVEL = { yellow: 'Yellow group', red: 'Red group', black: 'Black group', all: 'All levels' };
export const when = (s) => `${dayAndDate(new Date(s.starts_at))} at ${clockTime(new Date(s.starts_at))}`;
export const what = (s) => s.label || LEVEL[s.level];
const grade = (g) => (!g ? '' : g === 'College' ? ', college' : `, grade ${g}`);
const links = (b) => ({ mine: `${siteUrl()}/booking#${token('parent', b.id)}`, answer: `${siteUrl()}/answer#${token('coach', b.id)}` });

// One plain layout for every email. Each block is a paragraph, a list, or buttons.
function page(blocks, foot) {
  const html = blocks.map((b) => (typeof b === 'string' ? `<p style="margin:0 0 16px">${e(b)}</p>`
    : b.facts ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border-left:4px solid #D62B2B">${b.facts.filter((f) => f[1]).map(([k, v]) => `<tr><td style="padding:3px 14px;color:#5B6270;font-size:14px;vertical-align:top">${e(k)}</td><td style="padding:3px 0;font-weight:600">${e(v)}</td></tr>`).join('')}</table>`
    : b.head ? `<h2 style="margin:22px 0 6px;font-size:18px;color:#0E0F12">${e(b.head)}</h2>`
    : b.row ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E4E6EA"><tr><td style="padding:11px 8px 11px 0"><b>${e(b.row[0])}</b> &nbsp;${e(b.row[1])}<br><span style="font-size:13px;color:#5B6270">${e(b.row[2])}</span></td><td align="right" style="padding:11px 0;white-space:nowrap"><a href="${e(b.row[4])}" style="display:inline-block;padding:11px 16px;border-radius:99px;border:2px solid #D62B2B;font-weight:600;font-size:14px;text-decoration:none;${b.row[5] ? 'background:#fff;color:#B21F1F' : 'background:#D62B2B;color:#fff'}">${e(b.row[3])}</a></td></tr></table>`
    : `<p style="margin:0 0 20px">${b.buttons.map(([t, u, quiet]) => `<a href="${e(u)}" style="display:inline-block;margin:0 8px 8px 0;padding:13px 22px;border-radius:99px;font-weight:600;text-decoration:none;border:2px solid ${quiet ? '#0E0F12' : '#D62B2B'};${quiet ? 'background:#fff;color:#0E0F12' : 'background:#D62B2B;color:#fff'}">${e(t)}</a>`).join('')}</p>`)).join('');
  const text = blocks.map((b) => (typeof b === 'string' ? b : b.facts ? b.facts.filter((f) => f[1]).map(([k, v]) => `${k}: ${v}`).join('\n')
    : b.head ? `\n${b.head.toUpperCase()}` : b.row ? `${b.row[0]} ${b.row[1]} (${b.row[2]})\n${b.row[3]}: ${b.row[4]}` : b.buttons.map(([t, u]) => `${t}: ${u}`).join('\n'))).join('\n\n');
  return {
    body_text: `${text}\n\n--\n${foot.replace(/<[^>]+>/g, '')}`,
    body_html: `<!doctype html><html lang="en"><body style="margin:0;background:#F4F5F7"><div style="max-width:560px;margin:0 auto;padding:20px 14px;font:16px/1.55 -apple-system,'Segoe UI',Arial,sans-serif;color:#22252B"><div style="background:#0E0F12;color:#fff;padding:14px 20px;border-radius:14px 14px 0 0;font-weight:700;letter-spacing:.04em">PELLS KEEPER SCHOOL</div><div style="background:#fff;padding:22px 20px;border-radius:0 0 14px 14px">${html}</div><p style="margin:14px 6px;font-size:12px;color:#5B6270">${foot}</p></div></body></html>`,
  };
}
const FOOT = `Pells Keeper School, Howard County, Maryland. Questions? Text Laurie at ${PHONE}.`;
const facts = (s, b) => ({ facts: [['Keeper', b.keeper], ['When', when(s)], ['Where', s.place], ['Session', what(s)], ['Price', s.price]] });

const PARENT = {
  held: (s, b, x) => [x.moved ? `Moved, still held: ${when(s)}` : `Held: ${when(s)}`, [x.moved ? `Laurie moved this session. ${b.keeper} still has a spot at the new time.` : `${b.keeper} has a spot, and it’s off the site for everyone else.`, facts(s, b), `Laurie looks at every booking. You’ll get an email with the ${s.place ? 'details' : 'location'} and a calendar hold once Laurie says yes.`, { buttons: [['See or cancel this booking', links(b).mine, true]] }]],
  check: (s, b) => [`Keep your spot: ${when(s)}`, [`${b.keeper}’s spot is held until ${byWhen(new Date(b.offer_until))}. Open your booking and press Keep the spot. Then it goes to Laurie.`, facts(s, b), { buttons: [['Open my booking', links(b).mine]] }, 'We only ask the first time you book, to be sure this address is yours. If you didn’t book this, do nothing and the spot opens up again.']],
  already: (s, b) => [`Already booked: ${when(s)}`, [b.status === 'waiting' ? `${b.keeper} is already on the waitlist for this one, so nothing changed.` : `${b.keeper} already has a spot in this one, so nothing changed.`, facts(s, b), { buttons: [['See or cancel this booking', links(b).mine, true]] }]],
  confirmed: (s, b) => [`Confirmed: ${when(s)}, ${s.place}`, [`${b.keeper} is in. See you there!`, facts(s, b), { buttons: [['Add to Google Calendar', googleLink(s, b)], ['iPhone or other calendar', `${siteUrl()}/api/calendar?t=${token('calendar', b.id)}`, true]] }, 'Something came up? Give the spot back so another keeper can have it.', { buttons: [['See or cancel this booking', links(b).mine, true]] }]],
  moved: (s, b, x) => [`Changed: ${b.keeper}’s session is now ${when(s)}, ${s.place}`, [x.said || 'Laurie changed this session. Here’s where it stands now.', facts(s, b), 'If you added it to your calendar from our email, the hold should move by itself. If you added it with a button, delete the old one and add this.', { buttons: [['Add to Google Calendar', googleLink(s, b)], ['iPhone or other calendar', `${siteUrl()}/api/calendar?t=${token('calendar', b.id)}`, true], ['This doesn’t work for us', links(b).mine, true]] }]],
  declined: (s, b) => [`Not this one: ${when(s)}`, [`Laurie can’t take ${b.keeper} at that time.`, ...(b.reason ? [`Laurie says: ${b.reason}`] : []), 'The spot is released and nothing is owed. Other times are on the site, or text Laurie and work one out.', { buttons: [['See open times', `${siteUrl()}/#private`], ['Text Laurie', SMS, true]] }]],
  released: (s, b) => [`Not confirmed: ${when(s)}`, [`Laurie didn’t get to ${b.keeper}’s booking in time, so the spot is released.`, 'Text Laurie, or pick another time.', { buttons: [['See open times', `${siteUrl()}/#private`], ['Text Laurie', SMS, true]] }]],
  calledoff: (s, b) => [`Canceled: ${when(s)}`, [`${b.keeper}’s session is off.`, ...(b.reason ? [`Laurie says: ${b.reason}`] : []), 'If it’s on your calendar from our email, it should come off by itself.', { buttons: [['See open times', `${siteUrl()}/#private`]] }]],
  cancelled: (s, b) => [`You canceled: ${when(s)}`, [`${b.keeper}’s spot is given back. Thanks for letting us know.`, { buttons: [['See open times', `${siteUrl()}/#private`]] }]],
  waiting: (s, b) => [`On the waitlist: ${when(s)}`, [`${b.keeper} is on the waitlist. If a spot opens, we’ll email you and hold it for you while you answer.`, { buttons: [['See or leave the waitlist', links(b).mine, true]] }]],
  offered: (s, b) => [`A spot opened: ${when(s)}`, [`It’s held for ${b.keeper} until ${byWhen(new Date(b.offer_until))}. After that it goes to the next family.`, facts(s, b), { buttons: [['Take it or pass', links(b).mine]] }]],
};
const COACH = {
  request: (s, b) => [`${b.keeper}${grade(b.grade)}: ${when(s)}?`, [`${b.parent || 'A family'} booked a spot for ${b.keeper}${b.parent ? '' : ' by text'}.`, { facts: [['Keeper', `${b.keeper}${grade(b.grade)}`], ['When', when(s)], ['Where', s.place || 'You haven’t set a place yet'], ['Session', what(s)], ['Parent', [b.parent, pretty(b.phone)].filter(Boolean).join(', ')]] }, { buttons: [['Accept', `${links(b).answer}.yes`], ['Decline', `${links(b).answer}.no`, true]] }]],
  nudge: (s, b) => [`Still waiting: ${b.keeper}, ${when(s)}`, [s.place ? `${b.parent || 'The family'} is waiting to hear about ${b.keeper}.` : `${b.keeper} is booked, but that session has no location, so the family can’t be confirmed yet.`, { buttons: [['Accept', `${links(b).answer}.yes`], ['Decline', `${links(b).answer}.no`, true]] }]],
  dropped: (s, b) => [`${b.keeper} canceled: ${when(s)}`, [`${b.parent || 'The family'} gave the spot back. It’s open on the site again, or offered to the waitlist first.`, { buttons: [['See your week', `${siteUrl()}/coach`, true]] }]],
  noweek: () => ['Your week isn’t posted yet', ['Families get the open times at 6 tonight. Paste your week and it goes out by itself.', { buttons: [['Post the week', `${siteUrl()}/coach`]] }, 'If nothing is posted by 6, no email goes out.']],
  stopped: () => ['Booking texts to your phone are off', ['Your phone sent STOP, CANCEL, END or QUIT to the booking number, and phone companies treat those as “never text me again”. New requests come by email until you turn texts back on.', 'To turn them on, text START to the booking number.', { buttons: [['See your week', `${siteUrl()}/coach`, true]] }]],
  link: (_s, _b, x) => ['Your link to the booking page', ['Open this on the phone you use for Pells. That phone stays signed in.', { buttons: [['Open my week', x.url]] }, 'The link works once, for half an hour. Didn’t ask for this? You can ignore it.']],
};

// ---------- Texts ----------
// Plain letters only: one curly quote doubles what a text costs
export const plain = (t) => String(t).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—·]/g, '-').replace(/…/g, '...').replace(/\u00a0/g, ' ');
export const pretty = (p) => String(p || '').replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
export const tiny = (s) => `${weekday(new Date(s.starts_at)).slice(0, 3)} ${shortDate(new Date(s.starts_at))} ${clockTime(new Date(s.starts_at))}`;
const PARENT_TEXT = {
  check: (s, b) => `Pells: ${b.keeper}'s spot ${tiny(s)} is held until ${byWhen(new Date(b.offer_until))}. Text TAKE to keep it, or PASS.`,
  held: (s, b, x) => `Pells: ${x.moved ? `Laurie moved this one. ${b.keeper} now has a spot` : `${b.keeper} has a spot`} ${tiny(s)}. Laurie will confirm with the ${s.place ? 'details' : 'location'}. Can't make it? Text DROP.`,
  confirmed: (s, b) => `Pells: ${b.keeper} is in! ${tiny(s)} at ${s.place}. Calendar and changes: ${links(b).mine}`,
  moved: (s, b) => `Pells: change for ${b.keeper}. Now ${tiny(s)} at ${s.place}. Update your calendar: ${links(b).mine}`,
  declined: (s, b) => `Pells: Laurie can't take ${b.keeper} ${tiny(s)}.${b.reason ? ` "${b.reason}"` : ''} The spot is released. Text OPEN for other times.`,
  released: (s, b) => `Pells: ${b.keeper}'s ${tiny(s)} spot wasn't confirmed in time and is released. Text OPEN for other times.`,
  calledoff: (s, b) => `Pells: ${tiny(s)} is off for ${b.keeper}.${b.reason ? ` "${b.reason}"` : ''} Text OPEN for other times.`,
  cancelled: (s, b) => `Pells: done. ${b.keeper}'s ${tiny(s)} spot is given back.`,
  waiting: (s, b) => `Pells: ${b.keeper} is on the waitlist for ${tiny(s)}. We'll text if a spot opens.`,
  offered: (s, b) => `Pells: a spot opened for ${b.keeper}, ${tiny(s)}. It's held until ${byWhen(new Date(b.offer_until))}. Text TAKE or PASS.`,
  ranout: (s) => `Pells: we let the ${tiny(s)} hold go because we didn't get your keeper's name. Text the time again to get it back.`,
};
const g = (b) => (!b.grade ? '' : b.grade === 'College' ? ', college' : `, gr ${b.grade}`);
const COACH_TEXT = {
  request: (s, b) => `Pells ${b.n}: ${b.keeper}${g(b)}, ${tiny(s)}${s.place ? ` at ${s.place}` : ''}. ${b.parent || pretty(b.phone)}. ${s.place ? `Text YES ${b.n} or NO ${b.n}` : `No place set yet. Text YES ${b.n} and the park, or NO ${b.n}`}`,
  nudge: (s, b) => `Pells: still waiting on ${b.keeper}, ${tiny(s)}.${s.place ? '' : ' It needs a place.'} Text YES ${b.n}${s.place ? '' : ' and the park,'} or NO ${b.n}`,
  dropped: (s, b) => `Pells: ${b.keeper} dropped ${tiny(s)}. The spot is open again.`,
  noweek: () => 'Pells: this week isn\'t posted yet. Text me the times the way you email them and families get the list at 6.',
};
const CARIBBEAN = /^\+1(242|246|264|268|284|345|441|473|649|658|664|721|758|767|784|809|829|849|868|869|876)/; // +1, but not US prices
// The number families can text to book, once there is one
export const textLine = () => (process.env.TEXT_MODE !== 'off' && process.env.TWILIO_FROM ? pretty(process.env.TWILIO_FROM) : '');
export const canText = (p) => /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(p || '') && !CARIBBEAN.test(p);
const textsOn = () => process.env.TEXT_MODE !== 'off';

export async function say(sql, to, kind, body, { once = null, booking = null, at = clock.now() } = {}) {
  if (!textsOn() || !canText(to)) return;
  if ((await sql('select 1 from phones where phone=$1 and stopped_at is not null', [to])).length) return;
  await sql(`insert into outbox (channel, kind, once, booking_id, to_addr, body_text, next_try, created_at) values ('text',$1,$2,$3,$4,$5,$6,$7) on conflict (once) do nothing`,
    [kind, once, booking, to, plain(body).slice(0, 1200), at, clock.now()]);
}
// Nobody's phone buzzes at 2am for something that can wait
const daytime = (now, from, to, s) => {
  const h = hourOf(now);
  if (h >= from && h < to) return now;
  const morning = eastern(h >= to ? addDays(isoDay(now), 1) : isoDay(now), `${String(from).padStart(2, '0')}:00`);
  return s && +new Date(s.starts_at) - +morning < 3 * HOUR ? now : morning;
};

// Writes one piece of news to whoever needs it, by email, text or both. It only goes out once the booking itself is saved
export async function write(sql, kind, s, b, extra = {}) {
  const now = clock.now();
  const coach = COACH[kind];
  const once = extra.once ?? null;
  const to = coach ? process.env.COACH_EMAIL || 'laurie@example.com' : b.email;
  if (to && (coach || PARENT[kind])) {
    const [subject, blocks] = (coach || PARENT[kind])(s, b, extra);
    const method = { confirmed: 'REQUEST', moved: 'REQUEST', calledoff: 'CANCEL' }[kind] || (['declined', 'cancelled'].includes(kind) && extra.wasConfirmed ? 'CANCEL' : null);
    const p = page(blocks, FOOT);
    await sql(`insert into outbox (kind, once, booking_id, to_addr, subject, body_text, body_html, calendar, calendar_method, next_try, created_at)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) on conflict (once) do nothing`,
    [kind, once, extra.loose ? null : b?.id ?? null, to, subject, p.body_text, p.body_html, method && ics(s, b, method, now), method, now]);
  }
  const textOnce = once && `t:${once}`;
  if (coach && COACH_TEXT[kind]) await say(sql, process.env.COACH_PHONE, kind, COACH_TEXT[kind](s, b), { once: textOnce, booking: b?.id, at: daytime(now, 7, 22, s) });
  if (!coach && b.texts && PARENT_TEXT[kind]) {
    const first = !(await sql("select 1 from outbox where channel='text' and to_addr=$1 limit 1", [b.phone])).length;
    await say(sql, b.phone, kind, PARENT_TEXT[kind](s, b, extra) + (first ? ' Msg rates may apply. STOP ends texts.' : ''), { once: textOnce, booking: b.id, at: extra.quiet ? daytime(now, 8, 21, s) : now });
  }
}

export async function writeSunday(sql, open, full, date) {
  const now = clock.now();
  const families = await sql('select id, email from families where unsub_at is null order by added_at');
  const days = Map.groupBy([...open, ...full].sort((a, b) => +new Date(a.starts_at) - +new Date(b.starts_at)), (s) => dayAndDate(new Date(s.starts_at)));
  const blocks = ['Here’s what’s open this week. Tap a time and it’s held for your keeper right away. Laurie confirms with the location and a calendar hold.'];
  for (const [day, list] of days) {
    blocks.push({ head: day });
    for (const s of list) {
      const url = `${siteUrl()}/?hold=${s.id}#private`;
      blocks.push({ row: [clockTime(new Date(s.starts_at)), what(s), [s.left > 0 ? `${s.left} ${s.left === 1 ? 'spot' : 'spots'} left` : 'Full', s.place || 'location to come', s.price].filter(Boolean).join(' · '), s.left > 0 ? 'Hold a spot' : 'Waitlist', url, s.left <= 0] });
    }
  }
  blocks.push(textLine() ? `Would you rather text? Send the day and time, like “Tuesday 5pm”, to ${textLine()}. You’ll get texts back about your booking. Message and data rates may apply. Reply STOP to end them.` : `Would you rather text? Laurie’s at ${PHONE}, same as always.`);
  let n = 0;
  for (const f of families) {
    const t = token('unsub', f.id);
    const p = page(blocks, `${FOOT} ${e(process.env.MAIL_ADDRESS || '[Mailing address goes here]')}. <a href="${siteUrl()}/unsubscribe#${t}">Stop these weekly emails</a>`);
    const row = await sql(`insert into outbox (kind, once, to_addr, subject, body_text, body_html, unsub, next_try, created_at)
      values ('week',$1,$2,$3,$4,$5,$6,$7,$7) on conflict (once) do nothing returning id`,
    [`week:${date}:${f.email}`, f.email, `Open sessions this week: ${open.length} ${open.length === 1 ? 'time' : 'times'}`, `${p.body_text}\n${siteUrl()}/unsubscribe#${t}`, p.body_html, `${siteUrl()}/api/unsubscribe?t=${t}`, now]);
    n += row.length;
  }
  return n;
}

// ---------- Sending ----------
const live = (channel) => (channel === 'text' ? process.env.TEXT_MODE : process.env.MAIL_MODE) === 'live';
export const TEXT_CAP = () => +(process.env.TEXT_CAP || 150); // texts a day, so a flood can't run up a bill
const post = async (url, init) => {
  const r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(10_000), ...init });
  if (!r.ok) throw Object.assign(new Error(`http ${r.status} ${(await r.json().catch(() => ({}))).code ?? ''}`.trim()), { give_up: r.status >= 400 && r.status < 500 && ![401, 403, 408, 409, 429].includes(r.status) });
};
export const senders = {
  email: (m) => post('https://api.resend.com/emails', {
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': `pells-${m.id}` },
    body: JSON.stringify({
      from: process.env.MAIL_FROM, to: [m.to_addr], reply_to: process.env.COACH_EMAIL, subject: m.subject, text: m.body_text, html: m.body_html,
      ...(m.unsub && { headers: { 'List-Unsubscribe': `<${m.unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }),
      ...(m.calendar && { attachments: [{ filename: 'session.ics', content: Buffer.from(m.calendar).toString('base64'), content_type: `text/calendar; charset=utf-8; method=${m.calendar_method}` }] }),
    }),
  }),
  text: (m) => post(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    headers: { authorization: `Basic ${Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64')}` },
    body: new URLSearchParams({ To: m.to_addr, From: process.env.TWILIO_FROM, Body: m.body_text }),
  }),
};
const underCap = async (m) => {
  const [{ n }] = await q(`select coalesce(sum(ceil(length(body_text) / 153.0)), 0)::int n from outbox where channel='text' and status in ('sent','standin') and sent_at > $1`, [new Date(+clock.now() - 24 * HOUR)]);
  // Chat stops first, so the last texts of a busy day are kept for bookings
  if (n < TEXT_CAP() * (m.kind === 'reply' ? 0.7 : 1)) return;
  await q(`insert into outbox (kind, once, to_addr, subject, body_text, next_try, created_at) values ('cap',$1,$2,$3,$4,$5,$5) on conflict (once) do nothing`,
    [`cap:${isoDay(clock.now())}`, process.env.COACH_EMAIL || 'laurie@example.com', 'Texts are paused for today', `The booking line hit its limit of ${TEXT_CAP()} texts in a day, so texts are paused until some of them are a day old. Bookings and emails still work. See your week: ${siteUrl()}/coach`, clock.now()]);
  throw Object.assign(new Error('daily text limit'), { give_up: m.kind !== 'request' });
};
const WAITS = [1, 10, 60, 240, 720]; // minutes before each new try: about 17 hours in all

export async function flush(limit = 12, budget = 6_000) {
  const t0 = Date.now();
  let sent = 0, last = 0;
  while (sent < limit && Date.now() - t0 < budget) {
    // Taking a row and marking it is one step, so two servers never send the same message
    const [m] = await q(`update outbox set status='sending', tries=tries+1, next_try=$1::timestamptz + interval '10 minutes'
      where id = (select id from outbox where status in ('queued','sending') and next_try <= $1 order by (kind = 'week'), id for update skip locked limit 1) returning *`, [clock.now()]);
    if (!m) break;
    // A newer message about the same booking has overtaken this one, so sending it now would only confuse
    if (m.booking_id && (await q("select 1 from outbox where booking_id=$1 and channel=$2 and to_addr=$3 and id > $4 and kind <> 'reply' limit 1", [m.booking_id, m.channel, m.to_addr, m.id])).length) {
      await q("update outbox set status='skipped' where id=$1", [m.id]);
      continue;
    }
    try {
      if (m.channel === 'text') await underCap(m);
      if (m.channel === 'email' && live('email')) { await new Promise((r) => setTimeout(r, Math.max(0, last + 500 - Date.now()))); last = Date.now(); } // the email service takes a few a second
      if (live(m.channel)) await senders[m.channel](m);
      await q('update outbox set status=$2, sent_at=$3, error=null where id=$1', [m.id, live(m.channel) ? 'sent' : 'standin', clock.now()]);
    } catch (err) {
      const over = err.give_up || m.tries > WAITS.length;
      await q('update outbox set status=$2, error=$3, next_try=$4 where id=$1', [m.id, over ? 'failed' : 'queued', String(err.message).slice(0, 200), new Date(+clock.now() + (WAITS[m.tries - 1] || 0) * HOUR / 60)]);
      console.error(JSON.stringify({ mail: m.id, kind: m.kind, tries: m.tries, error: String(err.message).slice(0, 80) }));
    }
    sent++;
  }
  return sent;
}
