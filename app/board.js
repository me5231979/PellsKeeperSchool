// Laurie's page. A tap marks a time booked, a sentence does the same, and both show on the site within seconds.
// When online booking is switched on, this hands over to the full week in coach.js.
import { $, $$, esc, main, newIdem, api, press, show, phone, say } from './kit.js';

const url = new URL(window.location.href);
let key = url.searchParams.get('setup');
const mailed = window.location.hash.slice(1); // a link from an email or a text, once booking is on
const onHome = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
let asked = url.searchParams.get('r'); // an alert opened this, about one request
let next = null; // what she may want to do after a change: tell a family, or fill the spot
let shown = null; // which week is on the screen, by its Sunday
let week = null, view = 'list', heard = null, picks = [], plan = null, emailWeek = null;
const store = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage off */ } } };
const TYPED = 'pks-new-week';
let said = '';

const GONE = 'No signal, so I can’t tell if that reached the site. When you’re back online, this list will show what’s really there.';
const clock = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' });
const pillOf = (s) => (s.closed ? 'pill-off' : s.spots === 0 ? 'pill-booked' : s.spots <= 2 ? 'pill-few' : 'pill-open');

// ---------- One line at the bottom that says what happened, with Undo ----------
let hush;
function toast(text, { undo, bad, good, hold } = {}) {
  $('.toast')?.remove(); clearTimeout(hush);
  const el = Object.assign(document.createElement('div'), { className: `toast toast-wide${bad ? ' toast-bad' : good ? ' toast-good' : ''}` });
  el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'What happened');
  el.innerHTML = `<span>${esc(text)}</span>${undo ? `<button type="button" data-undo="${esc(undo)}">Undo</button>` : ''}`;
  document.body.append(el); say(text, bad);
  if (!hold) hush = setTimeout(() => el.remove(), undo || bad ? 15_000 : 5_000);
}

// ---------- Who's in ----------
const gradeOf = (g) => (g === 'College' ? 'college' : g === 'K' ? 'kindergarten' : g ? `grade ${g}` : '');
const at = (s) => `${s.day}, ${s.time}`;
const requests = () => week.slots.flatMap((s) => (s.closed ? [] : s.people.filter((p) => p.status === 'held').map((p) => ({ s, p }))));
const GROUP = { yellow: 'Yellow group', red: 'Red group', black: 'Black group', none: 'no group yet' };
const PLAYED = { new: 'just starting in goal', under1: 'under a year in goal', '1to3': '1 to 3 years in goal', over3: 'over 3 years in goal' };
const sort = (p) => (p.listed ? `<p><strong>On your list,</strong> ${esc(GROUP[p.listed])}</p>` : p.kind === 'new' ? `<p><strong>New family.</strong> Age ${esc(p.age)}, ${esc(PLAYED[p.experience])}</p>` : p.kind === 'returning' ? '<p><strong>Says they’ve trained with you.</strong> That name and number aren’t on your list.</p>' : '');
const booked = () => week.slots.flatMap((s) => (s.closed ? [] : s.people.filter((p) => p.auto && p.status === 'confirmed').map((p) => ({ s, p }))));
const autoCard = ({ s, p }) => `<section class="card next" id="r-${esc(p.id)}"><p class="req-kind">Booked automatically</p><h2>${esc(p.keeper)}</h2><p class="req-when">${esc(at(s))}</p><p>${esc([s.what, s.place].filter(Boolean).join(', '))}</p>
  <div class="stack"><button type="button" class="btn btn-dark" data-seen="${esc(p.id)}">OK</button></div><div class="row"><button type="button" class="btn btn-ghost-dark" data-shift="${esc(p.id)}">Move</button><button type="button" class="btn btn-ghost-dark" data-nope="${esc(p.id)}">Take out</button></div></section>`;
const card = ({ s, p }) => `<section class="card req" id="r-${esc(p.id)}"><p class="req-kind">New request</p><h2>${esc(p.keeper)} <small>${esc(gradeOf(p.grade))}</small></h2>
  ${sort(p)}<p class="req-when">${esc(at(s))}</p><p>${esc([s.what, s.place].filter(Boolean).join(', '))}</p><p class="muted">From ${esc(p.parent || 'a family')}${p.phone ? `, <a href="tel:${esc(p.phone)}">${esc(phone(p.phone))}</a>` : ''}</p>
  <div class="row"><button type="button" class="btn btn-red" data-ok="${esc(p.id)}">Approve</button><button type="button" class="btn btn-ghost-dark" data-nope="${esc(p.id)}">Decline</button></div>
  <p class="muted">${s.spots === 0 ? 'This time is full. Approve adds one more spot.' : `${esc(s.state)} now`}</p></section>`;
const inOf = (s) => s.people.filter((p) => p.status === 'confirmed');
const whoLine = (s) => {
  const inn = s.people.filter((p) => p.status === 'confirmed').map((p) => esc(p.keeper)), ask = s.people.filter((p) => p.status === 'held').map((p) => `${esc(p.keeper)} (asked)`), wait = s.people.filter((p) => p.status === 'waiting').map((p) => esc(p.keeper));
  return s.people.length ? `<p class="tap-who">${[...inn, ...ask].join(', ')}${wait.length ? `${inn.length + ask.length ? '<br>' : ''}Waitlist: ${wait.join(', ')}` : ''}</p>` : '';
};
// A message that's ready to go from her own phone. She picks who gets it and presses send
const sms = (to, body) => `sms:${to || ''}${to ? '?' : ''}&body=${encodeURIComponent(body)}`;
const first = (n) => String(n || '').split(' ')[0];
const textTo = (p, words) => (p.phone ? { label: `Text ${first(p.parent) || `${p.keeper}’s family`}`, href: sms(p.phone, `Hi${p.parent ? ` ${first(p.parent)}` : ''}, ${words}\n\nLaurie`) } : null);
const where = (s) => (s.place ? ` at ${s.place}` : '');
function afterThat(ops, old) {
  const was = (id) => { for (const s of old.slots) { const p = s.people.find((x) => x.id === id); if (p) return { s, p }; } return null; };
  const now = (s) => week.slots.find((x) => x.id === s.id) || s;
  const site = `${week.site}/#private`, texts = [];
  let title = '', opened = null;
  for (const o of ops) {
    const h = o.person && was(o.person), s = h ? now(h.s) : week.slots.find((x) => x.id === o.slot);
    if (o.do === 'yes') { title ||= `${h.p.keeper} is in`; texts.push(textTo(h.p, `${h.p.keeper} is in for ${at(s)}${where(s)}. See you there!`)); }
    else if (o.do === 'give') { title ||= `${h.p.keeper} got the spot`; texts.push(textTo(h.p, `a spot opened up and ${h.p.keeper} is in for ${at(s)}${where(s)}. See you there!`)); }
    else if (o.do === 'move') { const to = week.slots.find((x) => x.id === o.slot); title ||= `${h.p.keeper} is moved`; texts.push(textTo(h.p, `${h.p.keeper} is now in ${at(to)}${where(to)}. See you there!`)); }
    else if (o.do === 'no') { title ||= h.p.auto ? `${h.p.keeper} is out. The spot is open again` : 'Declined. The spot is open again'; texts.push(textTo(h.p, `I can’t fit ${h.p.keeper} in on ${at(s)}. Here’s what’s still open: ${site}`)); }
    else if (o.do === 'leave' && h.p.status !== 'waiting') { title ||= `${h.p.keeper} is out. The spot is open`; opened = s; }
    else if (['off', 'delete', 'edit'].includes(o.do)) {
      const b = old.slots.find((x) => x.id === o.slot), moved = s && b && (b.at !== s.at || b.place !== s.place);
      if (!b?.people.length || (o.do === 'edit' && !moved)) continue;
      title ||= o.do === 'edit' ? 'These families should know' : 'These families were in it';
      texts.push(...b.people.filter((p) => p.status === 'confirmed' || (o.do === 'delete' && p.status === 'held')).map((p) => textTo(p, o.do !== 'edit' ? `${at(b)} is off, sorry. Here’s what’s still open: ${site}` : `${p.keeper}’s session on ${at(b)} is now ${at(s)}${where(s)}.`)));
    }
  }
  const give = opened ? opened.people.filter((p) => p.status === 'waiting') : [];
  const list = texts.filter(Boolean);
  if (opened && opened.spots > 0) list.push({ label: 'Text a family that it’s open', href: sms('', `A spot just opened: ${at(opened)}, ${opened.what}${where(opened)}. First to ask gets it: ${site}`) });
  next = title && (list.length || give.length) ? { title, texts: list, give } : null;
}
const nextCard = () => (next ? `<section class="card next"><h2>${esc(next.title)}</h2>${next.give.length ? `<p>On the waitlist: ${next.give.map((p) => esc(p.keeper)).join(', ')}</p>` : ''}<div class="stack">
  ${next.give.map((p) => `<button type="button" class="btn btn-red" data-give="${esc(p.id)}">Give ${esc(p.keeper)} the spot</button>`).join('')}
  ${next.texts.map((t) => `<a class="btn btn-ghost-dark" href="${esc(t.href)}">${esc(t.label)}</a>`).join('')}<button type="button" class="link" data-nextdone>Done</button></div>${next.texts.length ? '<p class="muted">Opens a text that’s already written. You press send.</p>' : ''}</section>` : '');

// ---------- Alerts on this phone ----------
let worker = null;
const canAlert = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bytes = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function ready() {
  if (!('serviceWorker' in navigator)) return;
  try { worker = await navigator.serviceWorker.register('/sw.js', { scope: '/coach' }); } catch { return; }
  if (canAlert() && Notification.permission === 'granted') {
    try { const sub = await worker.pushManager.getSubscription(); if (!sub || !week.alerts.on) await subscribe(true); } catch { /* the card stays up */ }
  }
}
async function subscribe(quietly) {
  await navigator.serviceWorker.ready;
  let sub = await worker.pushManager.getSubscription();
  const key = bytes(week.alerts.key), mine = sub && new Uint8Array(sub.options.applicationServerKey || []);
  if (sub && (mine.length !== key.length || mine.some((b, i) => b !== key[i]))) { await sub.unsubscribe(); sub = null; }
  sub ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const r = await api('coach', { action: 'alerts', sub: sub.toJSON(), quiet: quietly });
  week = r.week;
  if (quietly) { if (quiet()) keepPlace(draw); } else { keepPlace(redraw); toast(r.sent ? 'Alerts are on. One should pop up now.' : 'Alerts are on, but the first one didn’t go out. Try “Send me a test” below.', { bad: !r.sent }); }
}
const bell = () => {
  if (!week.alerts) return '';
  if (canAlert() && Notification.permission === 'granted' && week.alerts.on) return '';
  if (!canAlert()) return onHome ? '<div class="card card-gold"><p><strong>No alerts on this phone yet.</strong> They need iOS 16.4 or newer. New requests still show here.</p></div>' : '';
  if (Notification.permission === 'denied') return '<div class="card card-gold"><p><strong>Alerts are off.</strong> On your iPhone, open Settings, then Notifications, then Pells week, and turn on Allow Notifications.</p></div>';
  return '<section class="card card-gold bell"><h2>Hear about new requests</h2><button type="button" class="btn btn-red" data-bell>Turn on alerts</button></section>';
};

