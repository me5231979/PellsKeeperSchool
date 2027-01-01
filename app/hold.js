// The booking sheet on the home page: takes a spot the moment a parent presses the button.
window.PellsHold = (() => {
  const dlg = document.getElementById('hold');
  const $ = (s) => dlg.querySelector(s);
  const form = $('form');
  const KEY = 'pks-booking'; // this phone remembers the family's details, so the next booking is two taps
  const REMEMBER = ['parent', 'phone', 'email', 'keeper', 'grade', 'age', 'experience'];
  const WORDS = {
    keeper: 'Enter your keeper’s first name.', grade: 'Choose a grade so Laurie can place your keeper.', parent: 'Enter your name so Laurie knows who’s asking.',
    age: 'Enter your keeper’s age.', experience: 'Choose how long your keeper has played in goal.',
    email: 'Check the email address. That’s where the confirmation goes.', phone: 'Enter a phone number with area code, like 410-555-0123.',
  };
  const OK = { age: (v) => +v >= 4 && +v <= 25, email: (v) => /^\S+@\S+\.\S{2,}$/.test(v), phone: (v) => v.replace(/\D/g, '').length >= 10 };
  let now = null; // the session on the sheet, and the id that makes a second tap harmless
  let opener = null;
  let busy = false;
  // Asking is short: a returning family gives a name and a number, a new one says a little more
  const NEEDS = { returning: ['keeper', 'phone'], new: ['keeper', 'age', 'experience', 'parent', 'phone'], full: ['keeper', 'grade', 'parent', 'email', 'phone'], '': [] };
  const kind = () => (now.ask ? form.elements.kind.value : 'full');
  const fit = () => {
    const k = kind();
    $('[data-h-kinds]').hidden = !now.ask;
    dlg.querySelectorAll('[data-h-for]').forEach((el) => { el.hidden = !el.dataset.hFor.split(' ').includes(k); });
  };
  // A tap on Returning or New moves on to the first box. The arrow keys only choose, so a keyboard can go past one to the other
  let tapped = false;
  $('[data-h-kinds]').addEventListener('pointerdown', () => { tapped = true; });
  form.addEventListener('keydown', () => { tapped = false; });
  form.addEventListener('change', (e) => { if (e.target.name === 'kind') { fit(); tell(''); if (!tapped) return; const el = NEEDS[kind()].map((n) => form.elements[n]).find((x) => !x.value); if (el) el.focus({ preventScroll: true }); } });

  // The small version: the answer shows on the family's own page, so this phone remembers which ones are theirs
  const MINE = 'pks-asks';
  const mineOf = () => { try { return JSON.parse(localStorage.getItem(MINE) || '[]').filter((x) => x && typeof x.t === 'string' && x.until > Date.now()).slice(-6); } catch { return []; } };
  const keepMine = (list) => { try { localStorage.setItem(MINE, JSON.stringify(list)); } catch { /* storage off */ } };
  const SAY = { held: ['Waiting for Laurie', 'few'], confirmed: ['Approved', 'open'], waiting: ['On the waitlist', 'few'], declined: ['Not this one', 'booked'], off: ['Session is off', 'booked'] };
  const mine = async (box) => {
    const list = mineOf();
    if (!list.length || !box) { if (box) box.hidden = true; return; }
    const seen = await Promise.all(list.map(async (x) => {
      try {
        const r = await fetch('/api/booking', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: x.t }), signal: AbortSignal.timeout(8000) });
        const b = await r.json();
        return r.ok && !b.over && SAY[b.status] ? { ...x, b } : r.ok || r.status === 404 ? null : { ...x };
      } catch { return { ...x }; }
    }));
    keepMine(seen.filter(Boolean).map(({ b, ...x }) => x));
    const rows = seen.filter((x) => x && x.b);
    box.textContent = ''; box.hidden = !rows.length;
    if (!rows.length) return;
    box.append(Object.assign(document.createElement('h3'), { textContent: 'Your requests' }));
    rows.forEach(({ t, b }) => {
      const a = Object.assign(document.createElement('a'), { href: `/booking#${t}` });
      a.append(Object.assign(document.createElement('span'), { textContent: `${b.keeper}, ${b.when}` }), Object.assign(document.createElement('span'), { className: `pill pill-${SAY[b.status][1]}`, textContent: SAY[b.status][0] }));
      box.append(a);
    });
  };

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
    $('[data-h-kind]').textContent = now.waitlist ? 'Join the waitlist' : now.ask ? 'Ask for a spot' : 'Book a session';
    $('[data-h-send]').textContent = busy ? 'One second…' : now.waitlist ? 'Join the waitlist' : now.ask ? 'Send request' : 'Hold my spot';
    $('[data-h-send]').disabled = busy;
  };

  const open = (session, from) => {
    now = { ...session, idem: (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')) };
    opener = from;
    const old = saved();
    REMEMBER.forEach((k) => { if (!form.elements[k].value && old[k]) form.elements[k].value = k === 'grade' ? String(old[k]).replace(/(st|nd|rd|th) grade$/, '') : old[k]; });
    $('[data-h-title]').textContent = now.title;
    $('[data-h-sub]').textContent = now.sub;
    dlg.querySelectorAll('[data-h-full]').forEach((el) => { el.hidden = !!now.ask; });
    $('[data-h-cancel]').hidden = !now.ask;
    $('[data-h-cancel]').textContent = now.soon ? 'This session is less than 24 hours away. Once Laurie approves it, text her to cancel.' : 'Cancel on the site up to 24 hours before. After that, text Laurie.';
    if (now.ask && !form.elements.kind.value && old.kind) form.elements.kind.value = old.kind;
    fit();
    $('[data-h-see]').hidden = true;
    $('[data-h-fields]').hidden = false;
    $('[data-h-done]').hidden = true;
    tell('');
    label();
    if (!dlg.open) dlg.showModal();
    (!kind() ? form.elements.kind[0] : NEEDS[kind()].map((k) => form.elements[k]).find((el) => !el.value) ? form.elements.keeper : $('[data-h-send]')).focus({ preventScroll: true }); // a family we know still sees the day and time first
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
    if (!kind()) return;
    const bad = NEEDS[kind()].find((k) => !val(k) || (OK[k] && !OK[k](val(k))));
    if (bad) { tell(WORDS[bad], bad); return; }
    try { localStorage.setItem(KEY, JSON.stringify({ ...saved(), ...Object.fromEntries(REMEMBER.map((k) => [k, val(k)])), ...(now.ask && { kind: kind() }) })); } catch { /* storage off */ }
    busy = true; tell(''); label();
    let status = 0, data = {};
    try {
      const r = await fetch('/api/hold', {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ slot: now.id, idem: now.idem, waitlist: now.waitlist, ...(now.ask ? { kind: kind(), age: val('age'), experience: val('experience') } : {}), keeper: val('keeper'), grade: val('grade'), parent: val('parent'), email: val('email'), phone: val('phone'), texts: f.texts.checked, weekly: f.weekly.checked, website: f.website.value }),
      });
      status = r.status;
      data = await r.json();
    } catch { status = status || -1; }
    busy = false;
    if (status === 200) {
      const waiting = data.status === 'waiting';
      if (now.ask) {
        $('[data-h-kind]').textContent = waiting ? 'On the waitlist' : 'Request sent';
        $('[data-h-done-line]').textContent = waiting ? `${val('keeper')} is on the waitlist.` : 'Laurie has your request.';
        $('[data-h-done-next]').textContent = waiting ? 'If a spot opens, Laurie will be in touch.' : `The spot is held for ${val('keeper')} while she answers. Her answer shows here on the site, so check back on this phone.`;
        const see = $('[data-h-see]');
        see.hidden = !data.t;
        if (data.t) { see.href = `/booking#${data.t}`; keepMine([...mineOf().filter((x) => x.t !== data.t), { t: data.t, until: Date.now() + 45 * 86400000 }]); }
        $('[data-h-fields]').hidden = true;
        $('[data-h-done]').hidden = false;
        $('[data-h-done]').focus();
        document.dispatchEvent(new CustomEvent('pells:changed'));
        return;
      }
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
    if (data.error === 'taken' && now.ask && !data.waitlist) {
      tell(`${data.message || 'Someone just took the last spot.'} Close this and pick another time.`);
      document.dispatchEvent(new CustomEvent('pells:changed'));
    } else if (data.error === 'taken') {
      now.waitlist = true;
      tell(now.ask && data.message ? `${data.message} You can join the waitlist with the same details.` : 'Someone just took the last spot. You can join the waitlist with the same details.');
      document.dispatchEvent(new CustomEvent('pells:changed'));
    } else if (status === -1) tell('That didn’t get through, so we can’t tell if it worked. Press the button again. You won’t be booked twice.');
    else tell(data.message || 'Something went wrong. Try again in a minute, or text Laurie at (908) 338-7026.', data.field);
    label();
  });
  return { open, mine };
})();
