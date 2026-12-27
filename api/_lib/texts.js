// The booking number. Families text a time and get it held. Laurie runs the week from her own phone.
// No guessing machine here: it reads days, times, names and a few words, and says so when it can't.
import { randomInt } from 'node:crypto';
import { q, tx } from './db.js';
import { Say } from './http.js';
import { clock, HOUR, isoDay, addDays, hourOf, weekday, clockTime, weekdayOfIso, shortDate } from './time.js';
import { say, write, tiny, pretty, canText, plain } from './mail.js';
import { readWeek, placeFrom } from './read-week.js';
import * as core from './core.js';

const SITE = () => (process.env.SITE_URL || 'pellskeeperschool.com').replace(/^https?:\/\//, '');
const LAURIE = '(908) 338-7026';
const STOP = /^(stop|stopall|unsubscribe|cancel|end|revoke|optout|quit)$/i; // the words the phone companies act on
const DAY = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
const GROUP = { yellow: 'gr 3-5', red: 'gr 6-8', black: 'gr 9+', all: 'any' };
const kind = (s) => s.label || GROUP[s.level];

// ---------- Reading ----------
const GRADE = /\b(?:grade|gr\.?)\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)(?:\s*grade(?:r)?)?\b/i;
export function readAsk(text, today) {
  let t = ` ${plain(text).replace(/\s+/g, ' ')} `;
  let day = null, grade = null;
  const md = t.match(/\b(\d{1,2})\/(\d{1,2})\b/);
  if (md) { for (let i = 0; i < 21; i++) { const d = addDays(today, i); if (+d.slice(5, 7) === +md[1] && +d.slice(8) === +md[2]) day = d; } t = t.replace(md[0], ' '); }
  const named = t.match(/\b(sun|mon|tue|wed|thu|fri|sat)(?:s|r|rs|nes|ur|day|sday|nesday|rsday|urday)?\b/i);
  if (named) {
    if (!day) for (let i = 0; i < 7 && !day; i++) if (weekdayOfIso(addDays(today, i)) === DAY[named[1].toLowerCase()]) day = addDays(today, i);
    t = t.replace(named[0], ' ');
  } else if (/\b(today|tonight)\b/i.test(t)) day = today;
  else if (/\btomorrow\b/i.test(t)) day = addDays(today, 1);
  const gr = t.match(GRADE);
  if (gr && +(gr[1] || gr[2]) <= 12 && +(gr[1] || gr[2]) >= 1) { grade = String(+(gr[1] || gr[2])); t = t.replace(gr[0], ' '); } else if (/\bcollege\b/i.test(t)) { grade = 'College'; }
  const tm = t.match(/\b(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.|a|p)?(?=[\s?.,!]|$)/i);
  const time = tm && { h: +tm[1] % 12, m: tm[2] || '00', half: tm[3]?.[0].toLowerCase() || null };
  return { day, time, grade, rest: tm ? t.replace(tm[0], ' ') : t };
}
const fits = (s, ask) => {
  if (ask.day && isoDay(s.starts_at) !== ask.day) return false;
  if (!ask.time) return true;
  const h = hourOf(s.starts_at);
  return h % 12 === ask.time.h && (clockTime(s.starts_at).match(/:(\d\d)/)?.[1] || '00') === ask.time.m && (!ask.time.half || (ask.time.half === 'a') === (h < 12));
};
const YEARS = { kindergarten: 'K', freshman: '9', sophomore: '10', junior: '11', senior: '12', college: 'College' };
const POLITE = /\b(thanks?|thank you|thx|ty|please|pls|hi|hey|hello|ok|okay|yes|yep|sure|sorry)\b/gi;
const NOT_A_NAME = /\b(how|much|many|what|when|where|which|why|who|cost|price|pay|no|not|actually|wait|can|could|do|does|you|we|i|at|on|to|open|spots?|times?|book|today|tomorrow|tonight|(sun|mon|tue|wed|thu|fri|sat)(day|s|r|rs|nes|ur|sday|nesday|rsday|urday)?)\b/i;
// "Maya 7", "It's Maya, 7th grade", "Maya Lee grade 10", "Zoe, freshman"
const asName = (s, field) => { try { return s && !NOT_A_NAME.test(s) ? core.checkName(s, field, '') : null; } catch { return null; } };
// The parent signing the text: "This is Sam", "I'm Sam", "Sam here"
const SIGNED = /(?:^|[\s,.;!-])(?:(?:this is|i'?m|i am|my name is|my name'?s)\s+([a-z][a-z'-]+(?:\s+[A-Z][A-Za-z'-]+)?)|([a-z][a-z'-]+) here)\b/i;
// "known" is the keeper we already have when all we asked for is the grade
export function readWho(text, known) {
  let t = plain(text).replace(/\s+/g, ' ').trim();
  const signed = t.match(SIGNED);
  if (signed) {
    const without = readWho(t.replace(signed[0], ' '));
    // With no other name in sight, the one after "this is" is the keeper
    if (known || without.keeper) return { ...without, parent: /^[A-Z]/.test(signed[1] || signed[2]) ? asName(signed[1] || signed[2], 'parent') : null };
  }
  const year = t.match(/\b(kindergarten|freshman|sophomore|junior|senior|college)\b/i) || t.match(/(?:^|[\s,])(k)[\s.!]*$/i);
  if (year) t = t.replace(year[0], ' ');
  const grade = year ? YEARS[year[1].toLowerCase()] || 'K' : readAsk(t.replace(/\b(\d{1,2})\b(?!\s*(?:st|nd|rd|th|:|am|pm))/i, 'grade $1'), '2000-01-01').grade;
  const name = t.replace(GRADE, ' ').replace(POLITE, ' ').replace(/\b(?:it'?s|this is|i'm|i am|my name is|her name is|his name is|for|my (?:son|daughter|keeper)|name|is|grader?|in|she'?s|he'?s|they'?re|she|he|they|the|goes to|a|and)\b/gi, ' ').replace(/[\d,.!?:;"()/-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const keeper = asName(name, 'keeper');
  // "6th. Sam" after "What grade is Leo in?" is an answer and a signature, not another keeper
  if (known && keeper && grade && keeper.toLowerCase() !== known.toLowerCase() && /^[^a-z]*(?:grade\s*)?\d{1,2}(?:st|nd|rd|th)?\b/i.test(t)) return { keeper: null, grade, parent: keeper };
  return { keeper: keeper && keeper[0].toUpperCase() + keeper.slice(1), grade };
}
// Everything in a text that isn't the day, the time or a word people wrap around them. Nothing left means it's a plain ask
const leftover = (rest) => plain(rest).toLowerCase().replace(/\b(is|are|the|a|an|at|on|for|any|room|spots?|still|open|available|free|can|could|may|we|i|i'?d|i'?ll|us|get|have|do|take|grab|book|hold|reserve|want|like|love|to|in|please|pls|hi|hey|hello|laurie|coach|there|session|slot|this|week|my|our|keeper|son|daughter|kid|your|her|him|be|put|sign|up|down|with|if|possible|hs|high|middle|elementary|school|group|today|tonight|tomorrow|am|pm|grade|yes|actually|instead|how|what|about|let'?s)\b/g, ' ').replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
// Only a real place goes to families: one we know, one she's used before, or one that is nothing but a park or school's name
async function placeOnly(text) {
  const t = plain(text).replace(/\b(at|it'?s|we'?re|will be|the|place)\b/gi, ' ').replace(/[.,!;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 80 || /\?/.test(text)) return null;
  const used = (await q('select distinct place from slots where place is not null')).map((x) => x.place).find((x) => x.toLowerCase() === t.toLowerCase());
  if (used) return used;
  const found = placeFrom(t);
  if (!found || NOT_A_NAME.test(t) || /\b(let|me|check|is|are|still|maybe|need|find|yet|or not|hang|on)\b/i.test(t)) return null;
  const extra = t.toLowerCase().split(' ').filter((w) => !found.toLowerCase().split(' ').includes(w) && w !== 'or');
  return extra.length ? null : found;
}

// ---------- Talking ----------
const talkTo = (phone, talk, data, hours = 1) => q(`insert into phones (phone, talk, talk_data, talk_until, used_at) values ($1,$2,$3,$4,$5)
  on conflict (phone) do update set talk=$2, talk_data=$3, talk_until=$4, used_at=$5`, [phone, talk, data && JSON.stringify(data), new Date(+clock.now() + hours * HOUR), clock.now()]);
const listOpen = (open, max = 8) => {
  const byDay = Map.groupBy(open, (s) => isoDay(s.starts_at));
  const lines = []; let n = 0;
  for (const [, list] of byDay) {
    if (n >= max) break;
    const take = list.slice(0, max - n); n += take.length;
    lines.push(`${weekday(take[0].starts_at).slice(0, 3)} ${shortDate(take[0].starts_at)}: ${take.map((s) => `${clockTime(s.starts_at)} ${kind(s)}`).join(', ')}`);
  }
  return `${lines.join('\n')}${open.length > n ? `\n+${open.length - n} more` : ''}`;
};
const offerTimes = (open, lead) => (open.length
  ? `${lead ? `${lead} ` : ''}Open now:\n${listOpen(open)}\nText a day and time to grab one. All times: ${SITE()}`
  : `${lead ? `${lead} ` : ''}Every session is full right now. See the waitlist at ${SITE()}`);

// ---------- A family ----------
async function family(phone, body, sid, me) {
  const low = body.toLowerCase().trim();
  const [open, full] = await core.openNow();
  const bookable = [...open, ...full];
  const talk = me?.talk_until && +me.talk_until > +clock.now() ? me.talk : null;
  const data = talk ? me.talk_data : null;
  const mine = await q(`select b.*, s.starts_at, s.place from bookings b join slots s on s.id=b.slot_id where b.phone=$1 and b.status in ('held','confirmed','offered','waiting') and s.starts_at > $2 order by s.starts_at`, [phone, clock.now()]);
  const real = mine.filter((b) => b.keeper !== core.HALFWAY);

  if (/^(menu|\?|help|info)$/.test(low)) return `Pells Keeper School booking line. Text OPEN for times, a day and time to grab a spot, or DROP to give one back. Questions: Laurie, ${LAURIE}. STOP ends texts. Msg rates may apply.`;
  if (/^(take|pass)\b/.test(low)) {
    const b = real.find((x) => x.status === 'offered');
    if (!b) return offerTimes(open, 'That spot is gone.');
    await core.parentAct(b.id, low.startsWith('take') ? 'take' : 'cancel');
    return low.startsWith('take') ? null : `OK, ${tiny(b)} goes to the next family.`; // taking it writes its own text
  }
  // Giving a spot back. Only a plain DROP does it at once; anything longer is asked about first
  const said = plain(low);
  const drop = /^drop\b(?![\s-]*off)/.test(said);
  const cant = /\b(can'?t|cannot|won'?t|unable to|not going to|not able to)\s+(make|come|be|do|attend|get)\b|\b(no longer|not coming|is sick|are sick|sick today|have to (miss|skip)|need to (miss|skip|cancel)|cancel)\b/.test(said);
  if (drop || cant) {
    if (!real.length) return 'I don\'t see a booking from this phone.';
    const menu = (lead, list) => talkTo(phone, 'drop', { ids: list.map((b) => b.id) }, 12).then(() => (list.length === 1
      ? `${lead}Give back ${list[0].keeper}'s spot ${tiny(list[0])}? Text DROP 1. To keep it, do nothing.`
      : `${lead}Which one? ${list.map((b, i) => `DROP ${i + 1}: ${b.keeper} ${tiny(b)}`).join('. ')}`));
    const nums = data?.ids && talk === 'drop' ? data.ids : real.map((b) => b.id);
    const pick = said.match(/^drop\s+(\d)[\s.!]*$/);
    if (pick) {
      const b = real.find((x) => x.id === nums[+pick[1] - 1]);
      return b ? giveBack(b) : menu('There\'s no number like that. ', real);
    }
    const ask = readAsk(body.replace(/^drop/i, ''), isoDay(clock.now()));
    const hit = ask.day || ask.time ? real.filter((b) => fits(b, ask)) : real;
    if (!hit.length) return menu('You don\'t have one then. ', real);
    const names = real.map((b) => b.keeper.toLowerCase());
    const plainDrop = drop && !leftover(ask.rest).split(' ').filter((w) => w && !names.some((k) => k.split(' ').includes(w.replace(/'s$/, '')))).length;
    return plainDrop && hit.length === 1 ? giveBack(hit[0]) : menu('', hit);
  }
  // The answer to "What's your keeper's name and grade?"
  const fresh = readAsk(body, isoDay(clock.now()));
  if (talk === 'who') {
    if (fresh.day) await core.parentAct(data.booking, 'cancel').catch(() => {}); // they've moved on to another time, so the first one goes back
    else {
      const got = readWho(body, data.keeper);
      const who = { keeper: (got.grade && got.keeper) || data.keeper || got.keeper, grade: got.grade || data.grade, ...(got.parent || data.parent ? { parent: got.parent || data.parent } : {}) };
      if (!got.keeper && !got.grade && !got.parent) return `First, your keeper's first name and grade, like: Maya 7. For questions, text Laurie at ${LAURIE}.`;
      if (who.keeper && who.grade) {
        await core.finishHold(data.booking, who);
        await talkTo(phone, null, null);
        return null; // the "held" text says it
      }
      await talkTo(phone, 'who', { ...data, ...who });
      return who.keeper ? `Thanks. What grade is ${who.keeper} in?` : 'And your keeper\'s first name?';
    }
  }
  const byId = (id) => bookable.find((s) => s.id === id);
  const wait = talk === 'wait' && /^(wait ?list|wait)\b/.test(low) && byId(data.slot);
  if (wait) return grab(phone, wait, {}, me, sid, true);
  if (talk === 'hold' && /^(yes|y|yep|yeah|ok|okay|sure)\b/.test(low) && byId(data.slot)) return grab(phone, byId(data.slot), data.who || {}, me, sid);
  // Chat, not an ask: "running 5 min late", "see you at 5", "thanks!"
  if (/\b(late|mins?|minutes|running|parking|traffic|lost)\b/.test(said)) return `This number only does bookings. Text Laurie at ${LAURIE}.`;
  if (/^(thanks|thank you|thx|ty|great|perfect|got it|👍|see (you|ya|u))\b/.test(low) || /\bsee (you|ya|u)\b/.test(said) || !/[a-z0-9]/.test(low)) return null;

  const ask = fresh;
  const pool = talk === 'which' ? data.ids.map(byId).filter(Boolean) : bookable;
  let hit = ask.day || ask.time ? pool.filter((s) => fits(s, ask)) : [];
  if (!hit.length && pool !== bookable && (ask.day || ask.time)) hit = bookable.filter((s) => fits(s, ask));
  if (ask.time || (ask.day && hit.length === 1)) {
    const free = hit.filter((s) => s.left > 0);
    const best = free.length ? free : hit;
    if (best.length === 1) {
      const slot = best[0];
      if (slot.left <= 0) { await talkTo(phone, 'wait', { slot: slot.id }); return `${tiny(slot)} is full. Text WAITLIST to get in line.\n${offerTimes(open)}`; }
      const { who, words } = whoFrom(ask, me);
      // A day, a time and nothing else is an ask. If there's any doubt, a question first
      if (ask.time && (ask.day || talk === 'which') && !words) return grab(phone, slot, who, me, sid);
      await talkTo(phone, 'hold', { slot: slot.id, who });
      const name = who.keeper || me?.keeper;
      return `Hold ${tiny(slot)}, ${kind(slot)}${name ? `, for ${name}` : ''}? Text YES and it's yours.${me ? '' : ' Msg rates may apply. STOP ends texts.'}`;
    }
    if (best.length > 1) { await talkTo(phone, 'which', { ids: best.map((s) => s.id) }); return `Which one? ${best.slice(0, 6).map((s) => `${tiny(s)} ${kind(s)}`).join(', or ')}. Text the day and time.`; }
    return offerTimes(open, 'That time isn\'t on the schedule.');
  }
  if (ask.day) {
    if (hit.length) { await talkTo(phone, 'which', { ids: hit.map((s) => s.id) }); const f = hit.filter((s) => s.left > 0); return f.length ? `${weekday(hit[0].starts_at)} has ${f.map((s) => `${clockTime(s.starts_at)} ${kind(s)}`).join(', ')}. Which time?` : offerTimes(open, `${weekday(hit[0].starts_at)} is full.`); }
    return offerTimes(open, 'Nothing that day.');
  }
  if (/\b(open|times?|avail\w*|schedule|sessions?|spots?|book\w*|week|hi|hello|hey)\b/.test(low)) return offerTimes(open);
  if (/^(ok|okay|yes|no|sure)\b/.test(low)) return null; // needs no reply
  await core.limit(`lost:${phone}`, 3, 24).catch(() => { throw new Quiet(); });
  return `I only do bookings. Text OPEN for times. For anything else, text Laurie at ${LAURIE}.`;
}
class Quiet extends Error {}
async function giveBack(b) {
  await core.parentAct(b.id, 'cancel');
  if (b.status === 'waiting') return `OK, you're off the waitlist for ${tiny(b)}.`;
  return b.texts ? null : `Done. ${b.keeper}'s ${tiny(b)} spot is given back.`; // with texts on, the "given back" text says it
}
// Who the spot is for. A brother or sister is asked about rather than booked under the first one's name and grade
function whoFrom(ask, me) {
  const rest = plain(ask.rest).replace(/\s+/g, ' ');
  const m = rest.match(/\bfor\s+(?:my (?:son|daughter|keeper|kid)\s+)?([a-z][\w'-]+)/i) || rest.match(/\bcan\s+(?!i\b|we\b|you\b|my\b|the\b)([a-z][\w'-]+)\b/i) || rest.match(/^\s*([A-Z][a-z'-]+)\s*[,.]?\s*$/);
  const got = m ? readWho(m[1]) : {};
  const keeper = got.keeper && leftover(got.keeper) ? got.keeper : null;
  const words = leftover(keeper ? rest.replace(m[1], ' ') : rest).split(' ').filter((w) => w && !(me?.keeper || '').toLowerCase().split(' ').includes(w)).join(' ');
  return { who: { keeper, grade: ask.grade }, words };
}

async function grab(phone, slot, who, me, sid, waitlist = false) {
  const same = !who.keeper || who.keeper.toLowerCase() === me?.keeper?.toLowerCase();
  const keeper = who.keeper || me?.keeper, grade = who.grade || (same ? me?.grade : null);
  await core.limit(`grab:${phone}`, 12, 24);
  const know = keeper && grade;
  if (waitlist && !know) return `To join a waitlist the first time, use ${SITE()} or text Laurie at ${LAURIE}.`;
  const b = await tx(async (sql) => {
    const [s] = await sql('select * from slots where id=$1 for update', [slot.id]);
    if (!s) throw new Say(404, 'gone', 'That session isn’t on the schedule anymore.');
    const made = await core.place(sql, s, { phone, texts: true, keeper: know ? keeper : core.HALFWAY, grade: know ? grade : null, parent: me?.parent, email: know ? me?.email : null }, { idem: `sms-${sid}`, waitlist, halfway: know ? 0 : 20 * 60_000 });
    if (know) await core.remember(sql, made);
    return made;
  });
  if (know) { await talkTo(phone, null, null); return null; }
  await talkTo(phone, 'who', { booking: b.id, keeper: who.keeper || null, grade: who.grade || null });
  const start = `${tiny(slot)} is yours while we finish up.`;
  const end = me ? '' : ' Msg rates may apply. STOP ends texts.';
  return who.keeper ? `${start} What grade is ${who.keeper} in?${end}` : `${start} Text your keeper's first name and grade, like: Maya 7.${end}`;
}

// ---------- Laurie ----------
const MENU = `Text me:
- your week, the way you email it
- YES 12 / NO 12 (add a reason if you like)
- WEEK to see who's coming
- BOOK Maya Tue 4pm (add their cell so they get a text)
- PLACE Tue Troy Park
- FULL Tue 4pm
- MOVE Tue 4pm to 5pm
- OFF Tue 4pm rain
Or use `;
const code = () => randomInt(100_000, 1_000_000);
const TRIES = 5; // wrong codes before the question has to be asked again
const POLITE_ONLY = /^(\W|thanks?|thank you|thx|please|great|perfect|sounds good|works?)*$/i;
const people = (n) => `${n} ${n === 1 ? 'family' : 'families'}`;

async function coach(phone, body, sid, me) {
  body = body.replace(/^\s*#?(\d{1,3})\s+(yes|no)\b/i, '$2 $1'); // "12 yes" is "yes 12"
  const low = plain(body).toLowerCase().trim();
  const now = clock.now();
  const today = isoDay(now);
  const talk = me?.talk_until && +me.talk_until > +now ? me.talk : null;
  const data = talk ? me.talk_data : null;
  const held = await q("select b.*, s.starts_at, s.place from bookings b join slots s on s.id=b.slot_id where b.status='held' order by s.starts_at");
  const waitingList = () => held.map((b) => `${b.n} ${b.keeper} ${tiny(b)}`).join('\n');
  const slotsNow = () => q(`select s.*, (select count(*)::int from bookings b where b.slot_id=s.id and b.status in ${core.ACTIVE}) active from slots s where s.starts_at > $1 and not s.closed order by s.starts_at`, [now]);
  const one = async (text) => {
    const ask = readAsk(text, today);
    if (!ask.day && !ask.time) throw new Say(400, 'x', 'Which session? Add the day and time, like Tue 4pm.');
    const hit = (await slotsNow()).filter((s) => fits(s, ask));
    if (hit.length === 1) return hit[0];
    if (!hit.length) throw new Say(400, 'x', 'I don\'t see that session. Text WEEK to see the list.');
    throw new Say(400, 'x', `Which one? ${hit.slice(0, 6).map(tiny).join(', ')}`);
  };

  // A code from the last message. Only someone holding this phone has seen it
  const go = low.match(/^(post|off|place|move)\s+(\d{3} ?\d{0,4})[\s.!]*$/); // too short or too long is a wrong code too
  if (go) {
    if (talk !== 'sure' || data.word !== go[1] || data.code !== +go[2].replace(' ', '')) {
      if (talk === 'sure') { const tries = (data.tries || 0) + 1; await (tries >= TRIES ? talkTo(phone, null, null) : q('update phones set talk_data=$2 where phone=$1', [phone, JSON.stringify({ ...data, tries })])); }
      return 'That code is old. Text it again from the start.';
    }
    let out;
    if (go[1] === 'post') {
      const r = await core.postWeek(data.sessions, `text-${sid}`);
      const [{ n }] = await q('select count(*)::int n from families where unsub_at is null');
      out = `Up on the site: ${[r.added && `${r.added} new`, r.updated && `${r.updated} updated`].filter(Boolean).join(', ')}.${n ? ` The Sunday email goes to ${people(n)} at 6.` : ''}`;
    } else {
      await core.changeSlots(data.changes);
      out = go[1] === 'off' ? 'It\'s off, and everyone booked has been told.' : 'Changed, and everyone booked has been told.';
    }
    await talkTo(phone, null, null); // only once it worked, so the code can be sent again if it didn't
    return out;
  }
  // YES or NO counts with a number, or all by itself. "No worries" and "OK here's the week" are not answers
  const word = low.match(/^(yes|y|yep|yeah|ok|okay|accept|no|n|nope|decline)\b/)?.[1];
  const ok = word && /^(y|ok|acc)/.test(word);
  const tail = word ? plain(body).trim().slice(word.length).trim() : '';
  const nums = tail.match(/^[\s#:.,-]*((?:\d{1,3}\b(?!\s*(?::|am\b|pm\b|[a-z]*day))[\s,&#]*(?:and\s+)?)+|all\b)/i);
  const named = word && !nums && held.filter((b) => b.keeper.split(' ')[0].toLowerCase() === tail.toLowerCase().replace(/\b(to|for)\b|[^a-z' ]/g, ' ').trim());
  const bare = word && !tail.replace(/[\s.!]+/g, '');
  if (word && (nums || bare || named.length === 1)) {
    if (bare && talk === 'sure') {
      const what = `Text ${data.word.toUpperCase()} ${data.code} ${{ post: 'to put the week up', off: 'to call it off', move: 'to move it', place: 'to change the place' }[data.word]}`;
      if (ok) return held.length ? `${what}, or answer these with the number:\n${waitingList()}` : `Almost. ${what}.`;
      if (held.length) return `Say which: NO and a number for these, or do nothing about the last question.\n${waitingList()}`;
      await talkTo(phone, null, null);
      return 'OK, I left it as it was.';
    }
    if (!held.length) return 'Nothing is waiting on you.';
    const all = /^\W*all/i.test(nums?.[1] || '');
    const list = nums && !all ? nums[1].match(/\d+/g).map(Number) : [];
    const gone = list.filter((x) => !held.some((b) => b.n === x));
    if (gone.length) return `There's no ${gone.join(' or ')} waiting.\n${waitingList()}`;
    const pick = all ? (ok ? held : []) : list.length ? held.filter((b) => list.includes(b.n)) : named.length === 1 ? named : held.length === 1 ? held : [];
    if (!pick.length) return `Which one? Add the number:\n${waitingList()}`;
    const rest = nums ? tail.slice(nums[0].length).trim() : '';
    if (!ok) {
      for (const b of pick) await core.answer(b.id, false, { reason: rest });
      return `OK. ${pick.map((b) => `${b.keeper} is told no for ${tiny(b)}`).join(', and ')}. ${pick.length > 1 ? 'Those spots are' : 'The spot is'} open again.`;
    }
    const place = rest ? await placeOnly(rest) : null;
    if (rest && !place && !POLITE_ONLY.test(rest)) return `I don't know the place "${rest.slice(0, 40)}", so nothing went out. Text YES ${pick[0].n} and the park, like: YES ${pick[0].n} Rockburn Park`;
    const other = place && pick.find((b) => b.place && b.place !== place);
    if (other) return `${tiny(other)} is set at ${other.place}. To change that first, text PLACE ${weekday(other.starts_at).slice(0, 3)} ${clockTime(other.starts_at)} ${place}. Then YES ${other.n}.`;
    const done = [], need = [];
    for (const b of pick) {
      try { const r = await core.answer(b.id, true, { place }); done.push(`${b.keeper} ${tiny(b)} at ${r.s.place}`); } catch (e) { if (e.code !== 'place') throw e; need.push(b); }
    }
    if (need.length) await talkTo(phone, 'where', { booking: need[0].id });
    return [done.length ? `In: ${done.join('; ')}. The time, place and calendar link went out.` : '', need.length ? `Where is ${tiny(need[0])}? Text the park and ${need[0].keeper} gets confirmed.` : ''].filter(Boolean).join('\n');
  }
  if (talk === 'where') {
    const b = held.find((x) => x.id === data.booking);
    const ask = readAsk(body.replace(/^place\s+/i, ''), today);
    const place = b && (!(ask.day || ask.time) || fits(b, ask)) && await placeOnly(ask.rest);
    if (place) {
      const r = await core.answer(b.id, true, { place });
      await talkTo(phone, null, null);
      return `In: ${r.b.keeper} ${tiny(r.s)} at ${r.s.place}. The time, place and calendar link went out.`;
    }
  }
  if (/^(link|sign ?in|log ?in)$/.test(low)) return `Your page: ${await core.signinLink()} It works once, for half an hour.`;
  if (/^(menu|\?|commands)$/.test(low)) return `${MENU}${SITE()}/coach`;
  if (/^(week|who|list|schedule)$/.test(low)) {
    const all = await slotsNow();
    if (!all.length) return 'Nothing is posted. Text me your week the way you email it.';
    const ids = all.map((s) => s.id);
    const who = await q("select slot_id, keeper, status from bookings where slot_id = any($1) and status in ('held','confirmed') order by created_at", [ids]);
    const lines = [];
    let day = '';
    for (const s of all.slice(0, 24)) {
      const d = `${weekday(s.starts_at).slice(0, 3)} ${shortDate(s.starts_at)}`;
      if (d !== day) { lines.push(`${d}${s.place ? ` ${s.place}` : ' (no place)'}`); day = d; }
      const names = who.filter((b) => b.slot_id === s.id).map((b) => b.keeper + (b.status === 'held' ? '?' : ''));
      lines.push(` ${clockTime(s.starts_at)} ${s.spots ? `${s.active}/${s.spots}` : 'full'}${names.length ? ` ${names.join(', ')}` : ''}`);
    }
    return `${lines.join('\n')}${held.length ? '\n? = waiting on your YES' : ''}`;
  }
  let m;
  if ((m = plain(body).match(/^(?:book(?:ed)?|add|mark)\s+(.+)$/is))) {
    const cell = m[1].match(/\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/);
    const mail = m[1].match(/[^\s@,]+@[^\s@,]+\.[a-z]{2,}/i);
    const text = m[1].replace(cell?.[0] || '\0', ' ').replace(mail?.[0] || '\0', ' ');
    const s = await one(text);
    const who = readWho(text.replace(/\b(sun|mon|tue|wed|thu|fri|sat|today|tomorrow|tonight)\w*\b.*/is, ''));
    if (!who.keeper) return 'Who is it? Like: BOOK Maya Tue 4pm';
    const place = placeFrom(text);
    try { await core.addTexted({ slot: s.id, keeper: who.keeper, grade: who.grade, phone: cell?.[0], email: mail?.[0], place, idem: `sms-${sid}`.padEnd(20, '0').slice(0, 64) }); } catch (e) {
      if (e.code === 'place') return `Where is ${tiny(s)}? Text it like: PLACE ${weekday(s.starts_at).slice(0, 3)} Troy Park. Then send the BOOK text again.`;
      throw e;
    }
    return `${who.keeper} is in, ${tiny(s)}. ${s.active + 1} of ${s.spots} taken.${cell || mail ? ' They\'ve been told.' : ''}`;
  }
  if ((m = plain(body).match(/^full\s+(.+)$/is))) {
    const s = await one(m[1]);
    await core.changeSlot({ slot: s.id, spots: s.active });
    return `${tiny(s)} shows as full now.`;
  }
  if ((m = plain(body).match(/^(?:off|call off|cancel)\s+(.+)$/is))) {
    const s = await one(m[1]);
    const why = readAsk(m[1], today).rest.replace(/\s+/g, ' ').replace(/^[\s,.-]+|[\s,.-]+$/g, '').replace(/^(because|for|due to)\s+/i, '');
    return sure('off', [{ slot: s.id, off: true, reason: why }], `Call off ${tiny(s)}? ${s.active ? `${people(s.active)} will be told${why ? `: "${why}"` : ''}.` : 'Nobody is booked.'}`);
  }
  if ((m = plain(body).match(/^move\s+(.+?)\s+to\s+(.+)$/is))) {
    const s = await one(m[1]);
    const to = readAsk(m[2], today);
    if (!to.time) return 'Move it to what time? Like: MOVE Tue 4pm to 5pm';
    const half = to.time.half || (hourOf(s.starts_at) < 12 && to.time.h >= 7 ? 'a' : 'p');
    const time = `${String(to.time.h + (half === 'p' ? 12 : 0)).padStart(2, '0')}:${to.time.m}`;
    return sure('move', [{ slot: s.id, date: to.day || undefined, time }], `Move ${tiny(s)} to ${to.day ? `${weekdayOfIso(to.day).slice(0, 3)} ` : ''}${to.time.h || 12}${to.time.m === '00' ? '' : `:${to.time.m}`}${half}m? ${s.active ? `${people(s.active)} will be told.` : 'Nobody is booked.'}`);
  }
  // A new week, or a fix to the one just sent
  const settings = (await q('select open_spots from settings'))[0];
  const week = readWeek(body, today, settings.open_spots);
  const drafting = talk === 'sure' && data.word === 'post';
  if (week.sessions.length && !/^place\b/i.test(low)) {
    const old = drafting ? data.sessions.filter((o) => !week.sessions.some((x) => x.date === o.date && x.time === o.time)) : [];
    return draft([...old, ...week.sessions].sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1)), week.skipped);
  }
  const ask = readAsk(body.replace(/^place\s+/i, ''), today);
  const place = body.length < 120 && !/\?/.test(body) ? await placeOnly(ask.rest) : null;
  if (/^place\b/i.test(low) && !place) return 'I need the day and a park or school I can recognize, like: PLACE Tue Rockburn Park';
  if (place && (ask.day || ask.time)) {
    if (drafting && !ask.time) return draft(data.sessions.map((s) => (s.date === ask.day ? { ...s, place } : s)), []);
    const hit = (await slotsNow()).filter((s) => fits(s, ask) && s.place !== place);
    if (!hit.length) return 'Nothing to change that day. Text WEEK to see the list.';
    const told = hit.filter((s) => s.place).reduce((n, s) => n + s.active, 0);
    const changes = hit.map((s) => ({ slot: s.id, place }));
    if (told) return sure('place', changes, `Change ${hit.map(tiny).join(', ')} to ${place}? ${people(told)} will be told.`);
    await core.changeSlots(changes);
    return `${hit.map(tiny).join(', ')}: ${place}.`;
  }
  if (drafting && place) return draft(data.sessions.map((s) => (s.place ? s : { ...s, place })), []);
  if (/^(thanks|thank you|thx|great|perfect|👍)/.test(low) || (word && !held.length && !talk)) return null;
  return `I didn't catch that. ${held.length ? `Waiting on you:\n${waitingList()}\nText YES or NO and the number. ` : ''}Text MENU for everything I can do.`;

  async function sure(word, changes, question) {
    const c = code();
    await talkTo(phone, 'sure', { word, code: c, changes }, 2);
    return `${question} Text ${word.toUpperCase()} ${c} to do it.`;
  }
  async function draft(sessions, skipped) {
    const c = code();
    await talkTo(phone, 'sure', { word: 'post', code: c, sessions }, 24);
    const lines = [];
    for (const [date, list] of Map.groupBy(sessions, (s) => s.date)) {
      const places = [...new Set(list.map((s) => s.place).filter(Boolean))];
      lines.push(`${weekdayOfIso(date).slice(0, 3)} ${+date.slice(5, 7)}/${+date.slice(8)}${places.length ? ` ${places.join('/')}` : ' (no place)'}: ${list.map((s) => `${+s.time.slice(0, 2) % 12 || 12}${s.time.slice(3) === '00' ? '' : s.time.slice(2)}${+s.time.slice(0, 2) < 12 ? 'a' : 'p'} ${GROUP[s.level]}${s.spots ? ` x${s.spots}` : ' FULL'}`).join(', ')}`);
    }
    const bare = sessions.some((s) => !s.place);
    const lost = skipped.filter((l) => /\d\s*(am|pm|:)/i.test(l)).slice(0, 2);
    return `I read ${sessions.length} ${sessions.length === 1 ? 'time' : 'times'}:\n${lines.join('\n')}${sessions.some((s) => s.guessed) ? `\nNo number given = ${settings.open_spots} spots.` : ''}${lost.length ? `\nCouldn't read: ${lost.map((l) => `"${l.slice(0, 40)}"`).join(', ')}` : ''}\nText POST ${c} to put it up. To fix a line, text just that line.${bare ? ' To add a place: Sat Troy Park' : ''}`;
  }
}

// ---------- Every text that arrives ----------
export async function onText({ sid, from, body }) {
  const now = clock.now();
  if (!canText(from) || !sid) return;
  const words = String(body || '').slice(0, 2000).trim();
  const fresh = await q('insert into inbound (sid, phone, at, body) values ($1,$2,$3,$4) on conflict do nothing returning sid', [sid, from, now, words]);
  if (!fresh.length) return; // the same text delivered twice
  const isCoach = from === process.env.COACH_PHONE;
  const [{ n }] = await q('select count(*)::int n from inbound where phone=$1 and at > $2', [from, new Date(+now - 24 * HOUR)]);
  if (n > (isCoach ? 200 : 30)) return; // a stuck phone or a robot: stop answering

  if (STOP.test(words)) {
    await q('insert into phones (phone, stopped_at, used_at) values ($1,$2,$2) on conflict (phone) do update set stopped_at=$2, talk=null', [from, now]);
    if (isCoach) { await write(q, 'stopped', null, null, { once: `stopped:${isoDay(now)}` }); return; }
    // CANCEL is a word the phone companies treat as STOP. A parent may have meant the booking, so Laurie hears about it
    const mine = await q("select b.keeper, s.starts_at from bookings b join slots s on s.id=b.slot_id where b.phone=$1 and b.status in ('held','confirmed') and s.starts_at > $2 order by s.starts_at", [from, now]);
    if (/^cancel$/i.test(words) && mine.length) await say(q, process.env.COACH_PHONE, 'note', `Pells: ${mine[0].keeper}'s family (${pretty(from)}) texted CANCEL. That only stops our texts. They're still booked ${mine.map(tiny).join(', ')}. Ask them which they meant.`);
    return;
  }
  const [me] = await q('select * from phones where phone=$1', [from]);
  if (/^(start|unstop)$/i.test(words)) { await q('update phones set stopped_at=null where phone=$1', [from]); return; }
  if (me?.stopped_at) { if (/^yes$/i.test(words)) await q('update phones set stopped_at=null where phone=$1', [from]); else return; }

  let reply;
  try {
    reply = await (isCoach ? coach : family)(from, words, sid, me);
  } catch (e) {
    if (e instanceof Quiet) return;
    if (!(e instanceof Say)) console.error(JSON.stringify({ text: 'failed', coach: isCoach, kind: e.code || e.name, at: String(e.stack).split('\n').find((l) => l.includes('/api/'))?.trim() }));
    reply = e instanceof Say ? e.message : isCoach ? `Something broke and nothing changed. Try again, or use ${SITE()}/coach` : `Something broke on our side. Text Laurie at ${LAURIE}.`;
  }
  if (reply) await say(q, from, 'reply', reply, { once: `r:${sid}` });
}
