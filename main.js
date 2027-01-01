(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const localISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = localISO(new Date());
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mapUrl = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

  // Copy text to the clipboard; falls back to a hidden textarea
  const copyText = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.append(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    }
  };
  const flash = (btn, text) => {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = btn.dataset.label; }, 1800);
  };

  const say = (text) => { const el = $('[data-say]'); el.textContent = ''; setTimeout(() => { el.textContent = text; }, 60); }; // for screen readers
  // Counts two presses in Vercel's page counter: opening ACTIVE to register, and opening a request. No names, nothing typed
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  document.addEventListener('click', (e) => {
    const hit = e.target.closest('a[href*="campscui.active.com"], [data-req]');
    if (hit) window.va('event', { name: hit.dataset.req ? 'Request opened' : 'Register clicked' });
  });

  // Header shadow on scroll
  const header = $('[data-header]');
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // Mobile nav
  const toggle = $('[data-nav-toggle]');
  const list = $('[data-nav-list]');
  const setNav = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    list.classList.toggle('is-open', open);
  };
  toggle.addEventListener('click', () => setNav(toggle.getAttribute('aria-expanded') !== 'true'));
  list.addEventListener('click', (e) => { if (e.target.closest('a')) setNav(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && list.classList.contains('is-open')) { setNav(false); toggle.focus(); }
  });

  // Tabbing out of the open menu closes it, so nothing is hidden behind it
  list.addEventListener('focusout', (e) => { if (e.relatedTarget && e.relatedTarget !== toggle && !list.contains(e.relatedTarget)) setNav(false); });

  // Copy buttons (e.g. contact email)
  $$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const words = (await copyText(b.dataset.copy)) ? 'Copied' : 'Press Ctrl+C';
    flash(b, words); say(words);
  }));

  // ---------- Private training schedule ----------
  // The live list comes from /api/week, the same one the Sunday email is written from.
  // Until booking is switched on, or if it can't be reached, the schedule in private-sessions.js shows instead.
  let pt = window.PRIVATE_SESSIONS;
  const ptGrid = $('[data-pt-grid]');
  // Training groups (see the Training groups panel). Old school-level names still work.
  const LEVELS = { yellow: 'Yellow · Learning · Gr. 3–5', red: 'Red · Growing · Gr. 6–8', black: 'Black · Perfecting · Gr. 9–12', all: 'All levels' };
  const ALIAS = { elementary: 'yellow', middle: 'red', high: 'black' };
  const lvl = (s) => ALIAS[s.level] || s.level;
  const dot = (key) => (key === 'all' ? '' : `<span class="lvl-dot lvl-${key}" aria-hidden="true"></span>`);
  if (pt && ptGrid) {
    // Dates: each day gets its date from weekStart (the Monday), e.g. "Monday" + "11/23"
    const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    const dateOf = (day) => {
      if (day.date) return new Date(`${day.date}T12:00:00`);
      const start = pt.weekStart ? new Date(`${pt.weekStart}T12:00:00`) : null;
      const i = DAYS.indexOf(String(day.day).toLowerCase());
      if (!start || i < 0) return null;
      const d = new Date(start); d.setDate(d.getDate() + i); return d;
    };
    const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
    // Days that have passed (Eastern time) come off the schedule. Without a weekStart nothing is hidden.
    const schoolToday = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const isOver = (d) => { const x = dateOf(d); return !!x && localISO(x) < schoolToday; };
    const mon = (d) => d.toLocaleDateString('en-US', { month: 'short' });
    const span = (a, b) => (localISO(a) === localISO(b) ? `${mon(a)} ${a.getDate()}` : `${mon(a)} ${a.getDate()} – ${mon(b) === mon(a) ? '' : mon(b) + ' '}${b.getDate()}`);
    const statusOf = (s) => {
      if (s.booked) return { cls: 'pill-booked', text: 'Booked' };
      if (s.asked) return { cls: 'pill-few', text: s.spots === 1 ? 'Last spot asked for' : `Last ${s.spots} asked for` };
      if (s.open) return { cls: 'pill-open', text: `${s.spots} spot${s.spots === 1 ? '' : 's'} open` };
      if (s.spots === 1) return { cls: 'pill-few', text: '1 spot left' };
      if (s.spots) return { cls: s.spots <= 2 ? 'pill-few' : 'pill-open', text: `${s.spots} spots left` };
      return { cls: 'pill-open', text: 'Open' };
    };
    // "Troy Hill Park or Blandair Park" -> two map links; a place still to come stays plain text
    const placeHTML = (loc) => (/tbd|to come/i.test(loc) ? esc(loc) : loc.split(/\s+or\s+/i).map((p) =>
      `<a href="${mapUrl(`${p}, Howard County, MD`)}" target="_blank" rel="noopener">${esc(p)}<span class="sr-only"> (opens map)</span></a>`).join(' or '));
    const PIN = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>';
    // More than one place in a day: every time says where it is, and the heading says to look
    const split = (d) => new Set(d.sessions.map((s) => s.location || d.location)).size > 1;
    const row = (d, di, s, si) => {
      const about = (s.about || '').replace(`This session is at ${s.location}.`, '').replace('Location to come for this one.', '').trim();
      const st = statusOf(s);
      const key = lvl(s);
      const name = s.label || LEVELS[key];
      const meta = [s.label && key !== 'all' ? LEVELS[key] : '', s.price || ''].filter(Boolean).join(' · ');
      let action = '';
      if (s.late) action = s.booked ? '' : '<a class="btn btn-line" href="sms:+19083387026">Text Laurie</a>'; // too close to book online
      else if ((s.booked || s.asked) && s.waitlist) action = `<button class="btn btn-line" type="button" data-req="${di}:${si}:w">Waitlist<span class="sr-only"> for ${esc(d.day)} ${esc(s.time)} ${esc(name)}</span></button>`;
      else if (!s.booked && !s.asked) action = `<button class="btn btn-line btn-line-red" type="button" data-req="${di}:${si}">${pt.booking ? 'Book' : 'Request'}<span class="sr-only"> ${esc(d.day)} ${esc(s.time)} ${esc(name)}</span></button>`;
      return `<li class="pt-session${s.booked ? ' is-booked' : ''}${about ? ' is-special' : ''}" data-level="${key}">
        <p class="pt-time">${esc(s.time)}</p>
        <div class="pt-info">
          <p class="pt-name">${dot(key)}${esc(name)}${s.tag ? ` <span class="tag tag-gold">${esc(s.tag)}</span>` : ''}</p>
          ${meta ? `<p class="pt-meta">${esc(meta)}</p>` : ''}
          ${split(d) ? `<p class="pt-loc">${PIN}<span>${placeHTML(s.location || d.location)}</span></p>` : ''}
          ${about ? `<p class="pt-about">${esc(about)}</p>` : ''}
        </div>
        <p class="pt-status"><span class="pill ${st.cls}">${st.text}</span></p>
        <div class="pt-action">${action}</div>
      </li>`;
    };
    let level = 'all';
    // One week at a time, Sunday to Saturday. Only weeks with something posted, and never one that's over
    const sundayOf = (d) => { const x = new Date(d); x.setDate(x.getDate() - x.getDay()); return x; };
    const weekOf = (d) => { const x = dateOf(d); return x ? localISO(sundayOf(x)) : ''; };
    const nowWeek = localISO(sundayOf(new Date(`${schoolToday}T12:00:00`)));
    const weeksUp = () => [...new Set(pt.days.filter((d) => !isOver(d)).map(weekOf))].sort();
    let shown = null;
    const draw = () => {
    const weeks = pt.live ? weeksUp() : [];
    if (!weeks.includes(shown)) shown = weeks[0] ?? null;
    if (!pt.live && !pt.weekOf && pt.weekStart) {
      const start = dateOf({ day: 'monday' });
      const end = new Date(start); end.setDate(end.getDate() + 6);
      pt.weekOf = span(start, end);
    }
    ptGrid.innerHTML = pt.days.map((d, di) => (isOver(d) || (pt.live && weekOf(d) !== shown) ? '' : `
      <article class="pt-day" data-pt-day="${dateOf(d) ? localISO(dateOf(d)) : ''}">
        <header>
          <h3>${esc(d.day)}${dateOf(d) ? ` <span class="pt-date">${md(dateOf(d))}</span>` : ''}</h3>
${d.location ? `<p class="pt-loc">${PIN}<span>${split(d) ? 'More than one place. Check each time.' : placeHTML(d.location)}</span></p>` : ''}
        </header>
        <div class="pt-body">
          <ul class="pt-list">${d.sessions.map((s, si) => row(d, di, s, si)).join('')}</ul>
          <p class="pt-empty" hidden>No sessions for this level this day.</p>
          ${d.note ? `<p class="pt-daynote">${esc(d.note)}</p>` : ''}
        </div>
      </article>`)).join('');
    const weekEl = $('[data-pt-week]');
    // The posted week is over: ask for this week's times instead of offering old ones
    const over = pt.days.every(isOver);
    $$('[data-pt-posted]').forEach((el) => { el.hidden = over; });
    $('[data-pt-ask]').hidden = !over;
    $('[data-pt-loading]').hidden = true;
    $('[data-pt-full]').hidden = !pt.full;
    if (pt.live && !over) {
      const start = new Date(`${shown}T12:00:00`), end = new Date(start); end.setDate(end.getDate() + 6);
      const soon = new Date(`${nowWeek}T12:00:00`); soon.setDate(soon.getDate() + 7);
      weekEl.textContent = span(start, end);
      $('#private-title').textContent = shown === nowWeek ? 'This week’s sessions' : shown === localISO(soon) ? 'Next week’s sessions' : `Sessions for ${span(start, end)}`;
    }
    else if (pt.weekOf) weekEl.textContent = `Week of ${pt.weekOf}`;
    weekEl.hidden = !weekEl.textContent;
    const at = weeks.indexOf(shown);
    $$('[data-pt-go]').forEach((b) => { const to = weeks[at + +b.dataset.ptGo]; b.hidden = !to || over; b.dataset.to = to || ''; });
    if (pt.live && !pt.booking) $('[data-pt-how]').textContent = pt.ask ? 'This list is live. Ask for a time and it’s held for you while Laurie answers.' : 'Laurie keeps this list up to date herself. Send a request and she’ll confirm by email or text before it’s booked.';
    if (pt.booking) $('[data-pt-how]').textContent = 'This list is live. Book a time and it’s held for you right away. Laurie confirms with the location and a calendar hold.' + (pt.line ? ` Rather text? Send a day and time, like “Tuesday 5pm”, to ${pt.line}. Message and data rates may apply. Reply STOP to end.` : '');
    applyLevel(level);
    };

    const levelChips = $$('[data-level]', $('#private .filters'));
    const applyLevel = (lvl) => {
      level = lvl;
      levelChips.forEach((c) => { const on = c.dataset.level === lvl; c.classList.toggle('is-active', on); c.setAttribute('aria-pressed', String(on)); });
      $$('[data-pt-day]', ptGrid).forEach((day) => {
        let shown = 0;
        $$('.pt-session', day).forEach((li) => {
          const ok = lvl === 'all' || li.dataset.level === lvl || li.dataset.level === 'all';
          li.hidden = !ok; if (ok) shown++;
        });
        const none = !$('.pt-session', day); // a day off: its note says so
        $('.pt-empty', day).hidden = none || shown > 0;
        day.classList.toggle('is-dim', !none && shown === 0);
      });
    };
    levelChips.forEach((c) => c.addEventListener('click', () => { applyLevel(c.dataset.level); const n = $$('.pt-session:not([hidden])', ptGrid).length; say(`${n} session${n === 1 ? '' : 's'} shown`); }));
    $$('[data-pt-go]').forEach((b) => b.addEventListener('click', () => {
      if (!b.dataset.to) return;
      shown = b.dataset.to; draw();
      const head = $('[data-pt-week]'); head.focus({ preventScroll: true });
      if (b.dataset.ptGoEnd !== undefined) head.scrollIntoView({ block: 'center' });
    }));

    // ---------- Request sheet: parents fill in details once, then send by text, email, Gmail or copy ----------
    const dlg = $('[data-book]');
    const form = $('[data-book-form]');
    const status = $('[data-book-status]');
    const phone = (pt.phone || '').replace(/[^\d+]/g, '');
    let current = null;
    let opener = null;

    const required = {
      'b-parent': (v) => v.trim().length > 0,
      'b-phone': (v) => v.replace(/\D/g, '').length >= 10,
      'b-keeper': (v) => v.trim().length > 0,
    };
    const check = (id) => {
      const input = $('#' + id);
      const ok = required[id](input.value);
      input.setAttribute('aria-invalid', String(!ok));
      if (ok) input.removeAttribute('aria-describedby'); else input.setAttribute('aria-describedby', id + '-err');
      $('#' + id + '-err').hidden = ok;
      return ok;
    };
    Object.keys(required).forEach((id) => $('#' + id).addEventListener('blur', (e) => { if (e.target.value) check(id); }));

    // Remember the parent's details on this device so repeat requests are quick
    const KEY = 'pks-booking';
    const FIELDS = ['parent', 'phone', 'keeper', 'age', 'grade', 'team'];
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      FIELDS.forEach((k) => { if (saved[k]) form.elements[k].value = saved[k]; });
    } catch { /* storage unavailable */ }

    const message = () => {
      const f = form.elements;
      const val = (k) => f[k].value.trim();
      const dd = dateOf(current.d);
      const what = `${current.d.day}${dd ? ` ${md(dd)}` : ''} ${current.s.time} – ${current.name}`;
      const body = [
        `Hi Laurie, I'd like to ${current.waitlist ? 'join the waitlist for' : 'book'} ${what}${pt.weekOf ? ` (week of ${pt.weekOf})` : ''}.`,
        '',
        `Parent: ${val('parent')}`,
        `Phone: ${val('phone')}`,
        `Keeper: ${val('keeper')}`,
        val('age') ? `Age: ${val('age')}` : null,
        val('grade') ? `Grade: ${val('grade')}` : null,
        val('team') ? `Team & level: ${val('team')}` : null,
        '',
        'Thanks!',
      ].filter((l) => l !== null).join('\n');
      return { subject: `${current.waitlist ? 'Waitlist' : 'Private session request'}: ${what}`, body };
    };

    const openSheet = (btn) => {
      const [di, si, w] = btn.dataset.req.split(':');
      const d = pt.days[+di];
      const s = d.sessions[+si];
      if (pt.booking || (pt.ask && s.id)) { window.PellsHold.open({ ask: !pt.booking, id: s.id, title: `${d.day} ${md(dateOf(d))} · ${s.time}`, sub: `${s.label || LEVELS[lvl(s)]} · ${s.location || d.location}`, waitlist: w === 'w', soon: s.soon }, btn); return; }
      current = { d, s, waitlist: w === 'w', name: s.label || LEVELS[lvl(s)] };
      opener = btn;
      $('[data-book-kind]').textContent = current.waitlist ? 'Join the waitlist' : 'Request a session';
      $('[data-book-title]').textContent = `${d.day}${dateOf(d) ? ` ${md(dateOf(d))}` : ''} · ${s.time}`;
      $('[data-book-sub]').textContent = `${current.name} · ${s.location || d.location}`;
      Object.keys(required).forEach((id) => { $('#' + id + '-err').hidden = true; $('#' + id).removeAttribute('aria-invalid'); });
      status.textContent = '';
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
      const first = Object.keys(required).find((id) => !$('#' + id).value) || 'b-parent';
      $('#' + first).focus();
    };
    const closeSheet = () => { if (dlg.open) dlg.close(); };
    dlg.addEventListener('close', () => { if (opener) opener.focus(); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeSheet(); }); // tap outside
    $('[data-book-close]').addEventListener('click', closeSheet);
    ptGrid.addEventListener('click', (e) => { const b = e.target.closest('[data-req]'); if (b) openSheet(b); });

    // On desktops (no texting), lead with email instead of text
    if (!window.matchMedia('(pointer: coarse)').matches) $('.sheet-actions').classList.add('is-desktop');

    $$('[data-send]', form).forEach((btn) => btn.addEventListener('click', async () => {
      const bad = Object.keys(required).filter((id) => !check(id));
      if (bad.length) { $('#' + bad[0]).focus(); return; }
      try {
        localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(FIELDS.map((k) => [k, form.elements[k].value]))));
      } catch { /* storage unavailable */ }
      const { subject, body } = message();
      const how = btn.dataset.send;
      if (how === 'copy') {
        const ok = await copyText(`To: ${pt.email}\nSubject: ${subject}\n\n${body}`);
        flash(btn, ok ? 'Copied ✓' : 'Copy failed');
        status.textContent = ok ? `Request copied. Paste it into a text to ${pt.phoneDisplay} or an email to ${pt.email}.` : '';
        return;
      }
      if (how === 'sms') window.location.href = `sms:${phone}?&body=${encodeURIComponent(body)}`;
      if (how === 'email') window.location.href = `mailto:${pt.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      if (how === 'gmail') window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(pt.email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
      status.textContent = 'Opening your app with the request filled in.';
    }));

    let last;
    const load = async (quiet) => {
      try {
        const r = await fetch('/api/week', { signal: AbortSignal.timeout(6000) });
        const text = r.ok && await r.text();
        if (quiet === true && (!text || text === last || busy())) return; // nothing new, or they're in the middle of something
        const week = text && JSON.parse(text);
        if (week && week.live) { last = text; pt = { ...pt, ...week, weekOf: '' }; }
      } catch { if (quiet === true) return; /* keep what we have */ }
      const at = ptGrid.contains(document.activeElement) && document.activeElement.dataset.req;
      draw();
      if (at) $(`[data-req="${at}"]`, ptGrid)?.focus({ preventScroll: true });
      if (pt.ask) window.PellsHold.mine($('[data-pt-mine]'));
    };
    // Someone took or gave back a spot: bring the list up to date
    document.addEventListener('pells:changed', load);
    const busy = () => !!document.querySelector('dialog[open]');
    document.addEventListener('visibilitychange', () => { if (!document.hidden && pt.live && !document.querySelector('dialog[open]')) load(); });
    // Left open on a screen, the list keeps up with Laurie by itself. It rests after ten minutes with nobody touching the page
    let touched = Date.now();
    ['pointerdown', 'scroll', 'keydown'].forEach((e) => window.addEventListener(e, () => { touched = Date.now(); }, { passive: true }));
    setInterval(() => { if (!document.hidden && pt.live && !busy() && Date.now() - touched < 600000) load(true); }, 4000);
    // A day in Laurie's email, like /#jan-4, opens that day. One that's gone opens the list and says so
    const toDay = () => {
      const m = window.location.hash.match(/^#([a-z]{3})-(\d{1,2})$/i), gone = $('[data-pt-gone]');
      if (!m || !pt.live) return false;
      const d = pt.days.find((x) => { const t = dateOf(x); return t && !isOver(x) && mon(t).toLowerCase() === m[1].toLowerCase() && t.getDate() === +m[2]; });
      gone.hidden = !!d;
      if (!d) { gone.textContent = 'That day isn’t on the schedule anymore. Here’s what is.'; draw(); gone.scrollIntoView({ behavior: 'instant', block: 'center' }); return true; }
      shown = weekOf(d); draw();
      const el = $(`[data-pt-day="${localISO(dateOf(d))}"]`, ptGrid);
      el.classList.add('is-picked'); el.scrollIntoView({ behavior: 'instant' });
      return true;
    };
    window.addEventListener('hashchange', toDay);
    load().then(() => {
      if (toDay()) return;
      // A button in the Sunday email lands here with the session it was for
      const want = new URLSearchParams(window.location.search).get('hold');
      if (!want) return;
      window.history.replaceState(null, '', `${window.location.pathname}#private`);
      $('#private').scrollIntoView({ behavior: 'instant' });
      const di = pt.booking || pt.ask ? pt.days.findIndex((d) => d.sessions.some((s) => s.id === want)) : -1;
      if (di >= 0) { shown = weekOf(pt.days[di]); draw(); }
      const btn = di >= 0 && $(`[data-req^="${di}:${pt.days[di].sessions.findIndex((s) => s.id === want)}"]`, ptGrid);
      if (btn) openSheet(btn);
      else { const gone = $('[data-pt-gone]'); gone.hidden = false; }
    });
  }

  // ---------- Camps ----------
  const chips = $$('.chip[data-filter]');
  const camps = $$('[data-camp-grid] .camp');
  const empty = $('[data-empty]');
  const isPast = (card) => card.dataset.end && card.dataset.end < today;
  const upcoming = camps.filter((c) => !isPast(c));
  if (!upcoming.length) {
    // Every camp has passed: swap the grid for a friendly holding message
    $('[data-camp-grid]').hidden = true;
    $('#camps .filters').hidden = true;
    empty.innerHTML = 'New camps are on the way. <a href="https://www.instagram.com/pellsgkschool/" target="_blank" rel="noopener">Follow @pellsgkschool</a> for dates, or <a href="#contact">ask us</a> what’s next.';
    empty.hidden = false;
  }
  const applyFilter = (f) => {
    chips.forEach((c) => {
      const on = c.dataset.filter === f;
      c.classList.toggle('is-active', on);
      c.setAttribute('aria-pressed', String(on));
    });
    let shown = 0;
    camps.forEach((card) => {
      const match = !isPast(card) && (f === 'all' || card.dataset.cat.split(' ').includes(f));
      card.hidden = !match;
      if (match) shown++;
    });
    if (upcoming.length) empty.hidden = shown > 0;
  };
  $$('[data-filter]').forEach((b) => b.addEventListener('click', () => { applyFilter(b.dataset.filter); const n = camps.filter((c) => !c.hidden).length; say(`${n} camp${n === 1 ? '' : 's'} shown`); }));
  applyFilter('all');

  // Camp details from each card: data-date, data-time "09:00-12:00", data-repeat "daily:2" | "weekly:SU:2027-03-14"
  // A weekly camp whose data-date falls on another day (Boot Camp opens on a Wednesday) gets that day as its own event,
  // at data-first-time when that day runs at another time. data-swap "2027-02-14:2027-02-13" moves one week to another day
  const REG = $('#camps .camp-foot a')?.href;
  const campInfo = (card) => {
    const [t1, t2] = card.dataset.time.split('-');
    const [f1, f2] = (card.dataset.firstTime || card.dataset.time).split('-');
    const rep = (card.dataset.repeat || '').split(':');
    let first = card.dataset.date;
    if (rep[0] === 'weekly') {
      const want = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(rep[1]);
      const d = new Date(`${first}T12:00:00`);
      while (d.getDay() !== want) d.setDate(d.getDate() + 1);
      first = localISO(d);
    }
    return { title: $('h3', card).textContent.trim(), first, start: card.dataset.date, end: card.dataset.end, t1, t2, f1, f2, rep, swap: (card.dataset.swap || '').split(':'), venue: card.dataset.venue, price: card.dataset.price, note: $('.camp-note', card)?.textContent.trim() || '' };
  };
  // Eastern time offset for a date (US DST: 2nd Sunday of March to 1st Sunday of November)
  const eastern = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    const nthSunday = (month, n) => { const x = new Date(y, month, 1); return 1 + ((7 - x.getDay()) % 7) + (n - 1) * 7; };
    const dst = (m > 3 && m < 11) || (m === 3 && d >= nthSunday(2, 2)) || (m === 11 && d < nthSunday(10, 1));
    return dst ? '-04:00' : '-05:00';
  };

  // Add to calendar: a small .ics file (Apple, Google and Outlook calendars)
  const ics = (c) => {
    const stamp = (d, t) => `${d.replace(/-/g, '')}T${t.replace(':', '')}00`;
    const text = (t) => t.replace(/[,;]/g, (ch) => `\\${ch}`);
    const event = (first, t1, t2, rrule, id = '') => [
      'BEGIN:VEVENT',
      `UID:${c.start}-${c.title.replace(/\W+/g, '-').toLowerCase()}${id}@pellskeeperschool.com`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
      `DTSTART;TZID=America/New_York:${stamp(first, t1)}`,
      `DTEND;TZID=America/New_York:${stamp(first, t2)}`,
      rrule,
      `SUMMARY:${text(`${c.title} – Pells Keeper School`)}`,
      `LOCATION:${text(c.venue)}`,
      `DESCRIPTION:${text(`${c.note} Register: ${REG}`)}`,
      'END:VEVENT',
    ];
    let rrule = '';
    if (c.rep[0] === 'daily') rrule = `RRULE:FREQ=DAILY;COUNT=${c.rep[1]}`;
    if (c.rep[0] === 'weekly') rrule = `RRULE:FREQ=WEEKLY;BYDAY=${c.rep[1]};UNTIL=${c.rep[2].replace(/-/g, '')}T235959Z`;
    if (rrule && c.swap[1]) rrule += `\r\nEXDATE;TZID=America/New_York:${stamp(c.swap[0], c.t1)}`;
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pells Keeper School//Camps//EN', 'CALSCALE:GREGORIAN',
      ...(c.first !== c.start ? event(c.start, c.f1, c.f2, '', '-first') : []),
      ...event(c.first, c.t1, c.t2, rrule),
      ...(c.swap[1] ? event(c.swap[1], c.t1, c.t2, '', '-swap') : []),
      'END:VCALENDAR',
    ].filter(Boolean).join('\r\n');
  };
  camps.forEach((card) => {
    const btn = $('[data-cal]', card);
    if (!btn || !card.dataset.date) return;
    btn.addEventListener('click', () => {
      const c = campInfo(card);
      const url = URL.createObjectURL(new Blob([ics(c)], { type: 'text/calendar' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `${c.title.replace(/\W+/g, '-')}.ics` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  });

  // Google: publish upcoming camps as Events (structured data)
  if (upcoming.length) {
    const events = upcoming.map((card) => {
      const c = campInfo(card);
      const [vName, ...rest] = c.venue.split(', ');
      return {
        '@type': 'Event',
        name: `${c.title} – Pells Keeper School`,
        description: `Goalkeeper training camp. ${c.note}`.trim(),
        startDate: `${c.start}T${c.f1}:00${eastern(c.start)}`,
        endDate: `${c.end}T${c.t2}:00${eastern(c.end)}`,
        eventStatus: 'https://schema.org/EventScheduled',
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        location: {
          '@type': 'Place',
          name: vName,
          address: { '@type': 'PostalAddress', ...(rest.length > 2 && { streetAddress: rest[0] }), addressLocality: rest[rest.length - 2], addressRegion: 'MD', addressCountry: 'US' },
        },
        image: 'https://pellskeeperschool.com/assets/img/og-image.jpg',
        organizer: { '@id': 'https://pellskeeperschool.com/#school' },
        offers: { '@type': 'Offer', price: c.price, priceCurrency: 'USD', url: REG, availability: 'https://schema.org/InStock' },
      };
    });
    const tag = document.createElement('script');
    tag.type = 'application/ld+json';
    tag.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': events });
    document.head.append(tag);
  }

  // ---------- Career timeline: collapse older entries behind a toggle ----------
  const tlBtn = $('[data-tl-toggle]');
  if (tlBtn) {
    const wrap = tlBtn.closest('.tl-wrap');
    const more = $$('.tl-item.is-more', wrap);
    const label = $('[data-tl-label]', tlBtn);
    const closedText = label.textContent;
    const setOpen = (open) => {
      tlBtn.setAttribute('aria-expanded', String(open));
      wrap.classList.toggle('is-collapsed', !open);
      more.forEach((li) => {
        li.classList.toggle('is-hidden', !open);
        li.classList.toggle('is-revealed', open);
      });
      label.textContent = open ? 'Show less' : closedText;
    };
    tlBtn.hidden = false;
    setOpen(false);
    tlBtn.addEventListener('click', () => {
      const open = tlBtn.getAttribute('aria-expanded') !== 'true';
      setOpen(open);
      if (!open) wrap.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    });
  }

  // Active nav link
  const links = $$('.nav-list a[href^="#"]:not(.btn)');
  const sections = links.map((a) => $(a.getAttribute('href'))).filter(Boolean);
  const spy = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      links.forEach((a) => {
        if (a.getAttribute('href') === '#' + en.target.id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  sections.forEach((s) => spy.observe(s));

  // Reveal on scroll
  const revealEls = $$('.section-head, .camp, .pt-day, .skills li, .coach > *, .career-head, .quote, .faq details, .contact > *');
  if (!reduce && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px' });
    revealEls.forEach((el, i) => {
      el.classList.add('reveal');
      el.style.transitionDelay = `${(i % 3) * 60}ms`;
      io.observe(el);
    });
  }

  $('[data-year]').textContent = new Date().getFullYear();
})();
