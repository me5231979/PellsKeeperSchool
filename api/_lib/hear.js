// Understands what Laurie types or says about the schedule, with fixed rules: "3 pm is booked", "cancel Saturday 9", "add Sunday 2 pm open, for 3".
// It only ever proposes. She sees each change in full, day and date included, and nothing happens until she presses Yes.
// When something is unclear it asks one plain question, and her answers come back in "picks", in order.
import { q } from './db.js';
import { clock, HOUR, addDays, isoDay, eastern, clockTime, dayAndDate, weekdayOfIso } from './time.js';
import { dateFrom, levelFrom, placeFrom, readWeek, DAYS } from './read-week.js';
import { state } from './board.js';

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const tidy = (t) => String(t ?? '').slice(0, 2_000).normalize('NFKC').replace(/[‘’]/g, "'").replace(/\r/g, '')
  .replace(/\b([ap])\.\s?m\b\.?/gi, '$1m').replace(/\bfor(?=\s*(?:pm|am|is|are)\b)/gi, '4').replace(/\btoo?(?=\s*(?:pm|am)\b)/gi, '2').replace(/\bate(?=\s*(?:pm|am|is)\b)/gi, '8') // how a phone hears four, two and eight.replace(/\bo'?\s?clock\b/gi, ' ')
  .replace(new RegExp(`\\b(${Object.keys(NUM).join('|')})\\b`, 'gi'), (w) => NUM[w.toLowerCase()])
  .replace(/\bhalf past (\d{1,2})\b/gi, '$1:30').replace(/\bquarter past (\d{1,2})\b/gi, '$1:15')
  .replace(/\b(\d{1,2})\s+thirty\b/gi, '$1:30').replace(/\b(\d{1,2})\s+fifteen\b/gi, '$1:15').replace(/\b(\d{1,2})\s+forty[- ]?five\b/gi, '$1:45')
  .replace(/\b(\d{1,2})\s(15|30|45)\s?(am|pm)\b/gi, '$1:$2$3').replace(/\b(\d{1,2})(15|30|45)\s?(am|pm)\b/gi, '$1:$2$3')
  .replace(/\b(noon|midday)\b/gi, '12pm').replace(/\b(\d{1,2}(?::[0-5]\d)?)\s*in the morning\b/gi, '$1am').replace(/\b(\d{1,2}(?::[0-5]\d)?)\s*in the (afternoon|evening)\b/gi, '$1pm')
  .replace(/(\d)\s+(am|pm)\b/gi, '$1$2');

const DAY = `(?:${DAYS.join('|')}|sun|mon|tues?|weds?|thu(?:rs?)?|fri|sat)s?`;
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const DATES = new RegExp(`\\b(?:next\\s+|this\\s+)?${DAY}\\b(?:'s)?|\\b(?:today|tonight|tomorrow)\\b|\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}\\/\\d{1,2}\\b`, 'gi');
const TIME = '(\\d{1,2})(?::([0-5]\\d))?\\s*(am|pm)?';

