// Laurie's accept or decline, from the email. Opening it changes nothing. Laurie's press does
import { $, esc, main, facts, api, press, show, broken } from './kit.js';

const [id, sig, first] = window.location.hash.slice(1).split('.');
const t = `${id}.${sig}`;
const DONE = {
  confirmed: ['Accepted', 'good', (b) => `${b.keeper} is in. The family has the time, the place and a calendar hold.`],
  declined: ['Declined', 'gold', () => 'The family has been told, and the spot is open again unless you kept it closed.'],
  off: ['Called off', 'gold', () => 'You called this session off. Everyone was told.'],
  cancelled: ['The family canceled', 'gold', () => 'They gave the spot back, so there’s nothing to answer.'],
  released: ['Too late for this one', 'gold', () => 'It wasn’t answered in time, so the spot was released.'],
  waiting: ['On the waitlist', 'gold', () => 'This family is waiting for a spot.'],
  offered: ['Waiting on the family', 'gold', () => 'A spot opened and they’re deciding.'],
  passed: ['They passed', 'gold', () => 'This family let the spot go.'],
};
const rows = (b) => facts([['Keeper', `${b.keeper}${b.grade ? (b.grade === 'College' ? ', college' : `, grade ${b.grade}`) : ''}`], ['When', b.when], ['Where', b.place], ['Session', b.what], ['Parent', [b.parent, b.phone].filter(Boolean).join(', ')]]);
const err = '<p class="say say-bad" role="alert" data-err hidden></p>';
const draw = (b, saying) => {
  if (b.status !== 'held') {
    const [title, look, words] = DONE[b.status] || DONE.passed;
    show(`<h1>${title}</h1><div class="card card-${look}"><p>${esc(words(b))}</p>${rows(b)}${b.reason ? `<p>You said: ${esc(b.reason)}</p>` : ''}${err}</div>
      ${b.status === 'confirmed' && !b.over ? '<button class="btn btn-ghost-dark" data-undo>Changed your mind? Take the spot back</button>' : ''}<a class="btn btn-dark" href="/coach">See my week</a>`);
    return;
  }
  if (saying === 'no') {
    show(`<h1>Decline ${esc(b.keeper)}?</h1><div class="card">${rows(b)}
      <div class="field"><label for="why">Reason <span class="opt">(optional, the family sees it)</span></label><input id="why" maxlength="200" placeholder="e.g. Try Thursday at 5, better group"></div>
      <label class="tick"><input type="checkbox" id="shut"><span>Keep this spot closed. Don’t open it to another family.</span></label>
      ${err}<div class="row"><button class="btn btn-red" data-send="decline">Decline</button><button class="btn btn-ghost-dark" data-say="yes">Go back</button></div></div>`);
    return;
  }
  show(`<h1>${esc(b.keeper)} wants in</h1><div class="card">${rows(b)}
    ${b.place ? '' : `<div class="field"><label for="place">Where is this session?</label><input id="place" maxlength="80" autocomplete="off" placeholder="e.g. Troy Park"><p class="muted">Goes on the family’s confirmation and on this session for everyone.</p></div>`}
    ${err}<div class="row"><button class="btn btn-red" data-send="accept">Accept</button><button class="btn btn-ghost-dark" data-say="no">Decline</button></div></div>`);
};
let now = null;
main.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.say) { draw(now, btn.dataset.say); return; }
  if (btn.dataset.undo !== undefined) { now = { ...now, status: 'held' }; draw(now, 'no'); return; }
  if (!btn.dataset.send) return;
  try {
    now = await press(btn, () => api('booking', { t, as: 'coach', action: btn.dataset.send, place: $('#place')?.value, reason: $('#why')?.value, keepClosed: $('#shut')?.checked }));
    draw(now);
  } catch (x) {
    const p = $('[data-err]'); p.textContent = x.message; p.hidden = false;
    if (x.code === 'place') $('#place')?.focus();
  }
});
const load = async () => { try { now = await api('booking', { t, as: 'coach' }); draw(now, first); } catch (e) { broken(e, load); } };
load();