// ---------- The list ----------
const row = (s, many) => `<li class="tap${s.closed ? ' is-off' : s.spots === 0 ? ' is-booked' : ''}">
  <button type="button" class="tap-main" data-tap="${esc(s.id)}">
    <span class="tap-time">${esc(s.time)}</span> <span class="tap-what">${esc(s.what)}${many && !s.closed ? ` <small>${esc(s.place || 'No place yet')}</small>` : ''}</span> <span class="pill ${pillOf(s)}">${esc(s.state)}</span><span class="sr-only">. ${esc(s.day)}. ${s.closed ? 'Tap to put it back.' : s.spots === 0 ? 'Tap to open it.' : 'Tap to mark it booked.'}</span></button>
  <button type="button" class="tap-more" data-more="${esc(s.id)}" aria-label="${esc(`Change ${s.day}, ${s.time}`)}"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>${whoLine(s)}</li>`;
const day = (list) => {
  const places = [...new Set(list.filter((s) => !s.closed).map((s) => s.place || 'No place yet'))], early = +new Date(list[0].at) - PARENTS;
  return `<section class="card day"><h3>${esc(list[0].day)}${list[0].date === week.today ? ' <small>Today</small>' : ''}</h3><button type="button" class="day-edit" data-day="${esc(list[0].date)}" aria-label="${esc(`Edit ${list[0].day}`)}"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg><span>Edit</span></button><p class="day-place">${esc(places.join(' · ') || 'Nothing on the site')}${early > Date.now() ? `<small>Parents see this day from ${esc(new Date(early).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }))}</small>` : ''}</p><ul class="taps">${list.map((s) => row(s, places.length > 1)).join('')}</ul>${places.length ? `<button type="button" class="btn btn-line day-copy" data-copyday="${esc(list[0].date)}" aria-label="${esc(`Duplicate this day, ${list[0].day}`)}">Duplicate this day</button>` : ''}</section>`;
};
const changeLine = (l) => `<li><strong>${esc(l.when)}</strong>${l.about ? ` <span class="muted">${esc(l.about)}</span>` : ''}<span class="from-to"><span>${esc(l.from)}</span> <span aria-hidden="true">→</span><span class="sr-only"> to </span> <b>${esc(l.to)}</b></span></li>`;
const heardCard = () => {
  if (!heard) return '';
  const { ops, missed, ask } = heard;
  if (ask) return `<div class="heard" data-heard><p class="heard-ask">${esc(ask.say)}</p><div class="stack">${ask.options.map((o) => `<button type="button" class="btn btn-ghost-dark" data-pick="${esc(o.value)}">${esc(o.label)}</button>`).join('')}</div><button type="button" class="link" data-never>Never mind</button></div>`;
  return `<div class="heard" data-heard>${ops.length ? `<p class="heard-ask">Change the site like this?</p><ul class="lines">${ops.map((o) => changeLine(o.line)).join('')}</ul>` : ''}
    ${missed.length ? `<div class="say say-bad" role="alert">${missed.map((m) => `<p>${esc(m)}</p>`).join('')}${ops.length ? '' : '<p>Nothing was changed. Try it like “3 pm is booked”, or tap the time below.</p>'}</div>` : ''}
    ${ops.length ? '<div class="row"><button type="button" class="btn btn-red" data-yes>Yes, change it</button><button type="button" class="btn btn-ghost-dark" data-never>No</button></div>' : '<button type="button" class="btn btn-ghost-dark" data-never>OK</button>'}</div>`;
};
const phones = () => (week.phones ? `<details class="card fold-card"><summary><strong>Phones</strong></summary><div class="stack">
  ${week.phones.map((p) => `<div class="who"><div><strong>${esc(p.name)}</strong><small>${p.on_now ? `Signed in, last used ${esc(clock(p.seen))}` : `Link not used yet. Good until ${esc(new Date(p.until).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }))}`}</small></div>${p.id === week.me.setup ? '<span class="muted">This phone</span>' : `<button class="btn btn-line" type="button" data-switchoff="${esc(p.id)}">Switch off</button>`}</div>`).join('')}
  <button class="btn btn-dark" type="button" data-invite>Make a setup link for Laurie</button>
  <div class="stack" data-link hidden><p>Text this to Laurie only. It signs in whoever opens it. It’s good for a week, and for one day after it’s first opened.</p><p class="link-box" data-url></p><div class="row"><button class="btn btn-red" type="button" data-share>Share it</button><button class="btn btn-ghost-dark" type="button" data-copylink>Copy</button></div></div></div></details>` : '');
// Weeks run Sunday to Saturday. Every day lands in its own week by its date
const nowWeek = () => weekOf(week.today);
const farWeek = () => plusDay(nowWeek(), 49);
const weekName = (sun) => (sun === nowWeek() ? 'This week' : sun === plusDay(nowWeek(), 7) ? 'Next week' : `Week of ${md(sun)}`);
const weekSpan = (sun) => `${md(sun)} to ${md(plusDay(sun, 6))}`;
const thisWeek = () => { if (!shown || shown < nowWeek()) shown = weekOf(week.slots.find((s) => !s.closed)?.date || week.today); return shown; };
const weekNav = (sun) => `<nav class="wk" aria-label="Weeks"><button type="button" data-wk="${plusDay(sun, -7)}"${sun <= nowWeek() ? ' disabled' : ''} aria-label="Previous week"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h2>${weekName(sun)}<small>${weekSpan(sun)}</small></h2><button type="button" data-wk="${plusDay(sun, 7)}"${sun >= farWeek() ? ' disabled' : ''} aria-label="Next week"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button></nav>`;
function draw() {
  const sun = thisWeek(), days = [...Map.groupBy(week.slots.filter((s) => weekOf(s.date) === sun), (s) => s.date).values()];
  document.body.classList.add('is-board');
  const reqs = requests();
  if (navigator.setAppBadge) (reqs.length ? navigator.setAppBadge(reqs.length) : navigator.clearAppBadge()).catch(() => {});
  show(`<h1>My week</h1> ${strip()}
    ${bell()}${nextCard()}${reqs.map(card).join('')}${booked().map(autoCard).join('')}
    <form class="card tell" data-tell><label for="tell">Say or type a change</label><textarea id="tell" required rows="2" maxlength="600" placeholder="add Emma to Monday 4 pm" enterkeyhint="go" autocomplete="off">${esc(said)}</textarea>
      ${heard ? '' : `<button class="btn ${reqs.length || next || bell() ? 'btn-dark' : 'btn-red'}" type="submit">Check it</button><p class="muted">“3 pm is booked”, “Emma cancelled Monday”, “approve”. To talk, tap the box, then the microphone on your keyboard.</p>`}${heardCard()}</form>
    ${weekNav(sun)}${days.length ? `<p class="hint">Tap a time when it’s booked. Tap the pencil to change a day.</p>${days.map(day).join('')}` : `<div class="card"><p><strong>Nothing is up for this week yet.</strong>${week.slots.some((s) => !s.closed) ? '' : ' Families see “Ask for this week’s times”.'}</p><button type="button" class="btn btn-red" data-build="${sun}">Put up this week</button></div>`}
    <div class="stack"><button type="button" class="btn btn-ghost-dark" data-day="new">Add a day</button><button type="button" class="btn btn-dark" data-go="week">Put up a new week</button><button type="button" class="btn btn-dark" data-go="email"${week.slots.some((s) => !s.closed) ? '' : ' disabled'}>Email families</button><a class="btn btn-ghost-dark" href="/#private">See it on the site</a><button type="button" class="btn btn-ghost-dark" data-go="settings">Settings</button></div>
    ${week.changes.length ? `<details class="card fold-card"><summary><strong>What changed</strong></summary><ul class="log">${week.changes.map((c) => `<li><div>${esc(c.what)}<small>${esc(clock(c.at))}${c.undone ? ', undone' : ''}</small></div>${c.undone ? '' : `<button class="btn btn-line" type="button" data-undo="${esc(c.id)}">Undo</button>`}</li>`).join('')}</ul></details>` : ''}
    `);
}

