// A family's own booking. The link in the address is the key, so it's read from after the # and never sent to a log
import { $, esc, main, facts, api, press, show, broken } from './kit.js';

const t = window.location.hash.slice(1);
const HEAD = {
  held: ['Held', 'gold', (b) => `${b.keeper} has a spot. Laurie hasn’t answered yet. You’ll hear by email.`],
  confirmed: ['Confirmed', 'good', (b) => `${b.keeper} is in. See you there!`],
  waiting: ['On the waitlist', 'gold', (b) => `If a spot opens, it’s held for ${b.keeper} while you answer. Watch your email.`],
  offered: ['A spot opened', 'alert', (b) => `It’s held for ${b.keeper} until ${b.until}. Take it or let it go to the next family.`],
  declined: ['Not this one', 'alert', (b) => `Laurie can’t take ${b.keeper} at that time. The spot is released.`],
  off: ['Session canceled', 'alert', () => 'Laurie called this session off.'],
  released: ['Not confirmed', 'alert', () => 'Laurie didn’t get to this in time, so the spot was released. Text Laurie or pick another time.'],
  cancelled: ['Canceled', 'gold', (b) => `${b.keeper}’s spot is given back.`],
  passed: ['Passed on', 'gold', () => 'The spot went to the next family.'],
};
// The small version: no emails go out, so this page is where the answer comes
const ASK = {
  held: ['Request sent', 'gold', (b) => `Laurie has it. The spot is held for ${b.keeper} while she answers. Her answer shows here.`],
  confirmed: ['You’re in', 'good', (b) => `Laurie approved it. See ${b.keeper} there!`],
  waiting: ['On the waitlist', 'gold', (b) => `If a spot opens for ${b.keeper}, Laurie will be in touch.`],
  declined: ['Not this one', 'alert', (b) => `Laurie can’t take ${b.keeper} at that time. Pick another one.`],
  cancelled: ['Canceled', 'gold', (b) => `${b.keeper}’s spot is given back.`],
};
const CHECK = {
  offered: ['Keep this spot?', 'alert', (b) => `It’s held for ${b.keeper} until ${b.until}. Press Keep the spot, and it goes to Laurie.`],
  passed: ['Not kept', 'gold', () => 'This spot wasn’t kept in time, so it’s open to everyone again.'],
};
const draw = (b) => {
  const [title, look, words] = (b.check && CHECK[b.status]) || (b.ask && ASK[b.status]) || HEAD[b.status] || HEAD.passed;
  const live = ['held', 'confirmed', 'waiting', 'offered'].includes(b.status) && !b.over;
  show(`<h1>${b.over && b.status === 'confirmed' ? 'All done' : title}</h1>
    <div class="card card-${look}"><p>${esc(b.over ? 'This session has passed.' : words(b))}</p>${b.reason ? `<p>Laurie says: ${esc(b.reason)}</p>` : ''}
      ${facts([['Keeper', b.keeper], ['When', b.when], ['Where', b.place || (live ? 'Laurie will confirm the location' : '')], ['Session', b.what], ['Price', b.price]])}
      ${b.google && !b.over ? `<div class="row"><a class="btn btn-red" href="${esc(b.ics)}">iPhone calendar</a><a class="btn btn-ghost-dark" href="${esc(b.google)}" target="_blank" rel="noopener">Google Calendar</a></div>` : ''}
      ${b.status === 'offered' && !b.over ? `<div class="row"><button class="btn btn-red" data-do="take">${b.check ? 'Keep the spot' : 'Take the spot'}</button><button class="btn btn-ghost-dark" data-do="cancel">${b.check ? 'Let it go' : 'Pass'}</button></div>` : ''}
      <p class="say say-bad" role="alert" data-err hidden></p></div>
    ${live && b.fixed ? `<div class="card"><p>It’s less than 24 hours away. To cancel, text Laurie.</p><a class="btn btn-ghost-dark" href="sms:+19083387026">Text (908) 338-7026</a></div>` : ''}
    ${live && !b.fixed && b.status !== 'offered' ? `<div class="card" data-ask><p>${b.status === 'waiting' ? 'Don’t need it anymore?' : `Can’t make it? Give the spot back so another keeper can have it.${b.ask ? ' You can cancel here up to 24 hours before.' : ''}`}</p><button class="btn btn-ghost-dark" data-sure>${b.status === 'waiting' ? 'Leave the waitlist' : 'Cancel this booking'}</button></div>
    <div class="card" data-really hidden><p><strong>${b.status === 'waiting' ? 'Leave the waitlist' : `Give back ${esc(b.keeper)}’s spot`} on ${esc(b.when)}?</strong></p><div class="row"><button class="btn btn-red" data-do="cancel">Yes, ${b.status === 'waiting' ? 'leave' : 'cancel it'}</button><button class="btn btn-ghost-dark" data-keep>Keep it</button></div></div>` : ''}
    ${live ? '' : '<div class="row"><a class="btn btn-red" href="/#private">See open times</a></div>'}
    <p class="muted">Questions? Text Laurie at <a href="sms:+19083387026">(908) 338-7026</a>.</p>`);
};
main.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.sure !== undefined || btn.dataset.keep !== undefined) {
    const ask = btn.dataset.sure !== undefined;
    $('[data-ask]').hidden = ask; $('[data-really]').hidden = !ask;
    $(ask ? '[data-do="cancel"]' : '[data-sure]').focus();
    return;
  }
  if (!btn.dataset.do) return;
  try { shown = await press(btn, () => api('booking', { t, action: btn.dataset.do })); last = JSON.stringify(shown); draw(shown); } catch (err) { if (err.code === 'soon') { load(); return; } const p = $('[data-err]'); p.textContent = err.message; p.hidden = false; p.scrollIntoView({ block: 'center' }); }
});
let last = '', shown = null;
const load = async () => { try { shown = await api('booking', { t }); last = JSON.stringify(shown); draw(shown); } catch (e) { broken(e, load); } };
// Waiting for Laurie: look again every 15 seconds while the page is open
const again = async () => {
  if (document.hidden || !shown?.ask || !['held', 'confirmed', 'waiting'].includes(shown.status) || $('[data-really]')?.hidden === false) return;
  try { const b = await api('booking', { t }); if (JSON.stringify(b) !== last) { shown = b; last = JSON.stringify(b); draw(b); } } catch { /* next time */ }
};
setInterval(again, 15_000);
document.addEventListener('visibilitychange', again);
load();
