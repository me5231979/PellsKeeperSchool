// Alerts on Laurie's phone (web push), with nothing but Node. The words on a lock screen never name a family or a keeper.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { q } from './db.js';
import { Say, siteUrl } from './http.js';
import { clock } from './time.js';

const b64 = (x) => Buffer.from(x).toString('base64url');
const hkdf = (ikm, salt, info, n) => Buffer.from(hkdfSync('sha256', ikm, salt, info, n));

// The site's own key pair comes out of BOOKING_SECRET, so there is no extra setting to lose. A new secret means phones turn alerts on again
let pair;
const keys = () => pair ??= (() => {
  const secret = process.env.BOOKING_SECRET || '';
  if (secret.length < 32) throw new Error('BOOKING_SECRET is missing or too short');
  const d = hkdf(secret, 'pells-push', 'vapid-v1', 32), e = createECDH('prime256v1');
  e.setPrivateKey(d);
  const pub = e.getPublicKey();
  return { pub, key: createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(d), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } }) };
})();
export const publicKey = () => b64(keys().pub);

// RFC 8291: only the phone that asked can read it, not the company that carries it
export function seal(text, p256dh, auth, { salt = randomBytes(16), own } = {}) {
  const e = createECDH('prime256v1');
  if (own) e.setPrivateKey(own); else e.generateKeys();
  const theirs = Buffer.from(p256dh, 'base64url'), ours = e.getPublicKey();
  const ikm = hkdf(e.computeSecret(theirs), Buffer.from(auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32);
  const c = createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const size = Buffer.alloc(5); size.writeUInt32BE(4096); size[4] = ours.length;
  return Buffer.concat([salt, size, ours, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
}
export function pass(endpoint, now = Date.now()) {
  const head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), site = siteUrl();
  const claim = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: site.startsWith('https') ? site : 'https://pellskeeperschool.vercel.app' }));
  return `vapid t=${head}.${claim}.${sign('sha256', Buffer.from(`${head}.${claim}`), { key: keys().key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${publicKey()}`;
}

// Only the real alert services, so this can't be pointed at anything else
const CARRIERS = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
export async function keep(device, sub) {
  const endpoint = String(sub?.endpoint || ''), p = String(sub?.keys?.p256dh || ''), a = String(sub?.keys?.auth || '');
  if (endpoint.length > 1_000 || !CARRIERS.test(endpoint) || Buffer.from(p, 'base64url').length !== 65 || Buffer.from(a, 'base64url').length !== 16) throw new Say(400, 'shape', 'This phone’s alerts didn’t turn on. Try again.');
  await q('insert into pushes (endpoint, p256dh, auth, device, made_at) values ($1,$2,$3,$4,$5) on conflict (endpoint) do update set p256dh=$2, auth=$3, device=$4', [endpoint, p, a, device, clock.now()]);
}
export const isOn = async (device) => (await q('select 1 from pushes where device=$1 limit 1', [device])).length > 0;

async function deliver(to, note, get) {
  for (let i = 0; i < 2; i++) {
    let status = 0;
    try {
      const r = await get(to.endpoint, {
        method: 'POST', signal: AbortSignal.timeout(4_000), redirect: 'error', body: seal(JSON.stringify(note), to.p256dh, to.auth),
        headers: { authorization: pass(to.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(24 * 3600), urgency: 'high' },
      });
      status = r.status;
    } catch { /* a slow or broken line gets one more go */ }
    if (status >= 200 && status < 300) { await q('update pushes set ok_at=$2 where endpoint=$1', [to.endpoint, clock.now()]); return true; }
    if (status === 404 || status === 410) { await q('delete from pushes where endpoint=$1', [to.endpoint]); return false; } // the phone turned them off
    if (status && status < 500 && status !== 429) { console.error(JSON.stringify({ push: status })); return false; }
  }
  console.error(JSON.stringify({ push: 'no answer' }));
  return false;
}
// To every phone with alerts on, or just one. Returns how many got it. It never stops the request it's about
export async function alert(note, { device, get = fetch } = {}) {
  try {
    const list = await q('select p.* from pushes p join devices d on d.h=p.device where d.off_at is null and ($1::text is null or p.device=$1)', [device ?? null]);
    return (await Promise.all(list.map((to) => deliver(to, note, get)))).filter(Boolean).length;
  } catch (e) { console.error(JSON.stringify({ push: e.code || e.name })); return 0; }
}
