// The booking sheet on the home page: takes a spot the moment a parent presses the button.
window.PellsHold = (() => {
  const dlg = document.getElementById('hold');
  const $ = (s) => dlg.querySelector(s);
  const form = $('form');
  const KEY = 'pks-booking'; // this phone remembers the family's details, so the next booking is two taps
  const REMEMBER = ['parent', 'phone', 'email', 'keeper', 'grade'];
  const WORDS = {
    keeper: 'Enter your keeper’s first name.', grade: 'Choose a grade so Laurie can place your keeper.', parent: 'Enter your name so Laurie knows who’s asking.',
    email: 'Check the email address. That’s where the confirmation goes.', phone: 'Enter a phone number with area code, like 410-555-0123.',
  };
  const OK = { email: (v) => /^\S+@\S+\.\S{2,}$/.test(v), phone: (v) => v.replace(/\D/g, '').length >= 10 };
  let now = null; // the session on the sheet, and the id that makes a second tap harmless
  let opener = null;
  let busy = false;

  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const tell = (text, field) => {
    const p = $('[data-h-error]');
    p.textContent = text || '';
    p.hidden = !text;
    form.querySelectorAll('[aria-invalid]').forEach((el) => { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); });
    if (field && form.elements[field]) {
      p.id = 'h-error';
      form.elements[field].setAttribute('aria-invalid', 'true');
      form.elements[field].setAttribute('aria-describedby', 'h-error');
      form.elements[field].focus();
    }
  };
  const label = () => {
    $('[data-h-kind]').textContent = now.waitlist ? 'Join the waitlist' : 'Book a session';
    $('[data-h-send]').textContent = busy ? 'One second…' : now.waitlist ? 'Join the waitlist' : 'Hold my spot';
    $('[data-h-send]').disabled = busy;
  };

  const open = (session, from) => {
    now = { ...session, idem: (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')) };
    opener = from;
    const old = saved();
    REMEMBER.forEach((k) => { if (!form.elements[k].value && old[k]) form.elements[k].value = k === 'grade' ? String(old[k]).replace(/(st|nd|rd|th) grade$/, '') : old[k]; });
    $('[data-h-title]').textContent = now.title;
    $('[data-h-sub]').textContent = now.sub;
    $('[data-h-fields]').hidden = false;
    $('[data-h-done]').hidden = true;
    tell('');
    label();
    if (!dlg.open) dlg.showModal();
    (REMEMBER.map((k) => form.elements[k]).find((el) => !el.value) ? form.elements.keeper : $('[data-h-send]')).focus({ preventScroll: true }); // a family we know still sees the day and time first
  };
  const close = () => { if (!busy) dlg.close(); };
  dlg.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  dlg.addEventListener('close', () => {
    const id = opener && opener.dataset.req; // the list may have been drawn again since
    const back = id && document.querySelector(`[data-req="${id}"]`);
    if (back) back.focus();
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.querySelectorAll('[data-h-close]').forEach((b) => b.addEventListener('click', close));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const f = form.elements;
    const val = (k) => f[k].value.trim();
    const bad = ['keeper', 'grade', 'parent', 'email', 'phone'].find((k) => !val(k) || (OK[k] && !OK[k](val(k))));
    if (bad) { tell(WORDS[bad], bad); return; }
    try { localStorage.setItem(KEY, JSON.stringify({ ...saved(), ...Object.fromEntries(REMEMBER.map((k) => [k, val(k)])) })); } catch { /* storage off */ }
    busy = true; tell(''); label();
    let status = 0, data = {};
    try {
      const r = await fetch('/api/hold', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ slot: now.id, idem: now.idem, waitlist: now.waitlist, keeper: val('keeper'), grade: val('grade'), parent: val('parent'), email: val('email'), phone: val('phone'), texts: f.texts.checked, weekly: f.weekly.checked, website: f.website.value }),
      });
      status = r.status;
      data = await r.json();
    } catch { status = status || -1; }
    busy = false;
    if (status === 200) {
      const waiting = data.status === 'waiting';
      $('[data-h-kind]').textContent = waiting ? 'On the waitlist' : 'Spot held';
      $('[data-h-done-line]').textContent = waiting ? `${val('keeper')} is on the waitlist.` : `${val('keeper')}’s spot is held. It’s off the list for everyone else.`;
      $('[data-h-done-next]').textContent = waiting
        ? 'If a spot opens, it’s held for you while you answer. Watch your email.'
        : 'Check your email now. If this is your first booking here, tap the button in it within 2 hours to keep the spot. Then Laurie confirms with the location and a calendar hold.';
      $('[data-h-fields]').hidden = true;
      $('[data-h-done]').hidden = false;
      $('[data-h-done]').focus();
      document.dispatchEvent(new CustomEvent('pells:changed'));
      return;
    }
    if (data.error === 'taken') {
      now.waitlist = true;
      tell('Someone just took the last spot. You can join the waitlist with the same details.');
      document.dispatchEvent(new CustomEvent('pells:changed'));
    } else if (status === -1) tell('That didn’t get through, so we can’t tell if it worked. Press the button again. You won’t be booked twice.');
    else tell(data.message || 'Something went wrong. Try again in a minute, or text Laurie at (908) 338-7026.', data.field);
    label();
  });
  return { open };
})();
