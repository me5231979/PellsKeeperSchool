// Laurie's week: answer bookings, see who's in, fix a session, post the week, and check on the Sunday email.
import { $, $$, esc, main, LEVEL, phone, newIdem, api, press, show, broken } from './kit.js';

let week = null;
let draft = null;   // the week being read and checked before it's posted
let typed = '';     // what Laurie pasted, kept if the page redraws
const open = new Set(); // sessions Laurie has unfolded
const KEEP = 'pks-week-draft';
const store = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* storage off */ } };
try {
  typed = localStorage.getItem(KEEP) || '';
  const d = JSON.parse(localStorage.getItem(`${KEEP}-read`) || 'null'); // a week that was read but not posted yet
  if (d && Date.now() - d.at < 24 * 3600_000) draft = d.draft;
} catch { /* storage off */ }
const keepDraft = () => store(`${KEEP}-read`, draft && JSON.stringify({ at: Date.now(), draft }));
const keepTyped = (t) => { typed = t; store(KEEP, t); };

const grade = (g) => (!g ? '' : g === 'College' ? 'college' : g === 'K' ? 'kindergarten' : `grade ${g}`);
const at = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' }).replace(':00', '');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const contact = (p) => [p.phone && `<a href="sms:${esc(p.phone)}">${esc(phone(p.phone))}</a>`, p.email && `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>`].filter(Boolean).join(' · ');
const toast = (text) => {
  $('.toast')?.remove();
  const el = Object.assign(document.createElement('p'), { className: 'toast', textContent: text });
  el.setAttribute('role', 'status');
  document.body.append(el);
  setTimeout(() => el.remove(), 4500);
};

// ---------- The page ----------
const needs = () => week.slots.flatMap((s) => (s.closed ? [] : s.people.filter((p) => p.status === 'held').map((p) => ({ s, p }))));
const placeField = (id, label = 'Where is it?') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="place" maxlength="80" autocomplete="off" placeholder="e.g. Troy Park"></div>
  ${week.places.length ? `<div class="places">${week.places.map((p) => `<button type="button" class="chip" data-fill="${id}">${esc(p)}</button>`).join('')}</div>` : ''}`;
const askCard = ({ s, p }) => `<form class="card card-alert" data-answer="${esc(p.id)}">
  <div><p class="ask-who">${esc(p.keeper)}${p.grade ? `, ${esc(grade(p.grade))}` : ''}</p><p>${esc(s.day)} at ${esc(s.time)}${s.place ? `, ${esc(s.place)}` : ''}</p><p class="muted">${[p.parent && esc(p.parent), contact(p)].filter(Boolean).join(' · ')}</p></div>
  ${s.place ? '' : placeField(`at-${p.id}`)}
  <div class="stack" data-no hidden><div class="field"><label for="why-${esc(p.id)}">Reason <span class="opt">(optional, the family sees it)</span></label><input id="why-${esc(p.id)}" name="reason" maxlength="200"></div>
    <label class="tick"><input type="checkbox" name="shut"><span>Keep this spot closed. Don’t open it to another family.</span></label></div>
  <p class="say say-bad" role="alert" data-err hidden></p>
  <div class="row"><button class="btn btn-red" type="submit" data-yes>Accept</button><button class="btn btn-ghost-dark" type="button" data-decline>Decline</button></div>
  ${p.answerBy ? `<p class="muted">${week.settings.no_answer === 'keep' ? (s.place ? `If you do nothing, it counts as a yes ${esc(at(p.answerBy))}.` : 'It needs a location before it can be confirmed.') : `If you do nothing, the spot is let go ${esc(at(p.answerBy))}.`}</p>` : ''}
