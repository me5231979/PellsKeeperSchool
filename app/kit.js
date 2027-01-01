// Shared by the booking pages
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const main = $('[data-main]');
export const LEVEL = { yellow: 'Yellow group', red: 'Red group', black: 'Black group', all: 'All levels' };
export const phone = (p) => String(p || '').replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
export const newIdem = () => crypto.randomUUID();
export const facts = (rows) => `<dl class="facts">${rows.filter((r) => r[1]).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;

export async function api(path, data, { method = data ? 'POST' : 'GET' } = {}) {
  let r;
  try {
    r = await fetch(`/api/${path}`, { method, headers: data && { 'content-type': 'application/json' }, body: data && JSON.stringify(data), signal: AbortSignal.timeout(25000) });
  } catch { throw Object.assign(new Error('That didn’t get through. Check your connection and try again. Pressing twice does no harm.'), { code: 'offline' }); }
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(out.message || 'Something went wrong. Try again in a minute.'), { code: out.error, field: out.field, status: r.status });
  return out;
}
// Runs one press at a time, with the button showing that it's working
export async function press(btn, work, busy = 'One second…') {
  if (btn.disabled) return;
  const was = btn.textContent, here = document.activeElement === btn;
  if (here) held = keyOf(btn); // a button that's switched off loses focus, so remember it
  btn.disabled = true; btn.textContent = busy;
  try { return await work(); } finally { btn.disabled = false; btn.textContent = was; held = null; if (here && btn.isConnected && nowhere()) btn.focus({ preventScroll: true }); }
}
// Says something to a screen reader. The spots are on the page from the start, because one that's new is often missed
const spot = (role) => { const p = document.createElement('p'); p.className = 'sr-only'; p.setAttribute('role', role); document.body.append(p); return p; };
const polite = spot('status'), loud = spot('alert');
export const say = (text, bad) => { const el = $('dialog[open] [data-sheetsay]') || (bad ? loud : polite); el.textContent = ''; setTimeout(() => { el.textContent = text; }, 60); };
// The page is drawn again after every change. Whoever was on a button stays on it. On a new screen, focus goes to its heading
let held = null;
const nowhere = () => !document.activeElement || document.activeElement === document.body;
const keyOf = (el) => {
  if (!el || !main.contains(el)) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const own = [...el.attributes].filter((a) => a.name.startsWith('data-') && !['data-sure', 'data-was'].includes(a.name));
  return own.length ? el.tagName.toLowerCase() + own.map((a) => (a.value ? `[${a.name}="${CSS.escape(a.value)}"]` : `[${a.name}]`)).join('') : null;
};
export const show = (html) => {
  const key = nowhere() ? held : keyOf(document.activeElement), away = !nowhere() && !main.contains(document.activeElement), before = $('h1', main)?.textContent;
  main.innerHTML = html;
  const h = $('h1', main);
  if (!h) return;
  h.tabIndex = -1; h.style.outline = 'none';
  document.title = `${h.textContent.trim()} — Pells Keeper School`;
  const back = before && key && $(`${key}:not([disabled])`, main);
  if (back) { back.focus({ preventScroll: true }); if (before !== h.textContent) say(h.textContent); } else if (!away) h.focus({ preventScroll: true });
};
export const broken = (e, again) => {
  show(`<h1>${e.code === 'badlink' || e.code === 'gone' ? 'This link is done' : 'That didn’t load'}</h1><div class="card"><p>${esc(e.message)}</p><div class="row">${again && !['badlink', 'gone'].includes(e.code) ? '<button class="btn btn-red" data-again>Try again</button>' : '<a class="btn btn-red" href="/#private">See open times</a>'}<a class="btn btn-ghost-dark" href="sms:+19083387026">Text Laurie</a></div></div>`);
  const b = $('[data-again]'); if (b) b.addEventListener('click', again);
};