// ---------- Settings: the players she knows, and whether they need her yes ----------
let found = null, pasted = '';
function drawSettings() {
  const n = week.players.length;
  show(`<button type="button" class="link back" data-go="list">Back to my week</button><h1>Settings</h1>
    <section class="card"><h2>Approve my players for me</h2><p>When a player on your list asks for an open spot in their own group, they’re in. You still get an alert, and you can change it. Everyone else waits for you.</p>
      <button type="button" class="switch" role="switch" aria-checked="${week.auto}" data-auto><span class="switch-dot"></span><span>${week.auto ? 'On' : 'Off'}</span></button>${week.auto && !n ? '<p class="muted">Nobody is on your list yet, so everyone still waits for you.</p>' : ''}</section>
    <section class="card"><h2>My players${n ? ` (${n})` : ''}</h2>
      ${found ? `${found.players.length ? `<p><strong>Add these?</strong></p><ul class="lines">${found.players.map((p) => `<li><strong>${esc(p.keeper)}</strong> <span class="muted">${esc(phone(p.phone))}</span><span class="from-to"><b>${esc(p.level ? GROUP[p.level] : 'No group, so always waits for you')}</b></span></li>`).join('')}</ul>` : ''}
        ${found.skipped.length ? `<div class="say say-bad"><p>I need a name and a phone number in these:</p>${found.skipped.map((l) => `<p>${esc(l)}</p>`).join('')}</div>` : ''}
        <div class="row">${found.players.length ? `<button type="button" class="btn btn-red" data-addthem>Add ${found.players.length === 1 ? 'player' : `all ${found.players.length}`}</button>` : ''}<button type="button" class="btn btn-ghost-dark" data-fixthem>Fix it</button></div>`
      : `<form data-players><div class="field"><label for="players">Add players, one on each line</label><textarea id="players" required rows="4" maxlength="29000" autocomplete="off" placeholder="Emma Smith, Yellow, 410-555-0123\nLeo Park, Red, 410-555-0177">${esc(pasted)}</textarea></div><button class="btn btn-dark" type="submit">Check it</button><p class="muted">Name, group, parent’s cell.</p></form>`}
      ${n ? `<div class="roster">${week.players.map((p) => `<div class="who"><div><strong>${esc(p.keeper)}</strong><small>${esc(phone(p.phone))}</small></div><div class="who-do"><select aria-label="${esc(`${p.keeper}’s group`)}" data-group="${esc(p.id)}">${[['', 'No group'], ['yellow', 'Yellow'], ['red', 'Red'], ['black', 'Black']].map(([v, t]) => `<option value="${v}"${(p.level || '') === v ? ' selected' : ''}>${t}</option>`).join('')}</select><button class="btn btn-line" type="button" data-strike="${esc(p.id)}">Remove</button></div></div>`).join('')}</div>` : ''}</section>
    ${week.alerts?.on ? '<button type="button" class="btn btn-ghost-dark" data-ring>Send me a test alert</button>' : ''}
    ${phones()}`);
}
const setting = async (from, body, words) => { try { const r = await press(from, () => api('coach', body)); if (!r) return false; week = r.week; keepPlace(redraw); if (words) toast(words); return true; } catch (x) { await trouble(x); return false; } };
// Move a player to another session that has room
function shift(id) {
  const s = week.slots.find((x) => x.people.some((p) => p.id === id)), p = s.people.find((x) => x.id === id), open = week.slots.filter((x) => !x.closed && x.spots > 0 && x.id !== s.id);
  sheet(`<p class="muted">${esc(at(s))}</p><h2>Move ${esc(p.keeper)} to</h2>${open.length ? `<div class="stack">${open.map((x) => `<button type="button" class="btn btn-ghost-dark" data-to="${esc(x.id)}">${esc(at(x))}, ${esc(x.what)}</button>`).join('')}</div>` : '<p>Nothing else is open right now.</p>'}`, { ...s, mover: id });
}
const redraw = () => (view === 'day' ? drawDay() : view === 'settings' ? drawSettings() : view === 'week' ? drawBuild() : view === 'paste' ? drawPaste() : view === 'email' ? drawEmail() : draw());
const keepPlace = (work) => { const y = window.scrollY; work(); window.scrollTo(0, y); };

// ---------- Sending a change ----------
let sending = false;
// ---------- Is it really on the site? This reads the same list a parent's phone reads, and compares it with hers ----------
let live = 'wait', proving = 0; // live: 'wait', 'slow', or the time it was last seen to match
const nap = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const PARENTS = 60 * 24 * 3600_000; // parents see every week she has up
// An automatic yes reaches the parents' page a few minutes later, so that number may still be one behind
const lately = (s) => inOf(s).filter((p) => p.auto && Date.now() - new Date(p.at) < 9 * 60_000).length;
function matches(pub) {
  const on = new Map(pub.days.flatMap((d) => d.sessions.map((x) => [x.id, { ...x, date: d.date }]))), now = Date.now(), mine = new Set(week.slots.map((s) => s.id));
  if ([...on.keys()].some((id) => !mine.has(id))) return false;
  return week.slots.every((s) => {
    const t = +new Date(s.at), x = on.get(s.id);
    if (t < now + 60_000 || t > now + PARENTS - 60_000) return true;
    if (s.closed) return !x;
    return !!x && x.date === s.date && x.time === s.time && x.level === s.level && (x.label || '') === (s.label || '') && (s.place ? x.location === s.place : [undefined, 'Location to come'].includes(x.location)) && (x.booked ? 0 : x.spots) >= s.spots && (x.booked ? 0 : x.spots) <= s.spots + lately(s);
  });
}
const strip = () => `<p class="live${live === 'wait' ? ' is-wait' : live === 'slow' ? ' is-slow' : ''}" data-live>${live === 'wait' ? 'Checking the parents’ page…' : live === 'slow' ? 'Saved here, but I can’t see it on the parents’ page yet. Still checking.' : `<strong>Live.</strong> Parents see this same list. Checked ${esc(new Date(live).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }))}`}</p>`;
const paint = () => { const el = $('[data-live]'); if (el) el.outerHTML = strip(); };
async function prove(said) {
  const run = ++proving, t0 = Date.now();
  live = 'wait'; paint();
  if (said) toast(`Saved. ${said.what}. Checking the parents’ page…`, { hold: true });
  while (run === proving && week) {
    let ok = false;
    try { const x = await fetch('/api/week', { signal: AbortSignal.timeout(6000) }); ok = x.ok && matches(await x.json()); } catch { /* try again */ }
    if (run !== proving || !week) return;
    const took = Date.now() - t0;
    if (ok) { live = Date.now(); paint(); if (said) toast(`It’s live. ${said.what}. Parents see it now.`, { undo: said.id, good: true }); return; }
    if (took > 15_000 && live !== 'slow') { live = 'slow'; paint(); if (said) toast('Saved here, but I can’t see it on the parents’ page yet. I’m still checking.', { undo: said.id, bad: true }); }
    if (took > 180_000) return;
    await nap(took < 15_000 ? 500 : 5_000);
    if (took > 6_000 && quiet()) { try { const w = await api('coach'), moved = JSON.stringify(w.slots) !== JSON.stringify(week.slots); if (run === proving && quiet()) { week = w; if (moved) keepPlace(redraw); } } catch { /* the next look */ } } // the other phone may have changed something too
  }
}
async function send(ops, { from, id } = {}) {
  if (sending) return false;
  sending = true; from?.classList.add('is-busy');
  const old = week, about = (o) => (o.do === 'add' ? o.date : o.do === 'edit' && o.date ? o.date : (old.slots.find((s) => s.id === o.slot) || old.slots.find((s) => s.people.some((x) => x.id === o.person)))?.date), when = ops.map(about).filter(Boolean).sort()[0];
  try {
    const r = await api('coach', { action: 'do', id: id || newIdem(), ops });
    if (when) shown = weekOf(when); // stay on the week she just changed
    week = r.week; heard = null; picks = []; plan = null; if (view === 'day' || view === 'week') { view = 'list'; dropDay(); dropWeek(); } // the day she had open may be gone now
    afterThat(ops, old);
    if (next && view === 'list') { draw(); window.scrollTo(0, 0); } else keepPlace(redraw);
    prove(r.said);
    return true;
  } catch (e) { await trouble(e); return false; } finally { sending = false; from?.classList.remove('is-busy'); }
}
async function trouble(e) {
  if (e.status === 401) { signin(); return; }
  if (e.code === 'stale' || e.code === 'late') { heard = null; picks = []; await refresh();
    if (view === 'week' && wk) { wk.fail = e.code === 'late' ? `Not saved. ${e.message}` : 'Not saved. Something in this week changed while you were working. Your changes are still here. Check them, then tap Save again.'; keepPlace(drawBuild); return; }
    if (view === 'day' && edit) { edit.fail = e.code === 'late' ? `Not saved. ${e.message}` : 'Not saved. Something on this day changed while you were editing. Your changes are still here. Check them, then tap Save again.'; keepPlace(drawDay); return; } }
  if (view === 'day' && edit) { edit.fail = e.code === 'offline' ? 'Not saved. There’s no signal. Your changes are still here. Tap Save again when you’re back online.' : `Not saved. ${e.message} Your changes are still here.`; mark(); return; }
  if (view === 'week' && wk) { wk.fail = e.code === 'offline' ? 'Not saved. There’s no signal. Your week is still here. Tap Save again when you’re back online.' : `Not saved. ${e.message} Your week is still here.`; markWeek(); return; }
  toast(e.code === 'offline' ? GONE : e.message, { bad: true });
}
const of = (id) => week.slots.find((s) => s.id === id);
const set = (s, spots, counted, waitlist) => ({ do: 'set', slot: s.id, rev: s.rev, spots, counted, ...(waitlist === undefined ? {} : { waitlist }) });
const reopen = (s) => set(s, s.was || 5, !!s.was && s.counted, false);

