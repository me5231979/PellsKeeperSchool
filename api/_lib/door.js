// Who may open Laurie's page. There is no password: a link signs a phone in, and that phone stays signed in until it's switched off.
import { createHash, randomBytes } from 'node:crypto';
import { q, tx } from './db.js';
import { Say, newId, siteUrl } from './http.js';
import { clock, HOUR } from './time.js';

const COOKIE = 'pks_coach';
const secret = () => randomBytes(24).toString('base64url');
export const scramble = (key) => createHash('sha256').update(String(key ?? '').slice(0, 200)).digest('base64url');
const cookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${siteUrl().startsWith('https') ? '; Secure' : ''}`;
export const stay = (value) => cookie(value, 400 * 24 * 3600);
export const leave = () => cookie('', 0);
const mine = (request) => (request.headers.get('cookie') || '').match(/(?:^|;\s*)pks_coach=([\w-]{20,})/)?.[1];

// Good for a week until someone opens it, then for one more day. An iPhone keeps Safari and a home-screen icon
// apart, so the same link has to work once in each
const AFTER_OPEN = 24 * HOUR;
export async function makeLink(role, name, { hours = 7 * 24, uses = 6 } = {}) {
  const key = secret(), id = newId(), now = clock.now();
  await q('insert into setups (id, h, role, name, until, uses, made_at) values ($1,$2,$3,$4,$5,$6,$7)', [id, scramble(key), role, name, new Date(+now + hours * HOUR), uses, now]);
  return { id, url: `${siteUrl()}/coach?setup=${key}` };
}
export const enter = (key) => tx(async (sql) => {
  const now = clock.now();
  const [s] = await sql('select * from setups where h=$1 and until > $2 and uses > 0 for update', [scramble(key), now]);
  if (!s) throw new Say(401, 'signin', 'That link has been used or has run out.');
  const until = s.opened_at ? s.until : new Date(Math.min(+s.until, +now + AFTER_OPEN));
  await sql('update setups set uses=uses-1, opened_at=coalesce(opened_at,$2), until=$3 where id=$1', [s.id, now, until]);
  const value = secret();
  await sql('insert into devices (h, setup_id, made_at, seen_at) values ($1,$2,$3,$3)', [scramble(value), s.id, now]);
  return value;
});
export async function who(request) {
  const value = mine(request);
  const [d] = value ? await q('select d.h, d.seen_at, s.id, s.role, s.name from devices d join setups s on s.id=d.setup_id where d.h=$1 and d.off_at is null', [scramble(value)]) : [];
  if (!d) throw new Say(401, 'signin', 'Open your private link on this phone to sign in.');
  const now = clock.now();
  if (+now - +d.seen_at > HOUR) await q('update devices set seen_at=$2 where h=$1', [d.h, now]);
  return { ...d, value };
}
export const signOut = (d) => q('update devices set off_at=$2 where h=$1', [d.h, clock.now()]);

// ---------- The owner's list of phones ----------
export const phones = async () => (await q(`select s.id, s.name, s.role, s.until, s.opened_at, count(d.*) filter (where d.off_at is null)::int on_now, max(d.seen_at) filter (where d.off_at is null) seen
  from setups s left join devices d on d.setup_id=s.id group by s.id order by s.made_at desc`, []))
  .filter((s) => s.on_now || +s.until > +clock.now());
export const switchOff = (id) => tx(async (sql) => {
  const now = clock.now();
  await sql('update setups set until=$2 where id=$1 and until > $2', [id, now]);
  await sql('update devices set off_at=$2 where setup_id=$1 and off_at is null', [id, now]);
});
