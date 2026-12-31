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
  const was = btn.textContent;
  btn.disabled = true; btn.textContent = busy;
  try { return await work(); } finally { btn.disabled = false; btn.textContent = was; }
}
export const show = (html) => { main.innerHTML = html; const h = $('h1', main); if (h) { h.tabIndex = -1; h.style.outline = 'none'; h.focus({ preventScroll: true }); } };
export const broken = (e, again) => {
  show(`<h1>${e.code === 'badlink' || e.code === 'gone' ? 'This link is done' : 'That didn’t load'}</h1><div class="card"><p>${esc(e.message)}</p><div class="row">${again && !['badlink', 'gone'].includes(e.code) ? '<button class="btn btn-red" data-again>Try again</button>' : '<a class="btn btn-red" href="/#private">See open times</a>'}<a class="btn btn-ghost-dark" href="sms:+19083387026">Text Laurie</a></div></div>`);
  const b = $('[data-again]'); if (b) b.addEventListener('click', again);
};