function tap(id, from) {
  const s = of(id);
  if (s.closed) return send([{ do: 'on', slot: s.id, rev: s.rev }], { from });
  if (s.spots === 0) return s.people.length ? more(id) : send([reopen(s)], { from }); // with names in it, she picks who comes out
  if ((!s.counted && !inOf(s).length) || s.spots === 1) return send([set(s, 0, s.counted)], { from });
  return sheet(`<p class="muted">${esc(s.day)}, ${esc(s.time)}</p><h2>${s.spots} spots left</h2><div class="stack"><button class="btn btn-red" data-set="${s.spots - 1}">One spot taken, ${s.spots - 1} left</button><button class="btn btn-dark" data-set="0">It’s full</button><button class="btn btn-ghost-dark" data-names>Add a player’s name</button></div>`, s);
}
// Everything else about one session
function more(id) {
  const s = of(id);
  sheet(`<p class="muted">${esc(s.day)}</p><h2>${esc(s.time)} <small>${esc(s.what)}</small></h2>
    ${s.closed ? '<div class="stack"><button class="btn btn-red" data-on>Put it back on the site</button><button class="btn btn-ghost-dark" data-delete>Delete it</button></div>' : `
    <div class="roster">${s.people.map((p) => `<div class="who"><div><strong>${esc(p.keeper)}</strong><small>${esc([gradeOf(p.grade), p.parent, { held: 'asked', waiting: 'on the waitlist' }[p.status]].filter(Boolean).join(', '))}</small></div><div class="who-do">${p.status === 'waiting' && s.spots > 0 ? `<button class="btn btn-line" type="button" data-take="${esc(p.id)}">Give the spot</button>` : ''}${p.status === 'held' ? '' : `<button class="btn btn-line" type="button" data-leave="${esc(p.id)}">Remove</button>`}</div></div>`).join('')}
      <div class="field"><label for="e-name">Add a player</label><input id="e-name" maxlength="40" autocomplete="off" autocapitalize="words" placeholder="First name"></div><div class="field"><label for="e-tel">Parent’s cell <span class="opt">(only if you want to text them from here)</span></label><input id="e-tel" type="tel" maxlength="40" autocomplete="off" inputmode="tel"></div><p class="error" id="e-err" role="alert" data-joinerr hidden></p>
      ${s.spots > 0 ? '<button class="btn btn-dark" data-join="yes">Add</button>' : '<div class="row"><button class="btn btn-dark" data-join="anyway">Add anyway</button><button class="btn btn-ghost-dark" data-join="wait">Put on the waitlist</button></div>'}</div>
    <div class="stack"><button class="btn btn-dark" data-pencil>Change time, place or spots</button><button class="btn btn-ghost-dark" data-off>Take it off the site</button><button class="btn btn-ghost-dark" data-delete>Delete it</button></div>`}`, s);
}
const sure = (b, words) => { b.dataset.sure = '1'; b.textContent = words; b.classList.replace('btn-ghost-dark', 'btn-red'); say(words); };
const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });
function sheet(html, s) {
  $('dialog.board-sheet')?.remove();
  const d = Object.assign(document.createElement('dialog'), { className: 'sheet board-sheet' });
  d.setAttribute('aria-labelledby', 'board-sheet-h');
  d.innerHTML = `<div class="sheet-inner"><button type="button" class="sheet-close" data-shut aria-label="Close"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>${html.replace('<h2>', '<h2 id="board-sheet-h">')}<p class="sr-only" role="status" data-sheetsay></p></div>`;
  document.body.append(d);
  const shut = () => d.close();
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (e.target === d || b?.dataset.shut !== undefined) return shut();
    if (!b) return undefined;
    const go = (ops) => { shut(); return send(ops); };
    if (b.dataset.set !== undefined) return go([set(s, +b.dataset.set, true)]);
    if (b.dataset.names !== undefined) { shut(); more(s.id); $('#e-name')?.focus(); return undefined; }
    if (b.dataset.leave) return go([{ do: 'leave', person: b.dataset.leave }]);
    if (b.dataset.to) return go([{ do: 'move', person: s.mover, slot: b.dataset.to }]);
    if (b.dataset.take) return go([{ do: 'give', person: b.dataset.take }]);
    if (b.dataset.join) {
      const keeper = $('#e-name', d).value.trim(), tel = $('#e-tel', d).value.trim(), err = $('[data-joinerr]', d);
      const wrong = (id, words) => { const el = $(id, d); ['#e-name', '#e-tel'].forEach((x) => { $(x, d).removeAttribute('aria-invalid'); $(x, d).removeAttribute('aria-describedby'); }); el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', 'e-err'); err.textContent = words; err.hidden = false; el.focus(); return undefined; };
      if (!keeper) return wrong('#e-name', 'Type the player’s first name.');
      if (tel && tel.replace(/\D/g, '').length < 10) return wrong('#e-tel', 'Check the phone number, or leave it empty.');
      return go([{ do: 'join', slot: s.id, keeper, ...(tel && { phone: tel }), ...(b.dataset.join === 'yes' ? {} : { over: b.dataset.join }) }]);
    }
    if (b.dataset.on !== undefined) return go([{ do: 'on', slot: s.id, rev: s.rev }]);
    if (b.dataset.delete !== undefined) return b.dataset.sure ? go([{ do: 'delete', slot: s.id, rev: s.rev }]) : sure(b, `Delete ${s.time} for good? Tap again`);
    if (b.dataset.off !== undefined) return go([{ do: 'off', slot: s.id, rev: s.rev }]);
    if (b.dataset.pencil !== undefined) { shut(); startDay(s.date); return undefined; }
    if (b.dataset.docopy) { const to = $('#c-date', d).value; shut(); copyDay(b.dataset.docopy, to); return undefined; }
    if (b.dataset.keepday !== undefined) { shut(); await saveDay($('.day-save [type=submit]')); return undefined; }
    if (b.dataset.wto) { copyIn(b.dataset.wcopyfrom, b.dataset.wto); b.disabled = true; b.textContent = `${longDay(b.dataset.wto)}: copied`; $('[data-shutcopy]', d).textContent = 'Done'; return undefined; }
    if (b.dataset.keepweek !== undefined) { shut(); await saveWeek($('.day-save [type=submit]')); return undefined; }
    if (b.dataset.dropweek) { shut(); dropWeek(); goTo(b.dataset.dropweek); return undefined; }
    if (b.dataset.dropday !== undefined) { shut(); dropDay(); view = 'list'; draw(); window.scrollTo(0, 0); return undefined; }
    return undefined;
  });
  d.showModal();
}

// ---------- One day, from the pencil: change anything on it, then Save once ----------
let edit = null, editing = null; // what's on the screen, and which day
// What she had typed stays on this phone until it's saved or she lets it go, whatever happens to the app meanwhile
const DAY = 'pks-day';
const dirty = () => !!edit && (edit.date === 'new' ? !!edit.touched : dayOps().length > 0);
const dropDay = () => { edit = null; store.set(DAY, ''); };
function mark() {
  if (!edit) return;
  if (edit.wk) { keepWeek(); const p = $('[data-unsaved]'); if (p) { p.textContent = edit.fail || ''; p.classList.toggle('is-bad', !!edit.fail); p.hidden = !edit.fail; } return; }
  const d = dirty(), bar = $('.day-save'), note = $('[data-unsaved]');
  store.set(DAY, d ? JSON.stringify({ edit: { ...edit, fail: '' }, at: Date.now() }) : '');
  if (!bar) return;
  bar.classList.toggle('is-dirty', d);
  note.textContent = edit.fail || (d ? 'Not saved yet' : ''); note.classList.toggle('is-bad', !!edit.fail); note.hidden = !note.textContent;
}
// The day changed underneath her: take what's new, keep what she typed
function rebase() {
  if (wk) for (const d of Object.values(wk.days)) { rebaseDay(d); for (const s of onDay(d.iso)) if (!d.rows.some((r) => r.id === s.id)) d.rows.push(rowOf(s)); byTime(d); }
  if (!edit || edit.wk) return;
  rebaseDay(edit);
  if (edit.date !== 'new' && !edit.rows.length) dropDay();
}
function rebaseDay(ed) {
  ed.rows = ed.rows.filter((r) => !r.id || of(r.id)).map((r) => {
    if (!r.id) return r;
    const now = rowOf(of(r.id)).base, out = { ...r, base: now };
    for (const k of Object.keys(now)) if (r[k] === r.base[k]) out[k] = now[k];
    return out;
  });
}
function startDay(date) { edit = null; editing = date; view = 'day'; drawDay(); window.scrollTo(0, 0); }
function unsavedDay() { // she closed the app, or it was updated, before she pressed Save
  if (unsavedWeek()) return true;
  let d; try { d = JSON.parse(store.get(DAY) || 'null'); } catch { d = null; }
  if (!d?.edit?.rows || Date.now() - d.at > 24 * 3600_000 || (d.edit.on || d.edit.date) < week.today) { store.set(DAY, ''); return false; }
  edit = d.edit; editing = edit.date; rebase();
  if (!edit || !dirty()) { dropDay(); return false; }
  view = 'day'; drawDay(); $('[data-unsaved]').textContent = 'Not saved yet. Your changes are still here.';
  return true;
}
// Copy a day to another one. Times, places, groups and spots go across; players and bookings never do
const onDay = (date) => week.slots.filter((s) => s.date === date);
const plusDay = (iso, n = 1) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const longDay = (iso) => `${new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' })} ${+iso.slice(5, 7)}/${+iso.slice(8)}`;
function copySheet(from) {
  const next = [plusDay(from), week.today].sort().at(-1);
  sheet(`<h2>Duplicate ${esc(onDay(from)[0]?.day || 'this day')}</h2><div class="field"><label for="c-date">Copy it to</label><input id="c-date" type="date" min="${esc(week.today)}" value="${esc(next)}"></div><p data-copysay role="status"></p><div class="stack"><button class="btn btn-red" data-docopy="${esc(from)}">Copy it</button><button class="btn btn-ghost-dark" data-shut>Cancel</button></div>`, {});
  $('#c-date').addEventListener('input', () => copySay(from));
  copySay(from);
}
function copySay(from) {
  const to = $('#c-date')?.value, go = $('[data-docopy]'), there = to ? onDay(to).filter((s) => !s.closed).length : 0;
  if (!go) return;
  go.disabled = !to || to === from || to < week.today;
  go.textContent = there ? 'Add to that day' : 'Copy it';
  $('[data-copysay]').textContent = !to ? 'Pick a day.' : to === from ? 'That’s the same day. Pick another one.' : to < week.today ? 'That day has passed. Pick another one.'
    : there ? `${longDay(to)} already has ${there === 1 ? 'a time' : `${there} times`}. These get added, and nothing there changes.` : `${longDay(to)}. Players don’t copy. You check it, then press Save.`;
}
// What's left plus who's in is what she started with. With no count kept, it's simply Open
const freshRows = (slots) => slots.filter((s) => !s.closed).map((s) => {
  const inn = inOf(s).length, all = inn + (s.spots || s.was || 0);
  return { ...rowOf(s), id: undefined, base: undefined, off: undefined, own: s.label ? `${s.level}|${s.label}` : '', spots: s.counted && all ? String(all) : 'open' };
});
function copyDay(from, to) {
  const rows = freshRows(onDay(from));
  const there = onDay(to);
  edit = null; editing = to; view = 'day';
  if (there.length) openDay(to); else edit = { date: 'new', on: to, title: `Copy of ${onDay(from)[0].day}`, rows: [], touched: true };
  const has = (r) => edit.rows.some((x) => isOn(x) && x.time === r.time && x.group === r.group), fresh = rows.filter((r) => !has(r));
  edit.rows.push(...fresh);
  edit.rows.sort((a, b) => a.time.localeCompare(b.time));
  editing = edit.date;
  drawDay(); window.scrollTo(0, 0);
  if (!fresh.length) { toast(`${longDay(to)} already has all of these times.`); return; }
  $('[data-unsaved]').textContent = 'Not saved yet. Check it, then press Save.';
}
const leaveDay = () => sheet(`<h2>Save ${esc(edit.date === 'new' ? 'this day' : edit.title)}?</h2><p>Your changes aren’t on the site yet.</p><div class="stack"><button class="btn btn-red" data-keepday>Save</button><button class="btn btn-ghost-dark" data-dropday>Leave without saving</button></div>`, {});
const NAMES = { all: 'All levels', yellow: 'Yellow, gr. 3 to 5', red: 'Red, gr. 6 to 8', black: 'Black, gr. 9 to 12' };
const spotsOf = (s) => (s.spots === 0 ? (s.waitlist ? '0w' : '0') : s.counted || inOf(s).length ? String(s.spots) : 'open');
const nextHour = (rows) => { const last = rows.map((x) => x.time).filter(Boolean).sort().at(-1); return last ? `${String(Math.min(21, +last.slice(0, 2) + 1)).padStart(2, '0')}${last.slice(2)}` : '16:00'; };
const isOn = (r) => !r.off && !r.gone;
const newRow = (rows) => ({ time: nextHour(rows), group: rows.at(-1)?.group.split('|')[0] || 'all', spots: 'open', place: rows.at(-1)?.place || '' });
const rowOf = (s) => { const base = { time: hhmm(s.at), group: s.label ? `${s.level}|${s.label}` : s.level, spots: spotsOf(s), place: s.place || '', off: s.closed }; return { id: s.id, ...base, base }; };
function openDay(date) {
  editing = date;
  const list = date === 'new' ? [] : week.slots.filter((s) => s.date === date);
  if (date !== 'new' && !list.length) { edit = null; return false; }
  const rows = list.map(rowOf);
  edit = { date, on: '', title: list[0]?.day || 'Add a day', rows: rows.length ? rows : [newRow([])] };
  return true;
}
const choose = (list, now) => list.map(([v, t]) => `<option value="${esc(v)}"${v === now ? ' selected' : ''}>${esc(t)}</option>`).join('');
// Her usual places to pick from, or a new one to type. The same picker sets one time, or every time on the day
const OTHER = 'other-place', MIXED = 'mixed-places';
const placePick = (now, i, typing) => (typing ? `<input maxlength="80" autocomplete="off" autocapitalize="words" value="${esc(now)}" placeholder="Type the place" data-f="place" data-i="${i}">`
  : `<select data-where="${i}">${choose([...(now === MIXED ? [[MIXED, 'Different places']] : []), ['', 'No place yet'], ...[...new Set([...week.places, ...edit.rows.map((r) => r.place), 'Troy Park', 'Covenant Park', 'Sports World'])].filter(Boolean).map((p) => [p, p]), [OTHER, 'Another place…']], now)}</select>`);
