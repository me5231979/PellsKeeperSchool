// The doors: what each address lets in, over real HTTP
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { q, at, fresh, parent, newLink } from './setup.js';
import { start } from './serve.js';
import { token } from '../api/_lib/http.js';
import { closeDb } from '../api/_lib/db.js';

const HOME = 'http://localhost:3999';
let server;
const post = (path, data, headers = {}) => fetch(`${HOME}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: HOME, ...headers }, body: typeof data === 'string' ? data : JSON.stringify(data) });
const said = async (r) => ({ status: r.status, ...(await r.json()) });
let cookie = '';
const coach = (data) => post('coach', data, { cookie });
before(async () => { await fresh(); at('2027-01-04', '12:00'); server = await start(3999); });
after(async () => { server.close(); await closeDb(); });

test('Laurie’s page is shut without the link, and the link opens it', async () => {
  assert.equal((await fetch(`${HOME}/api/coach`)).status, 401);
  for (const a of ['read', 'post', 'answer', 'add', 'slot', 'send', 'families', 'settings', 'dismiss', 'skip']) assert.equal((await post('coach', { action: a })).status, 401, a);
  assert.equal((await post('coach', { action: 'read' }, { cookie: 'pks_coach=made-up' })).status, 401);
  assert.equal((await post('coach', { action: 'signin', key: 'wrong' })).status, 401);
  assert.equal((await post('coach', { action: 'signin', key: process.env.COACH_KEY })).status, 401); // the secret itself is never a way in
  const old = await newLink(post); at('2027-01-04', '12:31');
  assert.equal((await post('coach', { action: 'signin', key: old })).status, 401); // half an hour is up
  const key = await newLink(post);
  assert.ok(!JSON.stringify(await q('select * from signins')).includes(key), 'only a scrambled copy is kept');
  const both = await Promise.all([post('coach', { action: 'signin', key }), post('coach', { action: 'signin', key })]);
  assert.deepEqual(both.map((x) => x.status).sort(), [200, 401]); // a link works once, even pressed twice at the same moment
  const r = both.find((x) => x.status === 200);
  at('2027-01-04', '12:00');
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  assert.ok(!r.headers.get('set-cookie').includes(process.env.COACH_KEY));
  cookie = r.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${HOME}/api/coach`, { headers: { cookie } })).status, 200);
});

