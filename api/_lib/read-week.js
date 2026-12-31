// Reads the week the way Laurie already writes it to families, for example
//   Tuesday Troy Park
//   4pm HS room for 3
//   6:15 booked elementary waitlist
// and turns it into sessions. Laurie sees the result and can fix it before anything is posted.
import { addDays, weekdayOfIso } from './time.js';

export const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const PLACES = [[/\btroy(\s+hill)?(\s+park)?\b/i, 'Troy Park'], [/\bcovenant(\s+park)?\b/i, 'Covenant Park'], [/\bcentennial(\s+(hs|high school))?\b/i, 'Centennial High School'], [/\bblandair(\s+park)?\b/i, 'Blandair Park'], [/\bsports\s*world\b/i, 'Sports World'], [/\bSAC\b/, 'SAC']];

const findPlaces = (s) => PLACES.filter(([re]) => re.test(s)).sort((a, b) => s.search(a[0]) - s.search(b[0])).map(([, name]) => name);
const dropPlaces = (s) => PLACES.reduce((t, [re]) => t.replace(re, ' '), s);

// A place we know, or anything that ends like one: "Rockburn Park", "Marriotts Ridge HS"
export function placeFrom(text) {
  const known = findPlaces(text);
  if (known.length) return known.join(' or ');
  const t = text.replace(/[*_]/g, ' ').replace(new RegExp(`\\b(${DAYS.join('|')}|sun|mon|tues?|wed|thur?s?|fri|sat|today|tomorrow|at|the|it'?s|place|most likely)\\b`, 'gi'), ' ').replace(new RegExp(`\\b${MONTH}\\s+\\d{1,2}(st|nd|rd|th)?\\b|\\b\\d{1,2}(\\/\\d{1,2}|st|nd|rd|th|:\\d\\d)?\\s*(am|pm)?\\b`, 'gi'), ' ');
  const m = t.match(/((?:[A-Z][\w'’.]*\s+){1,4}(?:Park|Fields?|School|HS|Gym|Dome|Center|Complex|Turf))\b/i);
  return m ? m[1].replace(/\s+/g, ' ').trim().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : null;
}

const nextDay = (from, want) => { for (let i = 0; i < 7; i++) { const d = addDays(from, i); if (weekdayOfIso(d).toLowerCase() === want) return d; } return from; };

export function dateFrom(line, today, last) {
  const low = line.toLowerCase();
  const day = DAYS.find((d) => new RegExp(`\\b(${d}|${d.slice(0, 3)}|${{ tue: 'tues', wed: 'weds', thu: 'thurs?' }[d.slice(0, 3)] || d})\\b`).test(low));
  const md = low.match(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(st|nd|rd|th)?\\b`)) || low.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (md) {
    const m = /\d/.test(md[1]) ? +md[1] : MONTHS.indexOf(md[1].slice(0, 3)) + 1;
    let iso = `${today.slice(0, 4)}-${String(m).padStart(2, '0')}-${String(md[2]).padStart(2, '0')}`;
    if (iso < addDays(today, -60)) iso = `${+today.slice(0, 4) + 1}${iso.slice(4)}`; // a January date written in December
    if (!Number.isNaN(Date.parse(iso)) && new Date(`${iso}T12:00:00Z`).toISOString().startsWith(iso)) return { iso, day };
  }
  if (/\btomorrow\b/.test(low)) return { iso: addDays(today, 1), day };
  if (/\btoday\b/.test(low) && !day) return { iso: today };
  if (!day) return null;
  // Days only move forward down the list: a second "Sunday" is the next one
  return { iso: nextDay(last ? addDays(last, 1) : today, day), day };
}

const TIME = /^(?:so\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)?(?=[\s.,:\-–]|$)/i;
const RANGE = /^\d{1,2}(:\d\d)?\s*(am|pm)?\s*(-|–|to)\s*\d{1,2}(:\d\d)?\s*(am|pm)/i;

export function levelFrom(s) {
  if (/\b(hs|high\s*school|seniors?|juniors?|college|black)\b/i.test(s)) return 'black';
  if (/\b(middle|ms|red)\b/i.test(s)) return 'red';
  if (/\b(elementary|elem|yellow)\b/i.test(s)) return 'yellow';
  const g = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|–|to)\s*(\d{1,2})(?:st|nd|rd|th)\b/i) || s.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+grade/i);
  if (g) { const mid = (+g[1] + +(g[2] || g[1])) / 2; return mid <= 5 ? 'yellow' : mid <= 8 ? 'red' : 'black'; }
  return 'all';
}

// Said in one breath, with no new lines: "Tuesday Troy Park 4 PM high school open 5 PM booked"
const AT = /\b\d{1,2}(?::[0-5]\d)?\s*(?:am|pm|a\.m\.|p\.m\.)(?![a-z])/gi;
function unroll(l) {
  const n = (l.match(AT) || []).length;
  if (/\d\s*(am|pm|a\.m\.|p\.m\.)?\s*(-|–|to|until)\s*\d{1,2}(:\d\d)?\s*(am|pm|a\.m\.|p\.m\.)/i.test(l) || !(n > 1 || (n === 1 && /^(sun|mon|tue|wed|thu|fri|sat|today|tomorrow)/i.test(l)))) return [l];
  return l.replace(AT, '\n$&').replace(/\b(?:sun|mon|tues|wednes|thurs|fri|satur)day\b/gi, '\n$&').split('\n').map((x) => x.replace(/^[\s,.;:-]+|[\s,;:-]+$|\b(and|at|then)\s*$/gi, '').trim()).filter(Boolean);
}

export function readWeek(text, today, openSpots = 5) {
  const sessions = [];
  const skipped = [];
  let day = null, last = null, places = [];
  const lines = String(text).replace(/\r/g, '').replace(/[*_•]+/g, ' ').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .flatMap(unroll)
    // "Tuesday 5pm Elementary room for 4" on one line is a heading and a session
    .flatMap((l) => { const m = l.match(/^((?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|today|tomorrow)[\s,:-]+(?:at\s+)?(\d{1,2}(?::[0-5]\d)?\s*(?:am|pm)\b.*|\d{1,2}(?::[0-5]\d)?\s+(?:open|hs|high|middle|elem\w*|booked|room)\b.*)$/i); return m && !RANGE.test(m[2]) ? [m[1], m[2]] : [l]; });
  for (const line of lines) {
    if (/^(--|laurie|director|owner|follow me|cell|sponsored|www\.|http|instagram|us soccer|register)/i.test(line)) continue;
    const t = line.match(TIME);
    if (t && !RANGE.test(line)) {
      if (!day) { skipped.push(line); continue; }
      let h = +t[1];
      if (h < 1 || h > 12) { skipped.push(line); continue; }
      const half = (t[3] || '').toLowerCase()[0];
      // No am or pm written: mornings run 7 to 11, everything else is afternoon
      if (half === 'p' || (!half && (h === 12 || h < 7))) h = h % 12 + 12; else h %= 12;
      const rest = line.slice(t[0].length).trim();
      const own = findPlaces(rest);
      const plain = dropPlaces(rest);
      const room = plain.match(/\broom\s+for\s+(\d{1,2})\b/i) || plain.match(/\b(\d{1,2})\s+spots?\b/i);
      const full = !room && /\b(booked|full|waitlist|wait list)\b/i.test(plain);
      const grades = plain.match(/\b\d{1,2}(?:st|nd|rd|th)?\s*(?:-|–|to)\s*\d{1,2}(?:st|nd|rd|th)(?:\s+grade)?/i);
      const label = /\bcollege group\b/i.test(plain) ? 'College group' : /\bseniors?\b/i.test(plain) ? 'Seniors' : /\bgoal-?\s?kicks?\b/i.test(plain) ? 'Goal kicks and punts' : grades ? `${grades[0].replace(/\s*(-|–|to)\s*/i, ' to ').replace(/\s*grade/i, '')} grade` : null;
      sessions.push({
        date: day, time: `${String(h).padStart(2, '0')}:${t[2] || '00'}`,
        level: levelFrom(plain), label,
        spots: full ? 0 : room ? Math.min(+room[1], 20) : openSpots,
        guessed: !full && !room, waitlist: /\bwait\s?list\b/i.test(plain),
        place: (own.length ? own : places).join(' or ') || null,
        price: plain.match(/\$\d+/)?.[0] || null,
        line,
      });
      continue;
    }
    const d = !RANGE.test(line) && !/\bcamps?\b.*\b(and|&|dec|jan|feb)\b/i.test(line) ? dateFrom(line, today, last) : null;
    // A day heading is short, or starts with the day. "Hope to see you Sunday" isn't one.
    if (d && (line.length < 45 || /^(sun|mon|tue|wed|thu|fri|sat|today|tomorrow)/i.test(line))) {
      day = d.iso; last = d.iso;
      const found = [placeFrom(line)].filter(Boolean);
      if (found.length || !/same as above/i.test(line)) places = found;
      continue;
    }
    skipped.push(line);
  }
  return { sessions, skipped };
}