</form>`;
const STATUS = { held: 'Waiting on you', confirmed: 'In', waiting: 'Waitlist', offered: 'Deciding' };
const names = (s) => {
  const inn = s.people.filter((p) => p.status !== 'waiting');
  const line = inn.length ? inn.map((p) => esc(p.keeper) + (p.status === 'held' ? ' <span class="wait">?</span>' : '')).join(', ') : '';
  const n = s.people.length - inn.length;
  return line || n ? `<span class="slot-names">${line}${n ? `${line ? ' · ' : ''}<span class="wait">${n} waiting</span>` : ''}</span>` : '';
};
const slot = (s) => `<details class="slot${s.closed ? ' is-off' : ''}" data-slot="${esc(s.id)}"${open.has(s.id) ? ' open' : ''}>
  <summary><span class="slot-time">${esc(s.time)}</span><span class="slot-what">${esc(s.label || LEVEL[s.level])}<small>${esc(s.place || 'No location yet')}</small></span>
    <span class="pill ${s.closed ? 'pill-booked' : s.active >= s.spots ? 'pill-booked' : s.spots - s.active <= 2 ? 'pill-few' : 'pill-open'}">${s.closed ? 'Off' : s.spots === 0 ? 'Full' : `${s.active} of ${s.spots}`}</span>${names(s)}</summary>
  <div class="slot-body">
    ${s.people.length ? `<div>${s.people.map((p) => `<div class="who"><div><strong>${esc(p.keeper)}</strong>${p.grade ? `, ${esc(grade(p.grade))}` : ''} <span class="muted">${p.check ? 'New, checking their email' : STATUS[p.status]}</span><small>${[p.parent && esc(p.parent), contact(p), p.by === 'laurie' ? 'you added' : ''].filter(Boolean).join(' · ')}</small></div>${s.closed ? '' : `<button class="btn btn-line" type="button" data-remove="${esc(p.id)}" data-name="${esc(p.keeper)}">Remove</button>`}</div>`).join('')}</div>` : ''}
    <p class="say say-bad" role="alert" data-err hidden></p>
    ${s.closed ? '<button class="btn btn-ghost-dark" type="button" data-reopen>Put it back on the schedule</button>' : `
    <div class="step"><span><strong>Spots</strong><br><span class="muted">${s.active} taken</span></span><span class="row"><button class="btn btn-line round" type="button" data-spots="-1" aria-label="One fewer spot"${s.spots <= s.active ? ' disabled' : ''}>−</button><output>${s.spots}</output><button class="btn btn-line round" type="button" data-spots="1" aria-label="One more spot">+</button></span></div>
    <details class="fold"><summary>Add a keeper who texted you</summary><div><form class="stack" data-add>
      <div class="field-row"><div class="field"><label for="k-${esc(s.id)}">Keeper’s first name</label><input id="k-${esc(s.id)}" name="keeper" maxlength="60" autocomplete="off" required></div>
      <div class="field"><label for="p-${esc(s.id)}">Parent’s cell <span class="opt">(optional)</span></label><input id="p-${esc(s.id)}" name="phone" type="tel" maxlength="40" autocomplete="off"></div></div>
      <div class="field"><label for="e-${esc(s.id)}">Parent’s email <span class="opt">(optional)</span></label><input id="e-${esc(s.id)}" name="email" type="email" maxlength="254" autocomplete="off"></div>
      ${s.place ? '' : placeField(`w-${s.id}`)}
      <p class="muted">With a cell or email, they get the same confirmation and calendar hold. Only add a cell if they’re fine with texts.</p>
      <button class="btn btn-dark" type="submit">Mark as booked</button></form></div></details>
    <details class="fold"><summary>Change the time or place</summary><div><form class="stack" data-change>
      <div class="field-row"><div class="field"><label for="d-${esc(s.id)}">Date</label><input id="d-${esc(s.id)}" name="date" type="date" value="${esc(s.date)}" required></div><div class="field"><label for="t-${esc(s.id)}">Time</label><input id="t-${esc(s.id)}" name="time" type="time" value="${esc(hhmm(s.at))}" required></div></div>
      <div class="field"><label for="l-${esc(s.id)}">Location</label><input id="l-${esc(s.id)}" name="place" maxlength="80" value="${esc(s.place || '')}" placeholder="e.g. Troy Park"></div>
      <p class="muted">Everyone who’s in is told, and their calendar hold is updated.</p>
      <button class="btn btn-dark" type="submit">Save the change</button></form></div></details>
    <details class="fold"><summary>Call it off</summary><div><form class="stack" data-off>
      <div class="field"><label for="o-${esc(s.id)}">Reason <span class="opt">(optional, families see it)</span></label><input id="o-${esc(s.id)}" name="reason" maxlength="200" placeholder="e.g. Lightning"></div>
      <button class="btn btn-red" type="submit">Call it off${s.people.length ? ` and tell ${plural(s.people.length, 'family', 'families')}` : ''}</button></form></div></details>`}
  </div></details>`;
const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' });

const emailCard = () => {
  const m = week.email;
  const day = m.isToday ? 'today' : new Date(`${m.date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'numeric', day: 'numeric' });
  const words = !m.families ? 'No families are on the list yet. Paste your list below.'
    : m.done ? `Sent. ${plural(m.families, 'family', 'families')} got the open times.`
    : m.skip ? `Skipped for ${day}.`
    : m.open ? `Goes out ${day} at 6pm to ${plural(m.families, 'family', 'families')}, with ${plural(m.open, 'open time')}.`
    : `Nothing is open yet, so there’s nothing to send ${day}. Post the week first.`;
  return `<section class="card" aria-labelledby="mail-h"><h2 id="mail-h">Sunday email</h2><p>${esc(words)}</p>
    ${m.families && m.open && !m.done ? `<div class="row"><button class="btn btn-dark" data-send>Send it now</button><button class="btn btn-ghost-dark" data-skip="${m.skip ? '' : '1'}">${m.skip ? 'Send it after all' : 'Skip this week'}</button></div>` : ''}
    <details class="fold"><summary>Add families to the list</summary><div><form class="stack" data-families><div class="field"><label for="fam">Paste email addresses</label><textarea id="fam" name="text" style="min-height:110px" autocomplete="off"></textarea></div><p class="muted">Paste the To line from your last email. Each email has its own stop link, and nobody sees anyone else’s address.</p><button class="btn btn-dark" type="submit">Add them</button></form></div></details>
    <p class="say say-bad" role="alert" data-err hidden></p></section>`;
};
const FAIL = { confirmed: 'confirmation', held: 'booking note', declined: 'decline', moved: 'change', calledoff: 'cancellation', week: 'Sunday email', request: 'request to you', offered: 'waitlist offer', check: 'first booking note', already: 'booking note', released: 'release note' };
const troubles = () => `${week.textsStopped ? '<div class="card card-alert"><p><strong>Booking texts to your phone are off.</strong> Your phone sent STOP or CANCEL to the booking number. Text START to it to turn them back on.</p></div>' : ''}${week.late ? `<div class="card card-alert"><p><strong>${plural(week.late, 'message is', 'messages are')} stuck.</strong> They’re being tried again. If this is still here in a few hours, let the person who looks after the site know.</p></div>` : ''}${week.stuck ? '<div class="card card-alert"><p><strong>Reminders and the Sunday email have stopped running.</strong> Bookings still work. Let the person who looks after the site know.</p></div>' : ''}
  ${week.failed.length ? `<section class="card card-alert" aria-labelledby="bad-h"><h2 id="bad-h">Didn’t get through</h2>${week.failed.map((f) => `<div class="who"><div>${esc(f.keeper ? `${f.keeper}’s ${FAIL[f.kind] || 'message'}` : FAIL[f.kind] || 'A message')} to ${esc(phone(f.to_addr))}<small>${f.phone ? `Text them: <a href="sms:${esc(f.phone)}">${esc(phone(f.phone))}</a>` : 'Check the address'}</small></div><button class="btn btn-line" data-dismiss="${f.id}">Done</button></div>`).join('')}</section>` : ''}`;