const dayPlace = () => { const all = [...new Set(edit.rows.filter(isOn).map((r) => r.place))]; return all.length > 1 ? MIXED : all[0] || ''; };
const editRow = (r, i) => {
  const s = r.id && of(r.id), own = s?.label ? `${s.level}|${s.label}` : !s && r.own, kept = own ? [[own, own.split('|')[1]]] : [], inn = s ? inOf(s).map((p) => p.keeper) : [];
  if (!isOn(r)) return `<li class="ed is-gone"><span><strong>${esc(s.time)}</strong> ${r.gone ? 'will be deleted' : 'is off the site'}</span><span class="ed-do"><button type="button" class="btn btn-line" data-back="${i}">${r.gone ? 'Keep it' : 'Put it back'}</button>${r.gone ? '' : `<button type="button" class="btn btn-line" data-drop="${i}" aria-label="${esc(`Delete ${s.time}`)}">Delete</button>`}</span>${inn.length && !s.closed ? `<p class="ed-who">${esc(inn.join(', '))} ${inn.length === 1 ? 'is' : 'are'} in this one. You can text the family after you save.</p>` : ''}</li>`;
  const most = Math.max(10, +r.spots || 0);
  return `<li class="ed"><label class="ed-time"><span>Time</span><input type="time" required value="${esc(r.time)}" data-f="time" data-i="${i}"></label>
    <label><span>Spots</span><select data-f="spots" data-i="${i}">${choose([...(inn.length && r.spots !== 'open' ? [] : [['open', `${s && !s.counted && s.spots || 5} spots open`]]), ...Array.from({ length: most }, (_, n) => [String(n + 1), `${n + 1} left`]), ['0', 'Booked'], ['0w', 'Booked, waitlist']], r.spots)}</select></label>
    <label class="ed-group"><span>Group</span><select data-f="group" data-i="${i}">${choose([...kept, ...Object.entries(NAMES)], r.group)}</select></label>
    <label class="ed-place"><span>Place</span>${placePick(r.place, i, r.typing)}</label>
    <button type="button" class="ed-off" data-drop="${i}" aria-label="${esc(`Delete ${s ? s.time : 'this time'}`)}"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5"/></svg></button>
    ${inn.length ? `<p class="ed-who">In: ${esc(inn.join(', '))}</p>` : ''}</li>`;
};
function drawDay() {
  if (!edit && !openDay(editing)) { view = 'list'; draw(); return; }
  show(`${edit.wk ? '<button type="button" class="link back" data-wback>Back to the week</button>' : '<button type="button" class="link back" data-go="list">Back to my week</button>'}<h1>${esc(edit.title)}</h1>
    <form class="stack" data-dayform>${edit.date === 'new' && !edit.wk ? `<div class="card"><div class="field"><label for="d-date">Which day?</label><input id="d-date" type="date" required min="${esc(week.today)}" value="${esc(edit.on)}"></div></div>` : ''}
      ${edit.rows.filter(isOn).length > 1 ? `<div class="card ed-all"><label><span>Place for the whole day</span>${placePick(edit.typing ? edit.all || '' : dayPlace(), 'all', edit.typing)}</label></div>` : ''}
      <section class="card"><ul class="eds">${edit.rows.map(editRow).join('')}</ul><button type="button" class="btn btn-ghost-dark" data-another>+ Add a time</button></section>
      <div class="day-save"><p data-unsaved role="status" hidden></p><button type="submit" class="btn btn-red">${edit.wk ? 'Done' : 'Save'}</button></div>${edit.date === 'new' || edit.wk ? '' : '<button type="button" class="btn btn-ghost-dark" data-wipe>Delete this whole day</button>'}</form>`);
  mark();
}
function dayOps(ed = edit) {
  const off = [], ch = [], add = [], date = ed.date === 'new' ? ed.on : ed.date;
  for (const r of ed.rows) {
    const [level, label = ''] = r.group.split('|'), place = r.place.trim();
    if (!r.id && r.blank && !ed.touched) continue; // the empty line a day opens with
    if (!r.id) { add.push({ do: 'add', date, time: r.time, level, ...(label && { label }), place, spots: r.spots === 'open' ? 5 : parseInt(r.spots, 10), counted: r.spots !== 'open', waitlist: r.spots === '0w' }); continue; }
    const s = of(r.id);
    if (r.gone) { off.push({ do: 'delete', slot: s.id, rev: s.rev }); continue; }
    if (r.off) continue; // it was off already, and she left it there
    const was = r.base;
    if (was.off) ch.push({ do: 'on', slot: s.id, rev: s.rev });
    if (r.spots !== was.spots) {
      const n = parseInt(r.spots, 10);
      ch.push(n === 0 ? set(s, 0, s.counted, r.spots === '0w') : set(s, r.spots === 'open' ? Math.max(5, s.was || 0, s.spots) : n, r.spots !== 'open', s.spots === 0 ? false : undefined));
    }
    const e = { ...(r.time !== was.time ? { date: s.date, time: r.time } : {}), ...(place !== was.place ? { place } : {}), ...(r.group !== was.group ? { level, label } : {}) };
    if (Object.keys(e).length) ch.push({ do: 'edit', slot: s.id, rev: s.rev, ...e });
  }
  return [...off, ...ch, ...add];
}
function wherever(i, v) {
  if (v === MIXED) return;
  const typing = v === OTHER, to = i === 'all' ? edit : edit.rows[+i];
  to.typing = typing;
  if (i !== 'all') to.place = typing ? '' : v;
  else { edit.all = ''; if (!typing) edit.rows.forEach((r) => { if (isOn(r)) { r.place = v; r.typing = false; } }); }
  keepPlace(drawDay);
  if (typing) $(`input[data-f="place"][data-i="${i}"]`)?.focus({ preventScroll: true });
}
// While she types one place for the whole day, every time shows it. Redrawing here would close her keyboard
function everyPlace(v) {
  edit.all = v;
  edit.rows.forEach((r, i) => {
    if (!isOn(r)) return;
    r.place = v;
    const box = $(`[data-where="${i}"], input[data-f="place"][data-i="${i}"]`);
    if (box.tagName === 'SELECT') { let o = $('option[data-new]', box); if (!o) { o = document.createElement('option'); o.dataset.new = ''; box.prepend(o); } o.value = v; o.textContent = v || 'No place yet'; o.selected = true; } else box.value = v;
  });
}
const sameTwice = (ed) => { const on = ed.rows.filter(isOn); return on.find((r, i) => on.some((x, j) => j > i && x.time === r.time && x.group === r.group)); };
async function saveDay(b) {
  if (sameTwice(edit)) { edit.fail = `${edit.wk ? '' : 'Not saved. '}Two times on this day are the same. Change one of them.`; mark(); return; }
  if (edit.wk) { byTime(edit); backToWeek(); return; }
  if (edit.date === 'new' && !edit.on) { $('#d-date').focus(); edit.fail = 'Pick the day first.'; mark(); return; }
  const ops = dayOps(), date = edit.date === 'new' ? edit.on : edit.date, sent = JSON.stringify(ops);
  if (edit.sent !== sent) { edit.sent = sent; edit.idem = newIdem(); } // the same press sent twice counts once
  edit.fail = '';
  if (ops.length && !await press(b, () => send(ops, { id: edit.idem }), 'Saving…')) { mark(); return; }
  if (!ops.length) toast('Nothing was changed.');
  view = 'list'; dropDay(); draw();
  if (next) window.scrollTo(0, 0); else $(`[data-day="${date}"]`)?.closest('.day').scrollIntoView({ block: 'center' });
}

