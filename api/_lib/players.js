// Laurie's list of players. A family that says "returning" is checked against it, and never told whether it matched.
import { q } from './db.js';
import { Say, newId } from './http.js';
import { clock } from './time.js';
import { checkName, checkPhone } from './core.js';
import { levelFrom } from './read-week.js';

export const GROUPS = ['yellow', 'red', 'black'];
const MOST = 400;
export const norm = (n) => String(n || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();

export const roster = async () => (await q('select id, keeper, phone, level from players order by lower(keeper), phone')).map((p) => ({ ...p }));
// The number has to be on the list, and the name has to be that family's: in full, or the first name when only one child there has it
export async function match(sql, phone, keeper) {
  const all = await sql('select * from players where phone=$1', [phone]), k = norm(keeper);
  const same = all.find((p) => p.k === k);
  if (same) return same;
  const near = all.filter((p) => p.k.split(' ')[0] === k.split(' ')[0]);
  return near.length === 1 && (!k.includes(' ') || !near[0].k.includes(' ')) ? near[0] : null; // "Emma S" isn't "Emma Jones"
}
export const enlist = async (sql, { keeper, phone, level }) => (await sql('insert into players (id, keeper, k, phone, level, made_at) values ($1,$2,$3,$4,$5,$6) on conflict (phone, k) do nothing returning id',
  [newId(), keeper, norm(keeper), phone, GROUPS.includes(level) ? level : null, clock.now()]))[0]?.id;

// "Emma Smith, Yellow, 410-555-0123", one to a line, in any order. A line that's only a group covers the ones under it
const WORD = /\b(yellow|red|black|elementary|elem|middle(?: school)?|ms|high(?: school)?|hs|college)\b/gi;
const GRADE = /\b(?:gr(?:ade)?\.?\s*(\d{1,2}|k)\b|(\d{1,2})(?:st|nd|rd|th)(?:\s+grade)?\b|kindergarten\b)/i;
export function readPlayers(text) {
  const players = [], skipped = [], seen = new Set();
  let under = null;
  for (const raw of String(text || '').slice(0, 30_000).split(/\r?\n/)) {
    const l = raw.replace(/[*•|\t]+/g, ' , ').trim();
    if (!l.replace(/[\s,]/g, '')) continue;
    const tel = l.match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}(?!\d)/);
    let rest = tel ? l.replace(tel[0], ' , ') : l;
    const g = rest.match(GRADE), w = rest.match(WORD)?.at(-1); // the last one, so Jack Black can be in Yellow
    const n = g ? (/k/i.test(g[1] || g[0][0]) ? 0 : +(g[1] || g[2])) : null;
    const level = w ? levelFrom(w.replace(/^middle.*/i, 'middle').replace(/^high.*/i, 'hs')) : n !== null && n <= 12 ? (n <= 5 ? 'yellow' : n <= 8 ? 'red' : 'black') : null;
    if (w) { const i = rest.lastIndexOf(w); rest = `${rest.slice(0, i)} , ${rest.slice(i + w.length)}`; }
    rest = rest.replace(GRADE, ' ').replace(/\b(group|grade|player|keeper|mom|dad|parent|cell|phone)\b:?/gi, ' ').replace(/[,;:()\-–]+/g, ' ').replace(/^\s*\d+[.)]?\s+/, '').replace(/\s+/g, ' ').trim();
    if (!tel && !rest && level) { under = level; continue; }
    try {
      if (!tel) throw 0;
      const p = { keeper: checkName(rest, 'keeper', 'x'), phone: checkPhone(tel[0]), level: level || under }, key = `${p.phone} ${norm(p.keeper)}`;
      if (!seen.has(key)) { seen.add(key); players.push(p); }
    } catch { skipped.push(raw.trim().slice(0, 80)); }
  }
  return { players: players.slice(0, MOST), skipped: skipped.slice(0, 30) };
}
export async function addPlayers(text) {
  const { players } = readPlayers(text);
  if (!players.length) throw new Say(400, 'field', 'I couldn’t find a name and a phone number in that.');
  if ((await q('select count(*)::int n from players'))[0].n + players.length > MOST) throw new Say(400, 'field', `The list holds ${MOST} players.`);
  for (const p of players) await q('insert into players (id, keeper, k, phone, level, made_at) values ($1,$2,$3,$4,$5,$6) on conflict (phone, k) do update set keeper=excluded.keeper, level=coalesce(excluded.level, players.level)', [newId(), p.keeper, norm(p.keeper), p.phone, p.level, clock.now()]);
  return players.length;
}
export async function changePlayer({ id, level, remove }) {
  if (remove === true) await q('delete from players where id=$1', [String(id ?? '')]);
  else if (GROUPS.includes(level) || level === '') await q('update players set level=$2 where id=$1', [String(id ?? ''), level || null]);
  else throw new Say(400, 'shape', 'Try that again.');
}
export const isAuto = async (run = q) => (await run('select auto from settings'))[0].auto;
export const setAuto = (on) => q('update settings set auto=$1', [on === true]);
