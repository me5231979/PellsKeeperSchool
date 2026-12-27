import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Something the person can act on. Anything else that goes wrong becomes a plain "try again" with an id for the logs.
export class Say extends Error {
  constructor(status, code, message, extra) { super(message); Object.assign(this, { status, code, extra }); }
}

const secret = () => {
  const s = process.env.BOOKING_SECRET || '';
  if (s.length < 32) throw new Error('BOOKING_SECRET is missing or too short');
  return s;
};
export const newId = () => randomBytes(9).toString('base64url');
export const mac = (text) => createHmac('sha256', secret()).update(text).digest('base64url').slice(0, 20);
export const same = (a, b) => {
  const h = (x) => createHash('sha256').update(String(x)).digest();
  return timingSafeEqual(h(a), h(b));
};
// A link is the booking's id plus a signature only this server can make. Each purpose signs differently,
// so a parent's link can never be turned into Laurie's.
export const token = (purpose, id) => `${id}.${mac(`${purpose}:${id}`)}`;
export const readToken = (purpose, t) => {
  const [id, sig] = String(t || '').split('.');
  if (!id || !sig || id.length > 400 || !same(sig, mac(`${purpose}:${id}`))) throw new Say(404, 'badlink', 'This link doesn’t work anymore.');
  return id;
};

export const siteUrl = () => process.env.SITE_URL
  || (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
  || (process.env.VERCEL_BRANCH_URL && `https://${process.env.VERCEL_BRANCH_URL}`)
  || 'http://localhost:3000';

export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});

export const handle = (work, { anyOrigin = false } = {}) => async (request) => {
  try {
    if (request.method === 'POST' && !anyOrigin) {
      const origin = request.headers.get('origin');
      if (!origin || new URL(origin).host !== request.headers.get('host')) throw new Say(403, 'origin', 'Open this from the Pells site.');
    }
    return await work(request);
  } catch (e) {
    if (e instanceof Say) return json({ error: e.code, message: e.message, ...e.extra }, e.status);
    const id = randomBytes(4).toString('hex');
    // The error's own text can hold what a parent typed, so only its kind and place go in the log
    console.error(JSON.stringify({ id, path: new URL(request.url).pathname, kind: e.code || e.name, at: String(e.stack).split('\n').find((l) => l.includes('/api/'))?.trim() }));
    return json({ error: 'broken', message: 'Something went wrong on our side. Nothing was changed. Try again in a minute, or text Laurie at (908) 338-7026.', id }, 500);
  }
};

export async function body(request, max = 20_000) {
  if (+(request.headers.get('content-length') || 0) > max) throw new Say(413, 'big', 'That’s too much text.');
  const text = await request.text();
  if (text.length > max) throw new Say(413, 'big', 'That’s too much text.');
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* falls through */ }
  throw new Say(400, 'shape', 'Something in that didn’t come through. Reload the page and try again.');
}

export const ipKey = (request) => mac(`ip:${request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'none'}`).slice(0, 16);