// Anything half-typed stays where it was when the page is drawn again
const changed = (f) => (f.tagName === 'SELECT' ? [...f.options].some((o) => o.selected !== o.defaultSelected && o.defaultSelected) : f.value !== f.defaultValue);
const halfTyped = (but) => $$('input[id],textarea[id],select[id]', main).filter((f) => f.id !== 'week' && !but?.contains(f) && changed(f)).map((f) => [f.id, f.value]);
const draw = (keep = []) => {
  const ask = needs();
  const days = [...Map.groupBy(week.slots, (s) => s.date).values()];
  show(`<h1>My week</h1>
    ${week.standin ? '<p class="muted" data-preview>Preview. Nothing is really emailed or texted.</p>' : ''}
    ${troubles()}
    ${ask.length ? `<h2>Needs your answer<span class="count">${ask.length}</span></h2>${ask.map(askCard).join('')}` : week.slots.length ? '<p class="say">Nothing needs your answer.</p>' : ''}
    ${days.length ? `<h2>Week at a glance</h2>${days.map((d) => `<section class="card day"><h3>${esc(d[0].day)}</h3>${d.map(slot).join('')}</section>`).join('')}` : ''}
    <section class="card" aria-labelledby="post-h"><h2 id="post-h">Post the week</h2>
      <form class="stack" data-read><div class="field"><label for="week">Paste it the way you write it to families</label><textarea id="week" name="text" placeholder="Tuesday Troy Park\n4pm HS room for 3\n5pm open\n6pm booked elementary waitlist">${esc(typed)}</textarea></div>
      <p class="say say-bad" role="alert" data-err hidden></p><button class="btn btn-red" type="submit">Read it</button><p class="muted">You check it before anything is posted.</p></form></section>
    ${emailCard()}
    <details class="card"><summary><strong>Settings</strong></summary><form class="stack" data-settings style="margin-top:14px">
      <div class="field"><label for="hours">Hours you have to answer a booking</label><input id="hours" name="hold_hours" type="number" inputmode="numeric" min="1" max="72" value="${week.settings.hold_hours}" required></div>
      <div class="field"><label for="noans">If you don’t answer in time</label><select id="noans" name="no_answer"><option value="keep"${week.settings.no_answer === 'keep' ? ' selected' : ''}>It counts as a yes</option><option value="release"${week.settings.no_answer === 'release' ? ' selected' : ''}>The spot is let go</option></select></div>
      <div class="field"><label for="spots">Spots in a session you just call “open”</label><input id="spots" name="open_spots" type="number" inputmode="numeric" min="1" max="20" value="${week.settings.open_spots}" required></div>
      <p class="say say-bad" role="alert" data-err hidden></p><button class="btn btn-dark" type="submit">Save</button></form>
      <button class="link" data-signout style="margin-top:18px">Sign this phone out</button></details>`);
  keep.forEach(([id, v]) => {
    const f = document.getElementById(id);
    if (!f) return;
    f.value = v;
    for (let d = f.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  });
};

// ---------- Checking the week before it's posted ----------
const LEVELS = { all: 'All levels', yellow: 'Yellow (3–5)', red: 'Red (6–8)', black: 'Black (9–12)' };
const dayName = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'numeric', day: 'numeric' });
const drawDraft = () => {
  const missing = draft.sessions.filter((s) => !s.place).length;
  const guessed = draft.sessions.filter((s) => s.guessed).length;
  let last = '';
  show(`<h1>Check it</h1><p>I read ${plural(draft.sessions.length, 'session')}. Fix anything that’s off, then post.</p>
    ${draft.skipped.length ? `<div class="card card-gold"><p><strong>I left these lines out:</strong></p>${draft.skipped.slice(0, 12).map((l) => `<p class="muted">${esc(l)}</p>`).join('')}</div>` : ''}
    ${guessed ? `<p class="muted">${plural(guessed, 'session')} just said “open”, so I put ${week.settings.open_spots} spots.</p>` : ''}
    ${missing ? `<form class="card card-gold" data-allplace><p><strong>${missing === draft.sessions.length ? 'No locations yet.' : `${plural(missing, 'session')} without a location.`}</strong> You can post without one. A family is only confirmed once there is one.</p>${placeField('allplace', 'Use one place for all of these')}<button class="btn btn-dark" type="submit">Fill it in</button></form>` : ''}
    <form class="stack" data-post>
    ${draft.sessions.map((s, i) => {
      const head = s.date !== last ? `<h2>${esc(dayName(s.date))}</h2>` : ''; last = s.date;
      return `${head}<div class="read" data-i="${i}">
        ${s.line ? `<p class="read-line">${esc(s.line)}</p>` : ''}<div class="read-top"><label>Date<input type="date" name="date" value="${esc(s.date)}" required></label><label>Time<input type="time" name="time" value="${esc(s.time)}" required></label><button class="btn btn-line drop" type="button" data-drop="${i}" aria-label="Leave out ${esc(s.line || s.time)}">×</button></div>
        <div class="read-more"><label>Group<select name="level">${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}"${k === s.level ? ' selected' : ''}>${v}</option>`).join('')}</select></label><label>Open spots<input type="number" name="spots" inputmode="numeric" min="0" max="20" value="${s.spots}" required></label></div>
        <label>Location<input name="place" maxlength="80" value="${esc(s.place || '')}" placeholder="Not set yet"></label>
        ${s.label ? `<label>Name<input name="label" maxlength="40" value="${esc(s.label)}"></label>` : ''}</div>`;
    }).join('')}
    <p class="say say-bad" role="alert" data-err hidden></p>
    <button class="btn btn-red" type="submit">Post ${plural(draft.sessions.length, 'session')}</button><button class="btn btn-ghost-dark" type="button" data-back>Go back</button></form>`);
  window.scrollTo(0, 0);
};
const readDraft = () => { $$('[data-i]').forEach((el) => { const s = draft.sessions[+el.dataset.i]; $$('input,select', el).forEach((f) => { s[f.name] = f.name === 'spots' ? +f.value : f.value; if (f.name === 'spots' && f.value !== f.defaultValue) s.guessed = false; }); }); };