const verbOf = (t) => {
  if (/\b(don't|do not|never|didn't|not sure|maybe)\b/i.test(t)) return null; // "don't cancel" is not something to guess at
  if (/\b(not|isn't|isnt|no longer|un)[\s-]*(booked|full|taken|filled)\b|\bunbook|\breopen|\bre-open|\bopen(ed)? (back )?up\b|\bback (open|on)\b|\bput back\b/i.test(t)) return 'open';
  if (/\b(cancel\w*|remove\w*|delete\w*|scratch\w*|call(ed)? off|take\w* (off|down)|rain(ed)? out|(is|are) off)\b|^\s*no\s+(more\s+)?(\d|\u0001)/i.test(t)) return 'off';
  if (/\b(move\w*|chang\w*|switch\w*|push\w*|shift\w*|reschedul\w*)\b/i.test(t)) return 'move';
  if (/\b(booked|book|books|bookt|full|filled|taken|took|sold out|gone)\b/i.test(t)) return 'full';
  if (/\b(add|added|adding|new|extra)\b/i.test(t)) return 'add';
  if (/\b(open|available|free)\b/i.test(t)) return 'open';
  return null;
};
const times = (t) => [...t.matchAll(new RegExp(`(?<![\\d:/$])\\b${TIME}\\b(?![\\d/:]|\\s*(?:st|nd|rd|th|%))`, 'gi'))].filter((m) => +m[1] >= 1 && +m[1] <= 12).map((m) => ({ h: +m[1], m: m[2] || '00', half: m[3]?.toLowerCase() || '' }));
const show = (t) => `${t.h}${t.m === '00' ? '' : `:${t.m}`}${t.half}`;
const clock24 = (t, half = t.half || (t.h === 12 || t.h < 7 ? 'pm' : 'am')) => `${String((t.h % 12) + (half === 'pm' ? 12 : 0)).padStart(2, '0')}:${t.m}`;

// One phrase at a time: what day, what time, what to do
function piece(raw, today) {
  let t = ` ${raw} `;
  const p = { raw: raw.trim(), day: null, to: null };
  const at = t.match(DATES);
  const verb = verbOf(t.replace(DATES, ' '));
  if (verb === 'move') {
    const i = t.search(/\s(to|until|into)\s/i);
    if (i > 0) { const right = t.slice(i); t = t.slice(0, i); p.to = { day: dayIn(right, today), named: onlyName(right), time: times(right.replace(DATES, ' '))[0] || null, place: placeFrom(right.replace(/^\s*(to|until|into)\s/i, '')) }; }
  }
  p.day = at && dayIn(t, today);
  p.named = !!p.day && onlyName(t);
  p.week = at && /\bnext\s/i.test(at[0]);
  t = t.replace(DATES, ' ');
  const one = /\b1 (?:more )?(?:spot|place|slot|kid|keeper)s? (?:is |was |just |got |has been )*(?:taken|booked|filled|gone)\b/i.test(t);
  const c = one ? null : t.match(/\b(?:room for|for|fits?|only|has|have|with)\s+(\d{1,2})\b(?!\s*(?::|am\b|pm\b))(?:\s+(?:more\s+)?(?:spots?|places?|slots?|openings?|kids|keepers)\b)?(?:\s+(?:left|open|available))?/i) || t.match(/\b(\d{1,2})\s+(?:more\s+)?(?:spots?|places?|slots?|openings?|kids|keepers|left)\b(?:\s+(?:left|open|available))?/i);
  if (one) { p.one = true; t = t.replace(/\b1 (?:more )?(?:spot|place|slot|kid|keeper)s?\b/i, ' '); }
  if (c) { p.count = +c[1]; t = t.replace(c[0], ' '); }
  t = t.replace(/\b\d{1,2}(?:st|nd|rd|th)?\s*(?:-|–|to)\s*\d{1,2}(?:st|nd|rd|th)(?:\s+graders?|\s+grade)?/gi, ' ').replace(/\bgrades?\s*\d{1,2}(\s*(-|–|to)\s*\d{1,2})?/gi, ' ').replace(/\$\d+/g, ' ');
  p.times = times(t);
  p.verb = verbOf(t.replace(/\b\d{1,2}(:\d\d)?(am|pm)?\b/gi, '\u0001')) || (p.count !== undefined || p.one ? 'count' : null);
  if (p.count === 0) { p.verb = 'full'; delete p.count; }
  p.place = placeFrom(t.replace(/\b(add(ed|ing)?|new|extra|put|open(ed)?|book(ed)?|full|cancel(led|ed)?|move[ds]?|change[ds]?|room|spots?|and|is|are|in|on|to|for)\b/gi, ' '));
  p.level = levelFrom(raw);
  p.waitlist = /\bwait\s?list\b/i.test(raw) || undefined;
  p.whole = /\b(full|sold out|filled|(all|completely|totally|both) (booked|taken|gone))\b/i.test(t) || undefined; // “full” leaves nothing to ask
  return p;
}
// "Saturday" alone could be this one or the next; "Saturday 1/9", "today" and "tomorrow" can't
const dated = (t) => (t.match(DATES) || []).find((m) => /\d|today|tonight|tomorrow/i.test(m));
const onlyName = (t) => !!t.match(DATES) && !dated(t);
const dayIn = (t, today) => { const m = [dated(t) || t.match(DATES)?.[0]]; return m[0] ? dateFrom(m[0].replace(/^(next|this)\s+/i, '').replace(/^tonight$/i, 'today').replace(/'s$/, ''), today)?.iso || null : null; };

const FILLER = /\b(it'?s?|is|are|was|they'?re|both|all|completely|totally|now|full|filled|booked|book|taken|gone|sold|out|the|that'?s?|this|so|off|on|site|open|available|free|please|thanks?|you|wait\s?list(ed)?|with|a|an|for|room|spots?|left|only|has|have|too|also|there|up|back|cancel(led|ed)?|remove|take)\b|\d+|(am|pm)\b/gi;

// Phrases into orders: "3 and 4 are booked, cancel Saturday 9" is three of them
export function orders(text, today) {
  const out = [];
  for (const line of tidy(text).split(/\n|;|[.?!](?=\s|$)/).map((l) => l.trim()).filter(Boolean)) {
    let day = null, week = false, named = false, last = null, lone = null;
    const group = [];
    for (const raw of line.split(/,|\band\b|\bbut\b|\bthen\b|\balso\b|&/i).map((s) => s.trim()).filter(Boolean)) {
      const p = piece(raw, today);
      if (p.day) { day = p.day; week = p.week; named = p.named; } else { p.day = day; p.week = week; p.named = named; }
      const own = p.day && raw.match(DATES);
      if (p.times.length) { if (lone && !p.verb) p.verb = lone.verb; lone = null; for (const time of p.times) { last = { ...p, time }; group.push(last); } }
      else if (own && (p.verb || p.place || p.to)) { lone = { ...p, time: null }; group.push(lone); last = lone; } // a whole day, unless times follow
      else if (last && p.verb && p.verb !== 'count' && p.level === 'all' && !p.place && /[a-z]/i.test(raw.replace(FILLER, ' '))) out.push({ lost: raw }); // a session of its own that wasn't heard right
      else if (last) { // "…, for 3": more about the one before
        if (p.count !== undefined) last.count = p.count;
        for (const k of ['one', 'place', 'waitlist', 'whole']) last[k] ??= p[k];
        if (p.level !== 'all') last.level = p.level;
        if (p.verb && (!last.verb || last.verb === 'count')) for (const g of group.filter((g) => !g.verb || g.verb === 'count')) g.verb = p.verb;
      } else if (own) { /* only a day: it carries to what follows */ } else if (p.verb || p.place || p.count !== undefined) group.push(last = { ...p, time: null });
      else out.push({ lost: raw });
    }
    const only = [...new Set(group.map((g) => g.day).filter(Boolean))];
    if (only.length === 1) for (const g of group) { g.named = g.day ? g.named : named; g.day ??= only[0]; } // "3 and 4 are booked today"
    // "3 and 4 are booked": the 3 takes the word that comes after it, or else the one before
    group.forEach((g, i) => { if (!g.verb && !g.place) g.verb = group.slice(i + 1).find((x) => x.verb)?.verb || group.slice(0, i).reverse().find((x) => x.verb)?.verb || null; });
    // "cancel Saturday, 9 and 10" means those two, not the day
    out.push(...group.filter((g, i) => g.time || !group.slice(i + 1).some((x) => x.time && x.day === g.day && x.verb === g.verb)));
    if (!group.length && !out.length) out.push({ lost: line });
  }
  return out;
}

const upcoming = () => q('select * from slots where starts_at > $1 and starts_at < $2 order by starts_at, created_at, id', [clock.now(), new Date(+clock.now() + 60 * 24 * HOUR)]);
const line = (s, to) => ({ when: `${dayAndDate(s.starts_at)}, ${clockTime(s.starts_at)}`, about: s.label || { yellow: 'Yellow group', red: 'Red group', black: 'Black group', all: '' }[s.level], from: state(s), to });
const weekday = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const nice = (iso) => `${weekdayOfIso(iso)} ${+iso.slice(5, 7)}/${+iso.slice(8)}`;
class Ask extends Error { constructor(say, options) { super(say); this.options = options; } }

export async function hear(text, picks = []) {
  const now = clock.now(), today = isoDay(now);
  const slots = await upcoming();
  const [{ open_spots }] = await q('select open_spots from settings');
  const ops = [], missed = [];
  const answers = (Array.isArray(picks) ? picks : []).slice(0, 20).map((p) => String(p).slice(0, 60));
  const ask = (say, options) => { // each question takes the next answer she has given
    const a = answers.shift();
    if (a !== undefined && options.some((o) => o.value === a)) return a;
    throw new Ask(say, options);
  };
  const done = new Set();
  const push = (op, l) => { const k = JSON.stringify([op.do, op.slot, op.date, op.time]); if (!done.has(k)) { done.add(k); ops.push({ ...op, line: l }); } };
  const fits = (s, t) => { const c = clockTime(s.starts_at), [, h, m, half] = c.match(/^(\d+)(?::(\d\d))?(am|pm)$/); return +h === t.h && (m || '00') === t.m && (!t.half || half === t.half); };
  const change = (s, verb, o) => {
    if (verb === 'off') return s.closed ? missed.push(`${line(s).when} is already off the site.`) : push({ do: 'off', slot: s.id, rev: s.rev }, line(s, 'Off the site'));
    if (s.closed && verb !== 'open') { missed.push(`${line(s).when} is off the site. Say “open” first to put it back.`); return undefined; }
    if (verb === 'open' && s.closed) return push({ do: 'on', slot: s.id, rev: s.rev }, line(s, state({ ...s, closed: false })));
    let n = o.count, counted = n !== undefined;
    if (verb === 'full' && n === undefined) {
      if (s.spots === 0) return missed.push(`${line(s).when} is already booked.`);
      if (o.one ? !s.counted : false) { n = +ask(`How many spots are left at ${clockTime(s.starts_at)} on ${dayAndDate(s.starts_at)}?`, [1, 2, 3, 4, 0].map((x) => ({ value: String(x), label: x ? String(x) : 'None, it’s full' }))); counted = true; }
      else if (s.counted && s.spots > 1 && !o.whole) n = o.one || ask(`${clockTime(s.starts_at)} on ${dayAndDate(s.starts_at)} has ${s.spots} spots left. Is one spot taken, or is it full?`, [{ value: 'one', label: 'One spot taken' }, { value: 'full', label: 'It’s full' }]) === 'one' ? s.spots - 1 : 0;
      else n = 0;
      counted ||= s.counted;
    } else if (verb === 'open' && n === undefined) {
      if (s.spots > 0) return missed.push(`${line(s).when} is already open.`);
      n = s.was || open_spots; counted = !!s.was && s.counted; // back to how it was before it was booked
    }
    if (n === undefined) return missed.push(`I heard ${line(s).when}, but not what to change.`);
    const to = { ...s, spots: Math.min(n, 20), counted: n === 0 ? s.counted : counted, waitlist: o.waitlist ?? (n > 0 ? false : s.waitlist) };
    if (state(to) === state(s)) return missed.push(`${line(s).when} already says ${state(s)}.`);
    return push({ do: 'set', slot: s.id, rev: s.rev, spots: to.spots, counted: to.counted, waitlist: to.waitlist }, line(s, state(to)));
  };
  try {
    for (const o of orders(text, today)) {
      if (o.lost) { missed.push(`I didn’t understand “${o.lost.slice(0, 60)}”.`); continue; }
      let { day } = o;
      const has = (d) => slots.some((s) => isoDay(s.starts_at) === d);
      const which = (d, t) => slots.some((s) => isoDay(s.starts_at) === d && (!t || fits(s, t)) && (!s.closed || o.verb === 'open' || o.verb === 'add'));
      if (day && o.named) { // only the day's name: next week may be up already
        const later = [1, 2, 3].map((n) => addDays(day, 7 * n)), both = [day, addDays(day, 7)];
        const pick = (list, say) => ask(say, list.map((d) => ({ value: d, label: nice(d) })));
        if (o.week && has(both[1])) day = has(day) || o.verb === 'add' ? pick(both, `Which ${weekdayOfIso(day)}?`) : both[1];
        else if (!which(day, o.time)) {
          const next = later.find((d) => which(d, o.time)) || (o.time && !has(day) && later.find(has));
          if (next && o.verb === 'add') day = has(day) ? day : pick([day, next], `Which ${weekdayOfIso(day)}?`);
          else if (next) day = has(day) ? pick([next], `There’s no ${show(o.time)} on ${nice(day)}. Did you mean this one?`) : next;
        }
      }
      if (!o.time) {
        const list = slots.filter((s) => day && isoDay(s.starts_at) === day && (o.verb === 'open' || !s.closed));
        if (!day) { missed.push('Which session? Say the time too, like “3 pm is booked”.'); continue; }
        if (!list.length) { missed.push(`There’s nothing on the site for ${nice(day)}.`); continue; }
        if (o.place && (!o.verb || o.verb === 'move')) list.forEach((s) => push({ do: 'edit', slot: s.id, rev: s.rev, place: o.place }, line(s, o.place)));
        else if (o.verb === 'move' && o.to?.place) list.forEach((s) => push({ do: 'edit', slot: s.id, rev: s.rev, place: o.to.place }, line(s, o.to.place)));
        else if (['off', 'full', 'open'].includes(o.verb)) list.filter((s) => (o.verb === 'full' ? s.spots > 0 : o.verb === 'open' ? s.closed || s.spots === 0 : true)).forEach((s) => change(s, o.verb, { whole: true }));
        else missed.push(`What time on ${nice(day)}?`);
        continue;
      }
      let found = slots.filter((s) => fits(s, o.time) && (!day || isoDay(s.starts_at) === day));
      if (o.verb !== 'open' && found.some((s) => !s.closed)) found = found.filter((s) => !s.closed);
      const dates = [...new Set(found.map((s) => isoDay(s.starts_at)))];
      const making = o.verb === 'add' || (o.verb === 'open' && !found.length);
      if (making) {
        if (!day) day = ask(`Which day is the ${show(o.time)}?`, Array.from({ length: 8 }, (_, i) => addDays(today, i)).map((d) => ({ value: d, label: d === today ? `Today, ${nice(d)}` : nice(d) })));
        const time = clock24(o.time), at = eastern(day, time);
        if (+at <= +now) { missed.push(`${nice(day)} at ${clockTime(at)} has already passed.`); continue; }
        const there = slots.filter((s) => +s.starts_at === +at);
        const off = there.find((s) => s.closed);
        if (there.some((s) => !s.closed)) { missed.push(`There’s already a ${clockTime(at)} on ${nice(day)}. Tap it in the list to change it.`); continue; }
        if (off) { push({ do: 'on', slot: off.id, rev: off.rev }, line(off, state({ ...off, closed: false }))); continue; }
        const same = slots.filter((s) => isoDay(s.starts_at) === day && !s.closed).map((s) => s.place);
        const s = { starts_at: at, level: o.level, label: null, spots: Math.min(o.count ?? open_spots, 20), counted: o.count !== undefined, closed: false, place: o.place || same[0] || null };
        push({ do: 'add', date: day, time, level: s.level, spots: s.spots, counted: s.counted, place: s.place }, { ...line(s, state(s)), from: 'New', about: [line(s).about, s.place || 'no place yet'].filter(Boolean).join(', ') });
        continue;
      }
      if (!found.length) { missed.push(`There’s no ${show(o.time)}${day ? ` on ${nice(day)}` : ''} on the site.`); continue; }
      if (dates.length > 1) { const d = ask(`Which ${show(o.time)}?`, dates.map((x) => ({ value: x, label: `${nice(x)}, ${clockTime(found.find((s) => isoDay(s.starts_at) === x).starts_at)}` }))); found = found.filter((s) => isoDay(s.starts_at) === d); }
      if (found.length > 1) { const id = ask(`Which one on ${nice(isoDay(found[0].starts_at))}?`, found.map((s) => ({ value: s.id, label: `${clockTime(s.starts_at)} ${line(s).about || 'All levels'} (${state(s)})` }))); found = found.filter((s) => s.id === id); }
      const [s] = found;
      if (o.verb === 'move') {
        if (!o.to || !(o.to.day || o.to.time || o.to.place)) { missed.push(`Where should ${line(s).when} move to? Say it like “move Tuesday 3 pm to 4 pm”.`); continue; }
        const from = isoDay(s.starts_at), hop = (weekday(o.to.day || from) + 6) % 7 - (weekday(from) + 6) % 7;
        const same = addDays(from, hop); // "move Saturday 9 to Sunday" stays in that week
        const date = o.to.day && o.to.named && same >= today ? same : o.to.day || from, was = clockTime(s.starts_at).slice(-2);
        const time = o.to.time ? clock24(o.to.time, o.to.time.half || (o.to.time.h === 12 ? 'pm' : o.to.day ? undefined : was)) : clock24({ ...o.time, half: was });
        const at = eastern(date, time);
        if (+at <= +now) { missed.push(`${nice(date)} at ${clockTime(at)} has already passed.`); continue; }
        push({ do: 'edit', slot: s.id, rev: s.rev, ...(o.to.day || o.to.time ? { date, time } : {}), ...(o.to.place ? { place: o.to.place } : {}) }, { ...line(s, [(o.to.day || o.to.time) && `${dayAndDate(at)}, ${clockTime(at)}`, o.to.place].filter(Boolean).join(' at ')), from: 'Move' });
        continue;
      }
      if (!o.verb && o.place) { push({ do: 'edit', slot: s.id, rev: s.rev, place: o.place }, { ...line(s, o.place), from: s.place || 'No place yet' }); continue; }
      const verb = o.verb || ask(`I heard ${line(s).when}. What should I do with it?`, [{ value: 'full', label: 'Mark it booked' }, { value: 'open', label: 'Open it' }, { value: 'off', label: 'Take it off the site' }]);
      change(s, verb, o);
    }
  } catch (e) {
    if (!(e instanceof Ask)) throw e;
    return { ops: [], missed: [], ask: { say: e.message, options: e.options } };
  }
  return { ops, missed };
}

// The whole week, the way she writes it to families, as a list of changes to what's on the site now
export async function weekPlan(text) {
  const now = clock.now();
  const [{ open_spots }] = await q('select open_spots from settings');
  const read = readWeek(String(text || '').slice(0, 20_000), isoDay(now), open_spots);
  const slots = await upcoming(), used = new Set(), seen = new Set(), ops = [], skipped = [...read.skipped];
  let same = 0;
  for (const x of read.sessions) {
    const at = eastern(x.date, x.time);
    if (+at <= +now) { skipped.push(`${nice(x.date)} ${clockTime(at)} (already passed)`); continue; }
    const s = { starts_at: at, level: x.level, label: x.label, place: x.place, price: x.price, spots: x.spots, counted: !x.guessed, waitlist: !!x.waitlist, closed: false };
    if (seen.has(`${+at}${s.level}${s.label}`)) continue; // the same line twice
    seen.add(`${+at}${s.level}${s.label}`);
    const there = slots.filter((o) => +o.starts_at === +at && !used.has(o.id));
    const o = there.find((t) => t.level === s.level && t.label === s.label) || there.find((t) => !read.sessions.some((y) => +eastern(y.date, y.time) === +at && y.level === t.level && y.label === t.label));
    const about = [s.label || line(s).about, s.place || 'no place yet'].filter(Boolean).join(', ');
    if (!o) { ops.push({ do: 'add', date: x.date, time: x.time, level: s.level, label: s.label, price: s.price, spots: s.spots, counted: s.counted, waitlist: s.waitlist, place: s.place, line: { ...line(s, state(s)), from: 'New', about } }); continue; }
    used.add(o.id);
    const edit = { ...(o.level !== s.level && { level: s.level }), ...(o.label !== s.label && { label: s.label }), ...(s.place && o.place !== s.place && { place: s.place }), ...(s.price && o.price !== s.price && { price: s.price }) };
    const row = { ...line(s, state(s)), from: state(o), about };
    const steps = [];
    if (o.closed) steps.push({ do: 'on' });
    if (state({ ...o, closed: false }) !== state(s)) steps.push({ do: 'set', spots: s.spots, counted: s.counted, waitlist: s.waitlist });
    if (Object.keys(edit).length) steps.push({ do: 'edit', ...edit });
    if (!steps.length) { same++; continue; }
    ops.push({ ...steps[0], slot: o.id, rev: o.rev, also: steps.slice(1).map((e) => ({ ...e, slot: o.id, rev: o.rev })), line: row });
  }
  const days = [...new Set(read.sessions.map((x) => x.date))].sort();
  // On the site for those days, but not in her new list. She decides
  const extra = days.length ? slots.filter((s) => !s.closed && !used.has(s.id) && isoDay(s.starts_at) >= days[0] && isoDay(s.starts_at) <= days.at(-1)).map((s) => ({ do: 'off', slot: s.id, rev: s.rev, line: line(s, 'Off the site') })) : [];
  return { ops, extra, same, skipped };
}