test('another site can’t post here, and junk gets a plain answer', async () => {
  assert.equal((await post('hold', parent(), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${HOME}/api/hold`, { method: 'POST', body: '{}' })).status, 403);
  for (const junk of ['', '[]', 'null', '{', '"x"', '7']) assert.equal((await post('hold', junk)).status, 400, junk);
  assert.equal((await post('hold', { ...parent(), keeper: 'x'.repeat(5000) })).status, 413);
});

test('the whole way round: post, two families on one spot, accept, calendar, cancel', async () => {
  const read = await (await coach({ action: 'read', text: 'Tuesday\n5pm HS room for 1' })).json();
  assert.equal(read.sessions.length, 1);
  assert.equal((await coach({ action: 'post', sessions: read.sessions })).status, 200);
  const week = await (await fetch(`${HOME}/api/week`)).json();
  const slot = week.days[0].sessions[0].id;
  assert.ok(!JSON.stringify(week).includes('keeper'), 'the public list has nobody’s name');

  const both = await Promise.all([post('hold', parent({ slot, keeper: 'Maya' })), post('hold', parent({ slot, keeper: 'Zoe', phone: '410-555-0124' }))]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  // The answer never carries the way in to the booking. That only goes to the inbox
  assert.deepEqual(await both.find((r) => r.status === 200).json(), { status: 'held' });
  const [mail] = await q("select body_text from outbox where kind='check'");
  const mine = mail.body_text.match(/booking#(\S+)/)[1];
  assert.equal((await (await post('booking', { t: mine })).json()).check, true); // looking keeps nothing
  assert.equal((await (await post('booking', { t: mine, action: 'take' })).json()).status, 'held');
  const [b] = await q("select * from bookings where status='held'");

  // A parent's link can't answer for Laurie, and a guess gets nowhere
  assert.equal((await post('booking', { t: mine, as: 'coach', action: 'accept' })).status, 404);
  assert.equal((await post('booking', { t: `${b.id}.${'A'.repeat(20)}` })).status, 404);
  for (const t of [undefined, null, 7, {}, [], '..', '.', 'a.b.c']) assert.equal((await post('booking', { t })).status, 404);

  const yes = token('coach', b.id);
  assert.equal((await said(await post('booking', { t: yes, as: 'coach' }))).status, 'held'); // only looking
  assert.equal((await q('select status from bookings where id=$1', [b.id]))[0].status, 'held');
  assert.equal((await fetch(`${HOME}/api/booking?t=${yes}`)).status, 404); // a scanner following links does nothing
  assert.equal((await said(await post('booking', { t: yes, as: 'coach', action: 'accept' }))).error, 'place');
  const ok = await (await post('booking', { t: yes, as: 'coach', action: 'accept', place: 'Troy Park' })).json();
  assert.equal(ok.status, 'confirmed');

  const see = await (await post('booking', { t: mine })).json();
  assert.equal(see.place, 'Troy Park');
  assert.match(see.google, /^https:\/\/calendar\.google\.com\/calendar\/render\?.*dates=20270105T220000Z%2F20270105T230000Z/);
  assert.ok(!('phone' in see) && !('parent' in see));
  const cal = await fetch(HOME + see.ics);
  assert.match(cal.headers.get('content-type'), /text\/calendar/);
  assert.match(await cal.text(), /DTSTART:20270105T220000Z[\s\S]*LOCATION:Troy Park/);

  assert.equal((await (await post('booking', { t: mine, action: 'cancel' })).json()).status, 'cancelled');
  assert.equal((await fetch(HOME + see.ics)).status, 409);
  assert.equal((await (await fetch(`${HOME}/api/week`)).json()).days[0].sessions[0].spots, 1);
});

test('the clock and the pretend phones are shut to strangers', async () => {
  assert.equal((await fetch(`${HOME}/api/cron`)).status, 401);
  assert.equal((await fetch(`${HOME}/api/cron`, { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await fetch(`${HOME}/api/cron`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } })).status, 200);
  for (const [k, v] of [['MAIL_MODE', 'live'], ['TEXT_MODE', 'live'], ['VERCEL_ENV', 'production'], ['VERCEL_ENV', ''], ['VERCEL_ENV', 'staging'], ['STANDIN', ''], ['STANDIN', 'true']]) {
    const was = process.env[k]; process.env[k] = v;
    assert.equal((await fetch(`${HOME}/api/standin`)).status, 404, k);
    assert.equal((await post('standin', { from: process.env.COACH_PHONE, body: 'WEEK' })).status, 404, k);
    if (was === undefined) delete process.env[k]; else process.env[k] = was;
  }
});

test('a text only counts with the text service’s own signature', async () => {
  const p = { MessageSid: 'SM1', From: process.env.COACH_PHONE, Body: 'WEEK' };
  const send = (sig) => fetch(`${HOME}/api/sms`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(sig && { 'x-twilio-signature': sig }) }, body: new URLSearchParams(p) });
  assert.equal((await send('x')).status, 404); // texts off
  Object.assign(process.env, { TEXT_MODE: 'live', TWILIO_AUTH_TOKEN: 'pretend-token' });
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => (String(u).startsWith('https://') ? Promise.resolve(new Response('{}')) : real(u, o)); // nothing leaves this computer
  assert.equal((await send()).status, 403);
  assert.equal((await send('forged')).status, 403);
  const good = createHmac('sha1', 'pretend-token').update(`${HOME}/api/sms${Object.keys(p).sort().map((k) => k + p[k]).join('')}`).digest('base64');
  assert.equal((await send(good)).status, 200);
  assert.equal((await send(good)).status, 200); // the service may hand it over twice
  assert.equal((await q("select count(*)::int n from inbound where sid='SM1'"))[0].n, 1);
  globalThis.fetch = real;
  process.env.TEXT_MODE = 'standin'; delete process.env.TWILIO_AUTH_TOKEN;
});

test('a pile of empty or broken posts doesn’t stop anyone else booking', async () => {
  const ip = (n) => ({ 'x-real-ip': `10.0.${n >> 8}.${n & 255}` });
  for (let i = 0; i < 120; i++) assert.equal((await post('hold', i % 2 ? {} : { slot: 'x', website: 'x' }, ip(i))).status, 400);
  const [s] = await q('select id from slots limit 1');
  await q('update slots set spots=5 where id=$1', [s.id]);
  assert.equal((await post('hold', parent({ slot: s.id, phone: '410-555-0155' }), ip(999))).status, 200);
});

test('stopping the weekly email', async () => {
  await coach({ action: 'families', text: 'One@Example.com, two@example.com' });
  const t = token('unsub', (await q('select id from families where email=$1', ['one@example.com']))[0].id);
  assert.equal((await fetch(`${HOME}/api/unsubscribe?t=${t}`, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 200);
  assert.equal((await q('select unsub_at from families where email=$1', ['one@example.com']))[0].unsub_at !== null, true);
  assert.equal((await post('unsubscribe', { t: 'x.y' })).status, 404);
});