// ---------- Presses ----------
const fail = (from, x) => {
  if (x.status === 401) { signin(); return; }
  const box = from.closest('form,.slot-body,section,details')?.querySelector('[data-err]') || from.closest('.slot-body')?.querySelector('[data-err]') || $('[data-err]');
  if (!box) { toast(x.message); return; }
  box.textContent = x.message; box.hidden = false; box.scrollIntoView({ block: 'center', behavior: 'smooth' });
};
const act = async (btn, data, done) => {
  try {
    const y = window.scrollY;
    const r = await press(btn, () => api('coach', data));
    const keep = halfTyped(btn.closest('form'));
    week = r.week; draw(keep); window.scrollTo(0, y);
    if (done) toast(typeof done === 'function' ? done(r.said) : done);
  } catch (x) { fail(btn, x); }
};
const slotOf = (el) => week.slots.find((s) => s.id === el.closest('[data-slot]').dataset.slot);
let sure = null; // a press that can't be taken back asks once more
const twice = (btn, words) => {
  if (sure === btn) { sure = null; return true; }
  if (sure) sure.textContent = sure.dataset.was;
  sure = btn; btn.dataset.was = btn.textContent; btn.textContent = words;
  setTimeout(() => { if (sure === btn) { sure = null; btn.textContent = btn.dataset.was; } }, 10000);
  return false;
};