// ---------- A whole week, day by day. Each day opens in the same pencil screen, and one Save puts it all up ----------
let wk = null; // { sun, days: { date: a day like the pencil's } }
const WEEK = 'pks-week';
const clockOf = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`; };
const byTime = (ed) => ed.rows.sort((a, b) => a.time.localeCompare(b.time));
const weekDays = (sun) => Array.from({ length: 7 }, (_, i) => plusDay(sun, i));
const weekOps = () => Object.values(wk.days).flatMap((d) => dayOps(d));
const weekDirty = () => !!wk && weekOps().length > 0;
const unsaved = () => (wk ? weekDirty() : view === 'day' && dirty());
const dropWeek = () => { if (edit?.wk) edit = null; wk = null; store.set(WEEK, ''); };
const keepWeek = () => store.set(WEEK, weekDirty() ? JSON.stringify({ wk: { ...wk, fail: '' }, at: Date.now() }) : '');
const wday = (iso) => { const list = onDay(iso); return { wk: true, iso, date: list.length ? iso : 'new', on: iso, title: longDay(iso), rows: list.map(rowOf) }; };
// Opens on the first week, from next week on, that's still mostly empty (three days up at most). This week, if nothing is up at all
const nextNew = () => { if (!week.slots.some((s) => !s.closed)) return nowWeek(); let m = plusDay(nowWeek(), 7); while (m < farWeek() && weekDays(m).filter((d) => onDay(d).some((s) => !s.closed)).length > 3) m = plusDay(m, 7); return m; };
function startWeek(sun = nextNew()) {
  edit = null; wk = { sun, days: Object.fromEntries(weekDays(sun).filter((d) => d >= week.today).map((d) => [d, wday(d)])) };
  view = 'week'; drawBuild(); window.scrollTo(0, 0);
}
function unsavedWeek() {
  let d; try { d = JSON.parse(store.get(WEEK) || 'null'); } catch { d = null; }
  if (d?.wk?.mon) { d.wk.sun = weekOf(d.wk.mon); delete d.wk.mon; } // started before weeks ran from Sunday
  if (!d?.wk?.days || Date.now() - d.at > 24 * 3600_000 || d.wk.sun < nowWeek()) { store.set(WEEK, ''); return false; }
  wk = d.wk; for (const iso of Object.keys(wk.days)) if (iso < week.today) delete wk.days[iso];
  for (const iso of weekDays(wk.sun)) if (iso >= week.today) wk.days[iso] ||= wday(iso);
  rebase();
  for (const iso of Object.keys(wk.days)) if (weekOf(iso) !== wk.sun && !dayOps(wk.days[iso]).length) delete wk.days[iso];
  if (!weekDirty()) { dropWeek(); return false; }
  view = 'week'; drawBuild(); $('[data-unsaved]').textContent = 'Not saved yet. Your week is still here.';
  return true;
}
const goTo = (to) => { if (/^\d/.test(to)) startWeek(to); else { view = to; redraw(); window.scrollTo(0, 0); } };
const leaveWeek = (to) => sheet(`<h2>Save the week of ${esc(md(wk.sun))}?</h2><p>Your changes aren’t on the site yet.</p><div class="stack"><button class="btn btn-red" data-keepweek>Save</button><button class="btn btn-ghost-dark" data-dropweek="${esc(to)}">Leave without saving</button></div>`, {});
const groupOf = (r) => r.group.split('|')[1] || GROUP[r.group] || 'All levels';
const spotsWord = (v) => ({ open: '5 spots open', 0: 'Booked', '0w': 'Booked, waitlist' }[v] || (v === '1' ? '1 spot' : `${v} spots`));
// The nearest week before this one with times on it, the last seven days included
const lastWeek = () => { const all = [...week.past, ...week.slots].filter((s) => !s.closed && weekOf(s.date) < wk.sun); return all.length ? weekOf(all.map((s) => s.date).sort().at(-1)) : null; };
const emptyDays = () => Object.values(wk.days).filter((d) => !d.rows.some(isOn));
const wasOn = (iso) => [...week.past, ...week.slots].filter((s) => s.date === iso);
const fillable = (from) => { const gap = (new Date(`${wk.sun}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) / 864e5; return emptyDays().map((d) => ({ d, rows: freshRows(wasOn(plusDay(d.iso, -gap))) })).filter((x) => x.rows.length); };
function drawBuild() {
  if (!wk) { startWeek(); return; }
  const from = lastWeek(), fill = from ? fillable(from) : [];
  show(`<button type="button" class="link back" data-go="list">Back to my week</button><h1>Put up a week</h1>${weekNav(wk.sun)}
    ${fill.length ? `<button type="button" class="btn btn-dark" data-copyweek="${from}">${emptyDays().length === Object.keys(wk.days).length ? `Start with a copy of ${esc(weekSpan(from))}` : `Fill the empty days from ${esc(weekSpan(from))}`}</button>` : ''}
    <form class="stack" data-weekform>${[...new Set([...weekDays(wk.sun), ...Object.keys(wk.days)])].sort().map((iso) => {
      const d = wk.days[iso];
      if (!d) return `<section class="card day wd is-past"><h3>${esc(longDay(iso))}</h3><p class="day-place">This day has passed.</p></section>`;
      const on = d.rows.filter(isOn), gone = d.rows.filter((r) => r.gone).length;
      return `<section class="card day wd"><h3>${esc(d.title)}</h3>${on.length ? `<ul class="taps">${on.map((r) => `<li class="wt"><span class="tap-time">${esc(r.time ? clockOf(r.time) : '')}</span><span class="tap-what">${esc(groupOf(r))}<small>${esc(r.place || 'No place yet')}</small></span><span class="wt-spots">${esc(spotsWord(r.spots))}</span></li>`).join('')}</ul>` : '<p class="day-place">No times. Parents won’t see this day.</p>'}
        ${gone ? `<p class="day-place">${gone === 1 ? '1 time' : `${gone} times`} will be deleted when you save.</p>` : ''}
        <div class="wd-do"><button type="button" class="btn btn-line" data-wday="${iso}" aria-label="${esc(`${on.length ? 'Edit' : 'Add times to'} ${d.title}`)}">${on.length ? 'Edit' : '+ Add times'}</button>${on.length ? `<button type="button" class="btn btn-line" data-wcopy="${iso}" aria-label="${esc(`Duplicate ${d.title}`)}">Duplicate</button>` : ''}</div></section>`;
    }).join('')}
      <button type="button" class="link" data-go="paste">Or paste your list</button>
      <div class="day-save"><p data-unsaved role="status" hidden></p><button type="submit" class="btn btn-red">Save this week</button></div></form>`);
  markWeek();
}
function markWeek() {
  const p = $('[data-unsaved]'), d = weekDirty();
  keepWeek();
  if (!p) return;
  p.textContent = wk.fail || (d ? 'Not saved yet' : ''); p.classList.toggle('is-bad', !!wk.fail); p.hidden = !p.textContent;
}
function openWday(iso) {
  edit = wk.days[iso]; edit.touched = false; edit.fail = ''; wk.fail = ''; editing = edit.date; view = 'day';
  if (!edit.rows.some(isOn)) { const near = Object.values(wk.days).flatMap((d) => d.rows).filter(isOn).at(-1)?.place || ''; edit.rows.push({ ...newRow([]), place: near, blank: true }); }
  drawDay(); window.scrollTo(0, 0);
}
function backToWeek() { const iso = edit.iso; edit.rows.forEach((r) => { delete r.blank; }); edit = null; view = 'week'; drawBuild(); $(`[data-wday="${iso}"]`)?.closest('.day').scrollIntoView({ block: 'center' }); }
const copyInSheet = (iso) => sheet(`<h2>Copy ${esc(longDay(iso))} to</h2><p>Players don’t copy. Tap as many days as you like.</p><div class="stack">${Object.keys(wk.days).filter((d) => d !== iso).map((d) => `<button type="button" class="btn btn-ghost-dark" data-wcopyfrom="${iso}" data-wto="${d}">${esc(longDay(d))}${wk.days[d].rows.some(isOn) ? ', add to its times' : ''}</button>`).join('')}<button type="button" class="btn btn-red" data-shut data-shutcopy>Cancel</button></div>`, {});
const addRows = (d, rows) => { d.rows.push(...rows.filter((r) => !d.rows.some((x) => isOn(x) && x.time === r.time && x.group === r.group))); byTime(d); };
function copyIn(from, to) {
  const rows = wk.days[from].rows.filter(isOn).map((r) => {
    const s = r.id && of(r.id), same = s && r.spots === r.base.spots ? freshRows([{ ...s, closed: false }])[0].spots : /^0/.test(r.spots) ? 'open' : r.spots;
    return { time: r.time, group: r.group, place: r.place, own: r.group.includes('|') ? r.group : '', spots: same };
  });
  addRows(wk.days[to], rows); wk.fail = ''; keepPlace(drawBuild);
}
function copyWeek(from) { for (const { d, rows } of fillable(from)) addRows(d, rows); wk.fail = ''; keepPlace(drawBuild); }
async function saveWeek(b) {
  const bad = Object.values(wk.days).find(sameTwice), ops = weekOps(), sent = JSON.stringify(ops);
  if (bad) { wk.fail = `Not saved. ${bad.title} has two times that are the same. Change one of them.`; markWeek(); return; }
  if (!ops.length) { toast('Nothing was changed.'); return; }
  if (wk.sent !== sent) { wk.sent = sent; wk.idem = newIdem(); }
  wk.fail = '';
  if (await press(b, () => send(ops, { id: wk.idem }), 'Saving…')) window.scrollTo(0, 0); else if (wk) markWeek();
}

// ---------- Or paste the list she writes to families ----------
function drawPaste() {
  const p = plan;
  const list = p && [...p.ops.map((o, i) => ({ o, i, kind: 'op' })), ...p.extra.map((o, i) => ({ o, i, kind: 'extra' }))];
  show(`<button type="button" class="link back" data-go="list">Back to my week</button><h1>Paste your list</h1>
    ${!p ? `<form class="card" data-read><div class="field"><label for="week">Paste or say it the way you write it to families</label><textarea id="week" required maxlength="19000" placeholder="Tuesday Troy Park\n4pm HS room for 3\n5pm open\n6pm booked waitlist\nWednesday Covenant Park\n4pm elementary room for 2">${esc(store.get(TYPED))}</textarea></div><button class="btn btn-red" type="submit">Check it</button><p class="muted">Start a new line for each day and each time. You see the list before anything goes up.</p></form>`
    : `${p.ops.length ? `<div class="card"><h2>Check this first</h2><ul class="lines">${p.ops.map((o) => changeLine(o.line)).join('')}</ul>${p.same ? `<p class="muted">${p.same} more ${p.same === 1 ? 'is' : 'are'} already on the site like this.</p>` : ''}</div>` : `<div class="card"><p>${p.same ? 'All of that is already on the site.' : 'I couldn’t find any times in that. Put the day on its own line, then one time on each line under it.'}</p></div>`}
      ${p.extra.length ? `<div class="card card-gold"><h3>On the site, but not in your list</h3><p>Tick any that should come off.</p>${p.extra.map((o, i) => `<label class="tick"><input type="checkbox" data-extra="${i}"><span>${esc(o.line.when)}${o.line.about ? `, ${esc(o.line.about)}` : ''}: ${esc(o.line.from)}</span></label>`).join('')}</div>` : ''}
      ${p.skipped.length ? `<div class="card card-alert"><h3>I left these lines out</h3><ul class="lines plain">${p.skipped.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>` : ''}
      <div class="stack">${list.length ? '<button type="button" class="btn btn-red" data-post>Post it to the site</button>' : ''}<button type="button" class="btn btn-ghost-dark" data-fix>Fix my list</button></div>`}`);
  window.scrollTo(0, 0);
}

