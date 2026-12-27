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
const CHECK = {
  offered: ['Keep this spot?', 'alert', (b) => `It’s held for ${b.keeper} until ${b.until}. Press Keep the spot, and it goes to Laurie.`],
  passed: ['Not kept', 'gold', () => 'This spot wasn’t kept in time, so it’s open to everyone again.'],
};
const draw = (b) => {
  const [title, look, words] = (b.check && CHECK[b.status]) || HEAD[b.status] || HEAD.passed;
  const live = ['held', 'confirmed', 'waiting', 'offered'].includes(b.status) && !b.over;
  show(`<h1>${b.over && b.status === 'confirmed' ? 'All done' : title}</h1>
    <div class="card card-${look}"><p>${esc(b.over ? 'This session has passed.' : words(b))}</p>${b.reason ? `<p>Laurie says: ${esc(b.reason)}</p>` : ''}
      ${facts([['Keeper', b.keeper], ['When', b.when], ['Where', b.place || (live ? 'Laurie will confirm the location' : '')], ['Session', b.what], ['Price', b.price]])}
      ${b.google && !b.over ? `<div class="row"><a class="btn btn-red" href="${esc(b.ics)}">iPhone calendar</a><a class="btn btn-ghost-dark" href="${esc(b.google)}" target="_blank" rel="noopener">Google Calendar</a></div>` : ''}
      ${b.status === 'offered' && !b.over ? `<div class="row"><button class="btn btn-red" data-do="take">${b.check ? 'Keep the spot' : 'Take the spot'}</button><button class="btn btn-ghost-dark" data-do="cancel">${b.check ? 'Let it go' : 'Pass'}</button></div>` : ''}
      <p class="say say-bad" role="alert" data-err hidden></p></div>
    ${live && b.status !== 'offered' ? `<div class="card" data-ask><p>${b.status === 'waiting' ? 'Don’t need it anymore?' : 'Can’t make it? Give the spot back so another keeper can have it.'}</p><button class="btn btn-ghost-dark" data-sure>${b.status === 'waiting' ? 'Leave the waitlist' : 'Cancel this booking'}</button></div>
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
  try { draw(await press(btn, () => api('booking', { t, action: btn.dataset.do }))); } catch (err) { const p = $('[data-err]'); p.textContent = err.message; p.hidden = false; p.scrollIntoView({ block: 'center' }); }
});
const load = async () => { try { draw(await api('booking', { t })); } catch (e) { broken(e, load); } };
load();