main.addEventListener('toggle', (e) => { const d = e.target.closest?.('.slot'); if (d && e.target === d) open[d.open ? 'add' : 'delete'](d.dataset.slot); }, true);
main.addEventListener('input', (e) => { if (e.target.id === 'week') keepTyped(e.target.value); else if (draft && e.target.closest('[data-post]')) { readDraft(); keepDraft(); } });
main.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.fill) { const i = document.getElementById(d.fill); i.value = b.textContent; i.focus(); return; }
  if (d.decline !== undefined) {
    const form = b.closest('form'), box = $('[data-no]', form);
    if (box.hidden) { box.hidden = false; b.textContent = 'Send the decline'; $('[data-yes]', form).hidden = true; $('input', box).focus(); return; }
    act(b, { action: 'answer', id: form.dataset.answer, yes: false, reason: form.elements.reason.value, keepClosed: form.elements.shut.checked }, 'Declined. The family has been told.');
  } else if (d.spots) act(b, { action: 'slot', slot: slotOf(b).id, spots: slotOf(b).spots + +d.spots });
  else if (d.remove) { if (twice(b, 'Sure?')) act(b, { action: 'answer', id: d.remove, yes: false }, `${d.name} is off. They’ve been told.`); }
  else if (d.reopen !== undefined) act(b, { action: 'slot', slot: slotOf(b).id, off: false }, 'Back on the schedule.');
  else if (d.send !== undefined) { if (twice(b, `Yes, send to ${plural(week.email.families, 'family', 'families')}`)) act(b, { action: 'send' }, (s) => `On its way to ${plural(s.sent, 'family', 'families')}.`); }
  else if (d.skip !== undefined) act(b, { action: 'skip', on: d.skip === '1' }, d.skip ? 'Skipped.' : 'It’s back on.');
  else if (d.dismiss) act(b, { action: 'dismiss', id: +d.dismiss });
  else if (d.drop) { readDraft(); draft.sessions.splice(+d.drop, 1); if (draft.sessions.length) { const y = window.scrollY; drawDraft(); window.scrollTo(0, y); } else { draft = null; draw(); } keepDraft(); }
  else if (d.back !== undefined) { draft = null; keepDraft(); draw(); $('#week').scrollIntoView({ block: 'center' }); }
  else if (d.signout !== undefined) { try { await press(b, () => api('coach', { action: 'signout' })); signin(); } catch (x) { fail(b, x); } }
  else if (d.sendlink !== undefined) { try { await press(b, () => api('coach', { action: 'sendlink' })); $('[data-sent]').hidden = false; } catch (x) { fail(b, x); } }
  else if (d.again !== undefined) load();
});
main.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, b = e.submitter || $('[type=submit]', f), v = Object.fromEntries(new FormData(f));
  if (f.dataset.answer) act(b, { action: 'answer', id: f.dataset.answer, yes: true, place: v.place }, 'Accepted. The family has the details.');
  else if (f.dataset.add !== undefined) act(b, { action: 'add', slot: slotOf(f).id, ...v, idem: (f.dataset.idem ||= newIdem()) }, `${v.keeper} is in.`);
  else if (f.dataset.change !== undefined) act(b, { action: 'slot', slot: slotOf(f).id, date: v.date, time: v.time, ...(v.place || slotOf(f).place ? { place: v.place } : {}) }, 'Changed. Everyone who’s in has been told.');
  else if (f.dataset.off !== undefined) { if (twice(b, 'Sure? This tells everyone')) act(b, { action: 'slot', slot: slotOf(f).id, off: true, reason: v.reason }, 'Called off.'); }
  else if (f.dataset.families !== undefined) act(b, { action: 'families', text: v.text }, (s) => `Added ${s.added}.${s.already ? ` ${s.already} were already on it.` : ''}`);
  else if (f.dataset.settings !== undefined) act(b, { action: 'settings', ...v }, 'Saved.');
  else if (f.dataset.read !== undefined) {
    try {
      const r = await press(b, () => api('coach', { action: 'read', text: v.text }));
      if (!r.sessions.length) throw new Error('I couldn’t find any sessions in that. Start with a day, then one time on each line.');
      draft = { ...r, id: newIdem() }; keepDraft(); drawDraft();
    } catch (x) { fail(b, x); }
  } else if (f.dataset.allplace !== undefined) { readDraft(); draft.sessions.forEach((s) => { if (!s.place) s.place = v.place; }); keepDraft(); drawDraft(); }
  else if (f.dataset.post !== undefined) {
    readDraft();
    try {
      const r = await press(b, () => api('coach', { action: 'post', id: draft.id, sessions: draft.sessions }));
      week = r.week; draft = null; keepDraft(); keepTyped(''); draw(); window.scrollTo(0, 0);
      const news = [r.said.added && `${r.said.added} new`, r.said.updated && `${r.said.updated} updated`].filter(Boolean).join(', ');
      toast(news ? `Posted. ${news}.` : 'Posted.');
    } catch (x) { fail(b, x); }
  }
});

