import { $, main, api, press, show } from './kit.js';

const t = window.location.hash.slice(1);
show('<h1>Stop the Sunday emails?</h1><div class="card"><p>You won’t get the weekly list of open times. Emails about sessions you’ve booked still come.</p><p class="say say-bad" role="alert" data-err hidden></p><button class="btn btn-red" data-stop>Stop the weekly emails</button></div>');
main.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-stop]');
  if (!btn) return;
  try { await press(btn, () => api('unsubscribe', { t })); show('<h1>Done</h1><div class="card card-good"><p>No more weekly emails. You can tick the box again any time you book.</p></div>'); } catch (x) { const p = $('[data-err]'); p.textContent = x.message; p.hidden = false; }
});