// ---------- The email to families, sent from Laurie's own mail ----------
const weekOf = (iso) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d.toISOString().slice(0, 10); };
const md = (iso) => `${+iso.slice(5, 7)}/${+iso.slice(8)}`;
const GRADES = { 'Yellow group': 'Yellow (gr. 3 to 5)', 'Red group': 'Red (gr. 6 to 8)', 'Black group': 'Black (gr. 9 to 12)' };
function letter(first) {
  const list = week.slots.filter((s) => !s.closed && weekOf(s.date) === first);
  const days = [...Map.groupBy(list, (s) => s.date).values()];
  const subject = `Pells sessions, ${md(list[0].date)}${list.at(-1).date === list[0].date ? '' : ` to ${md(list.at(-1).date)}`}`;
  const lines = days.flatMap((d) => {
    const places = [...new Set(d.map((s) => s.place || 'place to come'))];
    return ['', `${d[0].day}${places.length === 1 ? `, ${places[0]}` : ''}`, ...d.map((s) => `${s.time} ${GRADES[s.what] || s.what}: ${s.state}${places.length > 1 ? `, ${s.place || 'place to come'}` : ''}${s.price ? `, ${s.price}` : ''}`)];
  });
  return { subject, body: ['Hi keepers and families,', '', `Here are ${first === nowWeek() ? 'this week’s times' : `the times for ${weekSpan(first)}`}. ${TAP}`, ...lines, '', 'Or see the whole schedule:', `${week.site}/#private`].join('\n') }; // no name at the end: her mail adds her signature
}
// Each day's heading opens that day on the parents' page. The link holds a date and nothing else
const TAP = 'Tap a day to see what’s open now and ask for a spot.';
const dayLink = (iso) => `${week.site}/#${new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' }).toLowerCase()}-${+iso.slice(8)}`;
const headOf = (line) => week.slots.find((s) => !s.closed && (line === s.day || line.startsWith(`${s.day},`)));
const richMail = (text) => `<div style="font-family:Helvetica,Arial,sans-serif;font-size:14px">${text.split(/\r?\n/).map((line) => {
  const s = headOf(line);
  if (s) return `<div><a href="${esc(dayLink(s.date))}"><b>${esc(s.day)}</b></a>${esc(line.slice(s.day.length))}</div>`;
  return line.trim() ? `<div>${esc(line).replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`)}</div>` : '<div><br></div>';
}).join('')}</div>`;
const plainMail = (text) => text.split(/\r?\n/).flatMap((line) => { const s = headOf(line); return s ? [line, dayLink(s.date)] : [line]; }).join('\n');
// What's in the box now, as plain lines, so anything she types goes along
const mailText = () => $('#m-body').innerText.replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
async function copyMail(text) {
  const html = richMail(text), plain = plainMail(text);
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]); return true; } catch { /* an older browser: copy it off the page instead */ }
  const box = Object.assign(document.createElement('div'), { innerHTML: html }); box.style.cssText = 'position:fixed;left:-9999px;background:#fff;color:#000'; document.body.append(box);
  const range = document.createRange(), sel = window.getSelection(); range.selectNodeContents(box); sel.removeAllRanges(); sel.addRange(range);
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* it says so */ }
  sel.removeAllRanges(); box.remove();
  return ok || copy(plain);
}
function drawEmail() {
  const weeks = [...new Set(week.slots.filter((s) => !s.closed).map((s) => weekOf(s.date)))];
  if (!weeks.includes(emailWeek)) emailWeek = weeks.includes(shown) ? shown : weeks[0];
  if (!emailWeek) { view = 'list'; draw(); return; }
  const l = letter(emailWeek);
  show(`<button type="button" class="link back" data-go="list">Back to my week</button><h1>Email families</h1>
    ${weeks.length > 1 ? `<div class="places">${weeks.map((w) => `<button type="button" class="chip${w === emailWeek ? ' is-active' : ''}" data-week="${w}" aria-pressed="${w === emailWeek}">Week of ${md(w)}</button>`).join('')}</div>` : ''}
    <div class="card"><div class="field"><label for="m-sub">Subject</label><input id="m-sub" maxlength="150" value="${esc(l.subject)}"></div><div class="field"><span class="label" id="m-label">Message</span><div id="m-body" class="letter" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="m-label">${richMail(l.body)}</div></div>
      <p class="muted">Each day is a link that opens that day on the site.</p><p class="say" data-mailsay role="status" hidden></p><button type="button" class="btn btn-red" data-copymail>1. Copy the email</button><button type="button" class="btn btn-ghost-dark" data-mail="new">2. Open a new email and paste</button></div>
    <div class="card"><p>Don’t want to paste? This one opens already written. The links show as web addresses.</p><button type="button" class="btn btn-line" data-mail="full">Open it already written</button></div>
    <div class="card card-gold"><p><strong>Put families in Bcc,</strong> so nobody sees anyone else’s address. This page never sees the addresses and sends nothing itself. You press Send.</p></div>`);
  window.scrollTo(0, 0);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text }); ta.style.cssText = 'position:fixed;opacity:0'; document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

// ---------- Presses ----------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || !week || week.booking) return;
  const d = b.dataset;
  if (d.bell !== undefined) { // asked for right inside the tap, or an iPhone says no
    try { if (await Notification.requestPermission() === 'granted') await press(b, () => subscribe()); else keepPlace(draw); } catch (x) { toast(x.status ? x.message : 'Alerts didn’t turn on. Try again.', { bad: true }); }
  } else if (d.ring !== undefined) { try { await press(b, () => subscribe()); } catch (x) { await trouble(x); } }
  else if (d.ok) await press(b, () => send([{ do: 'yes', person: d.ok }]));
  else if (d.nope) await press(b, () => send([{ do: 'no', person: d.nope }]));
  else if (d.give) await press(b, () => send([{ do: 'give', person: d.give }]));
  else if (d.seen) await setting(b, { action: 'seen', id: d.seen });
  else if (d.shift) shift(d.shift);
  else if (d.auto !== undefined) { b.disabled = true; try { const r = await api('coach', { action: 'auto', on: !week.auto }); week = r.week; keepPlace(redraw); $('[data-auto]').focus(); toast(week.auto ? 'On. Your players are booked right away.' : 'Off. Every request waits for you.'); } catch (x) { b.disabled = false; await trouble(x); } }
  else if (d.fixthem !== undefined) { found = null; keepPlace(redraw); $('#players').focus(); }
  else if (d.addthem !== undefined) { const f = found, t = pasted; found = null; pasted = ''; if (!await setting(b, { action: 'players', text: t }, 'Added to your list.')) { found = f; pasted = t; keepPlace(redraw); } }
  else if (d.strike) { if (b.dataset.sure) await setting(b, { action: 'player', id: d.strike, remove: true }, 'Removed.'); else { b.dataset.sure = '1'; b.textContent = 'Sure?'; say('Sure? Press Remove again.'); } }
  else if (d.nextdone !== undefined) { next = null; keepPlace(draw); }
  else if (d.day) startDay(d.day);
  else if (d.copyday) copySheet(d.copyday);
  else if (d.drop) { edit.touched = true; const r = edit.rows[+d.drop]; if (r.id) r.gone = true; else edit.rows.splice(+d.drop, 1); keepPlace(drawDay); ($(`[data-back="${d.drop}"]`) || $(`[data-drop="${d.drop}"]`) || $('[data-another]')).focus({ preventScroll: true }); }
  else if (d.back) { const r = edit.rows[+d.back]; if (r.gone) r.gone = false; else r.off = false; keepPlace(drawDay); $(`[data-drop="${d.back}"]`)?.focus({ preventScroll: true }); }
  else if (d.wipe !== undefined) {
    const all = week.slots.filter((s) => s.date === edit.date), inn = all.flatMap((s) => (s.closed ? [] : s.people)).length;
    if (!d.sure) sure(b, `Delete all of ${edit.title}${inn ? `, with ${inn} ${inn === 1 ? 'player' : 'players'} in it` : ''}? Tap again`);
    else if (await press(b, () => send(all.map((s) => ({ do: 'delete', slot: s.id, rev: s.rev }))), 'Deleting…')) { view = 'list'; dropDay(); draw(); window.scrollTo(0, 0); }
  }
  else if (d.another !== undefined) { edit.touched = true; edit.rows.push(newRow(edit.rows)); keepPlace(drawDay); $$('.ed [data-f=time]').at(-1).focus({ preventScroll: true }); }
  else if (d.tap) await tap(d.tap, b);
  else if (d.more) more(d.more);
  else if (d.undo) { b.disabled = true; try { const r = await api('coach', { action: 'undo', id: d.undo }); week = r.week; next = null; keepPlace(redraw); await prove({ what: 'Undone', id: '' }); } catch (x) { b.disabled = false; await trouble(x); } }
  else if (d.go && view === 'day' && dirty()) leaveDay();
  else if ((d.go || d.wk) && view === 'week' && weekDirty()) leaveWeek(d.go || d.wk);
  else if (d.wk) { if (view === 'week') startWeek(d.wk); else { shown = d.wk; keepPlace(draw); $(`.wk [data-wk="${plusDay(d.wk, b.nextElementSibling ? -7 : 7)}"]:not([disabled])`)?.focus({ preventScroll: true }); } }
  else if (d.build) startWeek(d.build);
  else if (d.wday) openWday(d.wday);
  else if (d.wback !== undefined) { if (!edit.touched) edit.rows = edit.rows.filter((r) => !r.blank); byTime(edit); backToWeek(); }
  else if (d.wcopy) copyInSheet(d.wcopy);
  else if (d.copyweek) copyWeek(d.copyweek);
  else if (d.go) { dropDay(); dropWeek(); view = d.go; found = null; plan = null; heard = null; picks = []; redraw(); window.scrollTo(0, 0); }
  else if (d.pick !== undefined) { picks.push(d.pick); await ask(b); }
  else if (d.never !== undefined) { heard = null; picks = []; keepPlace(draw); }
  else if (d.yes !== undefined) { const was = said; said = ''; if (!await press(b, () => send(heard.ops.map(({ line, ...o }) => o)), 'Changing it…')) { said = was; const t = $('#tell'); if (t && !t.value) t.value = was; } }
  else if (d.fix !== undefined) { plan = null; drawPaste(); }
  else if (d.post !== undefined) {
    const off = $$('[data-extra]:checked', main).map((c) => plan.extra[+c.dataset.extra]);
    const ops = [...plan.ops.flatMap(({ also = [], line, ...o }) => [o, ...also]), ...off.map(({ line, ...o }) => o)];
    if (!ops.length) { toast('Tick what should come off, or go back.'); return; }
    const keep = plan;
    if (await press(b, () => send(ops), 'Posting…')) { store.set(TYPED, ''); view = 'list'; draw(); window.scrollTo(0, 0); } else if (week && view === 'paste') { plan = keep; }
  } else if (d.week) { emailWeek = d.week; drawEmail(); }
  else if (d.mail !== undefined) window.location.href = `mailto:?subject=${encodeURIComponent($('#m-sub').value)}${d.mail === 'full' ? `&body=${encodeURIComponent(plainMail(mailText()).replace(/\n/g, '\r\n'))}` : ''}`;
  else if (d.copymail !== undefined) { const ok = await copyMail(mailText()), note = $('[data-mailsay]'); note.hidden = false; note.textContent = ok ? 'Copied. Now open a new email, click in the message, and paste.' : 'That didn’t copy. Use “Open it already written” below.'; b.textContent = ok ? '1. Copied' : '1. Copy the email'; const go = $('[data-mail=new]'); if (ok) { b.classList.replace('btn-red', 'btn-ghost-dark'); go.classList.replace('btn-ghost-dark', 'btn-red'); } }
  else if (d.invite !== undefined) { try { const r = await press(b, () => api('coach', { action: 'invite' })); week = r.week; keepPlace(redraw); const f = $$('.fold-card').at(-1); f.open = true; $('[data-link]').hidden = false; $('[data-url]').textContent = r.link; } catch (x) { await trouble(x); } }
  else if (d.share !== undefined) { const link = $('[data-url]').textContent; if (navigator.share) navigator.share({ url: link }).catch(() => {}); else toast(await copy(link) ? 'Copied.' : 'Press and hold the link to copy it.'); }
  else if (d.copylink !== undefined) toast(await copy($('[data-url]').textContent) ? 'Copied.' : 'Press and hold the link to copy it.');
  else if (d.switchoff) { if (b.dataset.sure) { try { const r = await api('coach', { action: 'switchoff', id: d.switchoff }); week = r.week; keepPlace(redraw); toast('Switched off. That phone can’t change the site now.'); } catch (x) { await trouble(x); } } else { b.dataset.sure = '1'; b.textContent = 'Sure? Tap again'; say('Sure? Tap again'); } }
});
async function ask(btn) {
  $('.toast')?.remove(); // the last change's Undo has nothing to do with this one
  try {
    heard = await press(btn, () => api('coach', { action: 'hear', text: said, picks }));
    if (heard.now) { const { ops } = heard; said = ''; heard = null; picks = []; await send(ops.map(({ line, ...o }) => o)); return; } // “approve” is the answer
    keepPlace(draw); const h = $('[data-heard]'); if (h) { h.tabIndex = -1; h.style.outline = 'none'; h.focus({ preventScroll: true }); h.scrollIntoView({ block: 'nearest' }); } } catch (x) { await trouble(x); }
}
main.addEventListener('change', (e) => { if (e.target.dataset?.where !== undefined) { edit.touched = true; wherever(e.target.dataset.where, e.target.value); mark(); return; } const id = e.target.dataset?.group; if (id) setting({ textContent: '' }, { action: 'player', id, level: e.target.value }, 'Group changed.'); });
main.addEventListener('submit', async (e) => {
  if (!week || week.booking) return;
  const f = e.target, b = $('[type=submit]', f);
  if (f.dataset.dayform !== undefined) { e.preventDefault(); await saveDay(b); return; }
  if (f.dataset.weekform !== undefined) { e.preventDefault(); await saveWeek(b); return; }
  if (f.dataset.players !== undefined) {
    e.preventDefault(); pasted = $('#players').value;
    if (!pasted.trim()) { $('#players').focus(); return; }
    try { found = await press(b, () => api('coach', { action: 'players', check: true, text: pasted })); if (!found.players.length && !found.skipped.length) found = null; keepPlace(redraw); } catch (x) { await trouble(x); }
    return;
  }
  if (f.dataset.tell !== undefined) { e.preventDefault(); said = $('#tell').value.trim(); picks = []; heard = null; if (!said) { $('#tell').focus(); return; } $('#tell').blur(); await ask(b); } else if (f.dataset.read !== undefined) {
    e.preventDefault();
    const text = $('#week').value; store.set(TYPED, text);
    if (!text.trim()) { $('#week').focus(); return; }
    try { plan = await press(b, () => api('coach', { action: 'week', text })); drawPaste(); } catch (x) { await trouble(x); }
  }
});
main.addEventListener('keydown', (e) => { if (e.target.id === 'tell' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); } });
main.addEventListener('input', (e) => { const f = e.target.dataset?.f; if (f && edit) { edit.touched = true; if (e.target.dataset.i === 'all') everyPlace(e.target.value); else edit.rows[+e.target.dataset.i][f] = e.target.value; } if (e.target.id === 'd-date') { edit.on = e.target.value; edit.touched = true; } if (edit && view === 'day') { edit.fail = ''; mark(); } if (e.target.id === 'tell') said = e.target.value; if (e.target.id === 'week') store.set(TYPED, e.target.value); });

// ---------- Staying right ----------
async function refresh() {
  try { const w = await api('coach'), look = (x) => JSON.stringify([x?.slots, x?.changes, x?.alerts, x?.auto]), same = look(w) === look(week); week = w; rebase(); if (w.booking) window.location.reload(); else if (!same) { keepPlace(redraw); if (view === 'list') prove(); } return true; } catch (e) { if (e.status === 401) signin(); return false; }
}
const showAsked = () => { const el = asked && document.getElementById(`r-${asked}`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('is-new'); } else if (asked) toast('That one has been answered or changed already.'); asked = null; };
navigator.serviceWorker?.addEventListener('message', async (e) => { if (e.data?.open !== undefined) { if (unsaved()) { toast('A request is waiting. Save first, then you’ll see it at the top.'); return; } asked = e.data.open; if (view !== 'list') { dropDay(); dropWeek(); view = 'list'; } if (week) { await refresh(); showAsked(); } } else if (quiet()) refresh(); });
setInterval(() => { if (!document.hidden && quiet()) refresh(); }, 30_000);
const quiet = () => week && !week.booking && !sending && view === 'list' && !heard && !$('dialog[open], details[open]') && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
document.addEventListener('visibilitychange', () => { if (!document.hidden && quiet()) refresh(); });
// A newer version of this page is picked up by itself, but only while she's just looking at the list
let version = null;
const newer = async () => { try { const t = (await fetch('/app/board.js', { method: 'HEAD', cache: 'no-store' })).headers.get('etag'); if (version && t && t !== version && quiet() && !$('.toast') && !next) window.location.reload(); else version ||= t; } catch { /* later */ } };
newer(); setInterval(() => { if (!document.hidden) newer(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) newer(); });
window.addEventListener('beforeunload', (e) => { if (week && unsaved()) e.preventDefault(); });
const line = () => { document.body.classList.toggle('is-offline', !navigator.onLine); };
window.addEventListener('offline', line);
window.addEventListener('online', async () => { line(); if (quiet()) await refresh(); });

// ---------- Getting in ----------
function signin(why) {
  week = null;
  show(`<h1>This page is private</h1><div class="card"><p>${esc(why || 'This phone isn’t signed in.')}</p><p>Ask whoever sent you the link for a new one, and open it on this phone.</p></div>`);
}
const addHome = () => {
  show(`<h1>You’re in</h1><div class="card"><h2>Put it on your home screen</h2><ol class="steps"><li>Tap the button beside the web address, then <strong>Share</strong>. On an older iPhone, Share is the square with an arrow.</li><li>Scroll down and tap <strong>Add to Home Screen</strong>.</li><li>Leave <strong>Open as Web App</strong> on, and tap <strong>Add</strong>.</li><li>Open <strong>Pells week</strong> from your home screen now, to finish.</li></ol></div><button type="button" class="btn btn-ghost-dark" data-later>Show my week here instead</button>`);
  $('[data-later]').addEventListener('click', () => { window.history.replaceState(null, '', '/coach'); open(); });
};
async function enter() {
  await api('coach', { action: 'signin', key });
  if (onHome || !/iPhone|iPad|Macintosh.*Mobile/.test(navigator.userAgent)) { window.history.replaceState(null, '', '/coach'); key = null; return open(); }
  return addHome(); // the address keeps the link on purpose: it's what the icon opens with, once
}
async function open() {
  try { week = await api('coach'); } catch (e) {
    if (e.status === 401) {
      if (key && onHome) { const k = key; try { await enter(); } catch (x) { key = null; if (x.status === 401) signin(x.message); else retry(x, () => { key = k; open(); }); } return; }
      if (key) { welcome(); return; }
      const booking = await fetch('/api/week').then((r) => r.json()).then((w) => w.booking).catch(() => false);
      if (booking) (await import('./coach.js')).start({}); else signin();
      return;
    }
    retry(e, open); return;
  }
  if (week.booking) { (await import('./coach.js')).start({ week }); return; }
  if (key && onHome) window.history.replaceState(null, '', '/coach');
  if (key && !onHome && /iPhone|iPad/.test(navigator.userAgent)) { addHome(); return; }
  if (asked || !unsavedDay()) draw();
  line(); prove();
  if (asked) { window.history.replaceState(null, '', '/coach'); showAsked(); }
  ready();
}
const retry = (e, again) => { show(`<h1>That didn’t load</h1><div class="card"><p>${esc(e.code === 'offline' ? 'There’s no signal right now. The site is still showing your last schedule to families.' : e.message)}</p><button class="btn btn-red" data-again>Try again</button></div>`); $('[data-again]').addEventListener('click', again); };
// A person presses, so nothing that only previews the link can use it
const welcome = () => {
  show('<h1>Set up this phone</h1><div class="card"><p>This is the private page that runs the Pells schedule. Set up this phone once and it stays signed in.</p><p class="say say-bad" role="alert" data-err hidden></p><button class="btn btn-red" data-enter>Set it up</button></div>');
  $('[data-enter]').addEventListener('click', async (e) => { try { await press(e.target, enter); } catch (x) { if (x.status === 401) signin(x.message); else { const p = $('[data-err]'); if (p) { p.textContent = x.message; p.hidden = false; } } } });
};
if (mailed && !key) { window.history.replaceState(null, '', '/coach'); (await import('./coach.js')).start({ key: mailed }); } else await open();
