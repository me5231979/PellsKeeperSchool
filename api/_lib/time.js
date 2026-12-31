// Every date and time a family or Laurie sees is Eastern, whatever clock the server runs on.
export const TZ = 'America/New_York';
export const HOUR = 3_600_000;

// Tests swap this out. Nothing else in the code asks for the time.
// A preview can run some hours ahead (PREVIEW_CLOCK_HOURS), to try an evening in the morning. The live site never does.
const ahead = process.env.VERCEL_ENV === 'preview' ? (+process.env.PREVIEW_CLOCK_HOURS || 0) * HOUR : 0;
export const clock = { now: () => new Date(Date.now() + ahead) };

const parts = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'long',
}).formatToParts(d).map((p) => [p.type, p.value]));

export const isoDay = (d) => { const p = parts(d); return `${p.year}-${p.month}-${p.day}`; };
export const hourOf = (d) => +parts(d).hour;
export const weekday = (d) => parts(d).weekday;
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 24 * HOUR).toISOString().slice(0, 10);
export const weekdayOfIso = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' });

// "2027-03-14" + "09:00" on an Eastern clock -> the exact moment. Right on both sides of a clock change.
export function eastern(iso, hhmm) {
  const want = Date.parse(`${iso}T${hhmm}:00Z`);
  let guess = want + 5 * HOUR;
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(guess));
    guess += want - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  }
  return new Date(guess);
}

export const clockTime = (d) => {
  const p = parts(d);
  const h = +p.hour;
  return `${h % 12 || 12}${p.minute === '00' ? '' : `:${p.minute}`}${h < 12 ? 'am' : 'pm'}`;
};
export const shortDate = (d) => { const p = parts(d); return `${+p.month}/${+p.day}`; };
export const dayAndDate = (d) => `${weekday(d)} ${shortDate(d)}`;
// "today at 10pm", "Monday at 10am"
export const byWhen = (d, now = clock.now()) => {
  const day = isoDay(d) === isoDay(now) ? 'today' : isoDay(d) === addDays(isoDay(now), 1) ? 'tomorrow' : weekday(d);
  return `${day} at ${clockTime(d)}`;
};
