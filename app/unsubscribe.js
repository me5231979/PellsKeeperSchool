import { $, main, api, press, show } from './kit.js';

const t = window.location.hash.slice(1);
show('<h1>Stop the Sunday emails?</h1><div class="card"><p>You won’t get the weekly list of open times. Emails about sessions you’ve booked still come.</p><p class="say say-bad" role="alert" data-err hidden></p><button class="btn btn-red" data-stop>Stop the weekly emails</button></div>');
main.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-stop]');
  if (!btn) return;
  const start = btn.dataset.stop === 'start';
  try {
    await press(btn, () => api('unsubscribe', { t, start }));
    if (start) show('<h1>You’re back on</h1><div class="card card-good"><p>The open times come every Sunday evening.</p></div>');
    else show('<h1>Done</h1><div class="card card-good"><p>No more weekly emails.</p><p class="say say-bad" role="alert" data-err hidden></p><button class="btn btn-ghost-dark" data-stop="start">Changed your mind? Start them again</button></div>');
  } catch (x) { const p = $('[data-err]'); p.textContent = x.message; p.hidden = false; }
});
