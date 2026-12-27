import { readFile } from 'node:fs/promises';
process.env.DATABASE_URL ||= 'postgres://postgres@localhost:5499/pells_test';
Object.assign(process.env, {
  BOOKING_SECRET: 'test-secret-test-secret-test-secret', COACH_KEY: 'test-coach-key-test-coach-key-test-key', CRON_SECRET: 'test-cron-secret-test',
  VERCEL_ENV: 'development', STANDIN: '1', COACH_PHONE: '+14105550100', COACH_EMAIL: 'coach@example.com', SITE_URL: 'http://localhost:3999', MAIL_MODE: 'standin', TEXT_MODE: 'standin',
});
const { q } = await import('../api/_lib/db.js');
const { clock, eastern } = await import('../api/_lib/time.js');
export { q, eastern };
export const at = (iso, hhmm) => { const d = eastern(iso, hhmm); clock.now = () => new Date(d); return d; };
export const fresh = async () => {
  if (!/_test|_demo/.test(process.env.DATABASE_URL)) throw new Error('Not a test database');
  await q('drop schema public cascade'); await q('create schema public');
  await q(await readFile(new URL('../api/_lib/schema.sql', import.meta.url), 'utf8'));
};
let n = 0;
export const parent = (over = {}) => ({ parent: 'Dana Reed', phone: '410-555-0123', email: `dana${++n}@example.com`, keeper: 'Maya', grade: '7', idem: `test-key-${String(++n).padStart(12, '0')}`, ...over });
export const mails = (kind, channel = 'email') => q('select * from outbox where kind=$1 and channel=$2 order by id', [kind, channel]);
export const texts = async (to) => (await q("select body_text from outbox where channel='text' and to_addr=$1 order by id", [to])).map((r) => r.body_text);
// A family Laurie already knows books in one step. (Stopped, so they don't get the Sunday email in tests that count it)
export const hold = async (p) => {
  const core = await import('../api/_lib/core.js');
  if (typeof p.email === 'string') await q("insert into families (email, added_by, added_at, unsub_at) values (lower($1),'laurie',now(),now()) on conflict do nothing", [p.email]);
  return core.hold(p);
};
// The way into Laurie's page: ask for a link, open it, press the button
export const newLink = async (post) => { await post('coach', { action: 'sendlink' }); return (await q("select body_text from outbox where kind='link' order by id desc limit 1"))[0].body_text.match(/coach#([\w-]+)/)[1]; };
