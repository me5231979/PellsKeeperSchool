// Preview only. Pretend phones and an inbox, so the whole thing can be tried without sending anything.
//   /phones                      everything side by side
//   /phones?phone=+1410…&name=…  one phone, full screen
//   /phones?mail=ID              one email, full screen
//   /phones?stage=/coach&offline a page that loses its signal after four seconds
//   /phones?stage=/coach         any page at phone size, turned on its side and enlarged for pictures. Two or more stand side by side, and &trim leaves only the sessions on the home page
import { $, esc, main, api, show, broken, phone } from './kit.js';

const ask = new URLSearchParams(window.location.search);
const solo = ask.has('phone') || ask.has('mail');
// Links to this preview are shown with the address the site will have; they still open the preview
const linked = (t) => esc(t).replace(/https?:\/\/[^\s]+/g, (u) => `<a href="${u}">${u.replace(location.origin, 'pellskeeperschool.com').replace(/^https?:\/\//, '').replace(/([#?]).*$/, '$1…')}</a>`);
const talk = (d, num, name, coach) => {
  const list = [...d.out.filter((m) => m.channel === 'text' && m.to_addr === num && m.status === 'standin').map((m) => ({ at: +new Date(m.created_at), id: m.id, body: m.body_text, in: true })), ...d.in.filter((m) => m.phone === num).map((m) => ({ at: +new Date(m.at), id: 0, body: m.body }))].sort((a, b) => a.at - b.at || a.id - b.id);
  return `<section class="talk"><header>Pells Booking<small>${esc(solo ? d.line : `${name}’s phone, ${phone(num)}`)}</small></header>
    <div class="talk-list">${list.map((m) => `<p class="bubble bubble-${m.in ? 'in' : 'out'}">${linked(m.body || '')}</p>`).join('')}</div>
    <form data-from="${esc(num)}"><textarea name="body" rows="1" aria-label="Text message as ${esc(name)}" placeholder="Text message" autocomplete="off"></textarea><button class="btn btn-dark btn-sm">Send</button></form></section>`;
};
let who = [];
const draw = async () => {
  const d = await api('standin');
  if (ask.has('mail')) {
    const m = d.out.find((x) => String(x.id) === ask.get('mail'));
    document.body.classList.add('is-solo');
    main.innerHTML = `<div class="mail-head"><h1>${esc(m.subject)}</h1><p><strong>Pells Keeper School</strong><br>to ${esc(ask.get('to') || 'me')}${m.calendar_method ? ' · session.ics' : ''}</p></div><div data-mail></div>`;
    $('[data-mail]').append(...new DOMParser().parseFromString(m.body_html, 'text/html').body.childNodes);
    return;
  }
  if (ask.has('phone')) {
    const num = ask.get('phone') === 'laurie' ? d.coach : ask.get('phone').replace(/^\s/, '+');
    document.body.classList.add('is-solo');
    main.innerHTML = talk(d, num, 'me');
    const l = $('.talk-list'); l.scrollTop = l.scrollHeight;
    return;
  }
  who = [...new Set([...d.in.map((m) => m.phone), ...d.out.filter((m) => m.channel === 'text').map((m) => m.to_addr), '+14105550111'])].filter((p) => p !== d.coach);
  main.classList.add('phones');
  show(`<h1>Pretend phones</h1><p>Text as Laurie or as a family. Nothing here is really sent. <button class="link" data-tick>Run the half-hour clock now</button></p>
    <div class="phone-grid">${talk(d, d.coach, 'Laurie')}${who.slice(0, 5).map((p, i) => talk(d, p, `Family ${i + 1}`)).join('')}</div>
    <section class="card"><h2>Inbox</h2><ul class="mail-list">${d.out.filter((m) => m.channel === 'email').map((m) => `<li><a href="/phones?mail=${m.id}"><strong>${esc(m.subject)}</strong><br><span class="muted">to ${esc(m.to_addr)}${m.calendar_method ? `, calendar ${m.calendar_method.toLowerCase()}` : ''}, ${esc(m.status === 'standin' ? 'would have been sent' : m.status)}</span></a></li>`).join('') || '<li>Nothing yet.</li>'}</ul></section>`);
  document.querySelectorAll('.talk-list').forEach((l) => { l.scrollTop = l.scrollHeight; });
};
main.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = e.target.elements.body.value.trim();
  if (!text) return;
  $('button', e.target).disabled = true;
  try { await api('standin', { from: e.target.dataset.from, body: text }); await draw(); } catch (x) { broken(x, draw); }
});
main.addEventListener('click', async (e) => { if (e.target.closest('[data-tick]')) { await api('standin', { tick: true }); await draw(); } });

try {
  await (ask.has('stage') ? (async () => {
    await api('standin'); // only exists on the preview
    const paths = ask.getAll('stage').filter((p) => /^\/(?!\/)/.test(p));
    const w = 390, h = +ask.get('h') || (paths.length > 1 ? 844 : 755);
    const k = paths.length > 1 ? Math.min(window.innerHeight / h, window.innerWidth / (paths.length * (w + 12))) : Math.min(window.innerWidth / h, window.innerHeight / w);
    document.body.innerHTML = '<div class="stage"></div>';
    paths.forEach((path, i) => {
      const f = Object.assign(document.createElement('iframe'), { title: `Phone ${i + 1}`, src: path });
      Object.assign(f.style, { width: `${w}px`, height: `${h}px`, transform: paths.length > 1 ? `translate(${i * (w + 12) * k}px, 0) scale(${k})` : `translate(0, ${w * k}px) rotate(-90deg) scale(${k})` });
      f.addEventListener('load', () => {
        const css = document.createElement('style');
        css.textContent = `* { scrollbar-width: none; } [data-preview] { display: none; }${ask.has('trim') && /^\/([?#]|$)/.test(path) ? ' main > section:not(#private), main > div:not(#private), .footer, .tg, .hero, .strip { display: none !important; }' : ''}`; // phones don't show scrollbars
        f.contentDocument.head.append(css);
        if (ask.has('offline')) setTimeout(() => { f.contentWindow.fetch = () => Promise.reject(new TypeError('offline')); f.contentWindow.dispatchEvent(new Event('offline')); f.contentDocument.body.classList.add('is-offline'); }, 4000); // no signal, once the page is up
      });
      $('.stage').append(f);
    });
  })() : draw());
} catch (x) { broken(x, draw); }