// ---------- Getting in ----------
function signin(why = '') {
  show(`<h1>Sign in</h1><div class="card"><p>We’ll email you a link. Open it on this phone, and this phone stays signed in.</p><p class="say say-bad" role="alert" data-err${why ? '' : ' hidden'}>${esc(why)}</p><p class="say" data-sent hidden>Sent to Laurie’s email. Open it on this phone within half an hour.</p><button class="btn btn-red" data-sendlink>Email me my link</button></div>`);
}
async function load() {
  try { week = await api('coach'); if (draft) drawDraft(); else draw(); } catch (e) { if (e.status === 401) signin(); else broken(e, load); }
}
const key = window.location.hash.slice(1);
if (key) {
  window.history.replaceState(null, '', '/coach'); // the key doesn't stay in the address bar or the history
  // The link works once, so a mail scanner that opens the page mustn't use it up. A person presses
  show('<h1>Sign in</h1><div class="card"><p>Keep this phone signed in to your week?</p><p class="say say-bad" role="alert" data-err hidden></p><button class="btn btn-red" data-enter>Open my week</button></div>');
  $('[data-enter]').addEventListener('click', async (e) => {
    try { await press(e.target, () => api('coach', { action: 'signin', key })); await load(); } catch (x) { if (x.status === 401) signin(x.message); else fail(e.target, x); }
  });
} else await load();
const busyTyping = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
// Coming back to the page: show what's new, unless Laurie is in the middle of something
document.addEventListener('visibilitychange', () => { if (!document.hidden && week && !draft && !busyTyping()) api('coach').then((w) => { if (draft || busyTyping()) return; const keep = halfTyped(); week = w; draw(keep); }).catch(() => {}); });
