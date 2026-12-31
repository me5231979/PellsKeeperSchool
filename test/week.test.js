import test from 'node:test';
import assert from 'node:assert/strict';
import { readWeek, placeFrom } from '../api/_lib/read-week.js';
import { eastern, clockTime, isoDay } from '../api/_lib/time.js';

const short = (r) => r.sessions.map((s) => `${s.date} ${s.time} ${s.level} ${s.spots}${s.place ? ` @${s.place}` : ''}`);

test('reads a week with places in the headings', () => {
  const r = readWeek(`Hello! Busy weekend.
Here we go:

*Tomorrow Saturday Covenant Park*
8am 5th-7th. room for 2
9am Middle School, room for 1

*Sunday Covenant Park*
8am Elementary room for 1

*Monday Troy Park*
4pm HS open

*Tuesday *
4pm HS open Troy Park
6:15 booked elementary waitlist...let me know if interested at SAC`, '2026-11-27');
  assert.deepEqual(short(r), [
    '2026-11-28 08:00 red 2 @Covenant Park', '2026-11-28 09:00 red 1 @Covenant Park', '2026-11-29 08:00 yellow 1 @Covenant Park',
    '2026-11-30 16:00 black 5 @Troy Park', '2026-12-01 16:00 black 5 @Troy Park', '2026-12-01 18:15 yellow 0 @SAC']);
});
test('reads dated headings, skips camps and birthdays', () => {
  const r = readWeek(`Winter Break Camp Dec 27 and 28th 9am-4pm Indoors Sports World. There is still room!!

Tuesday Dec 29th
11am HS session room for 4
12pm open

Wednesday Dec 30th
9am open
Boot Camp 2-5pm!! Get on the waitlist if interested.

Friday, Jan 1st
9am open

Sunday Jan 3rd A birthday!!
8am open
10am college group
SPACE AVAILABLE IN BOOTCAMP OPEN TO 8TH Grade-COLLEGE. REGISTER HERE!!!`, '2026-12-26');
  assert.deepEqual(short(r), ['2026-12-29 11:00 black 4', '2026-12-29 12:00 all 5', '2026-12-30 09:00 all 5', '2027-01-01 09:00 all 5', '2027-01-03 08:00 all 5', '2027-01-03 10:00 black 5']);
  assert.equal(r.sessions[5].label, 'College group');
});
test('a day named twice is the next one', () => {
  const r = readWeek('Sunday Troy Park\n3pm HS room for 3\nMonday\n4pm open\nSunday the 29th\n8am Elementary', '2026-11-22');
  assert.deepEqual(r.sessions.map((s) => s.date), ['2026-11-22', '2026-11-23', '2026-11-29']);
});
test('never invents a session from chatter', () => {
  assert.equal(readWeek('We won 4-1!\nSee you Sunday.\nCall 410 555 0123', '2026-11-22').sessions.length, 0);
});
test('finds a place it has never seen', () => {
  assert.equal(placeFrom('Sat Rockburn Park'), 'Rockburn Park');
  assert.equal(placeFrom('Tuesday at troy'), 'Troy Park');
  assert.equal(placeFrom('Sat'), null);
});
test('Eastern times are right on both sides of a clock change', () => {
  assert.equal(eastern('2027-03-13', '09:00').toISOString(), '2027-03-13T14:00:00.000Z');
  assert.equal(eastern('2027-03-14', '09:00').toISOString(), '2027-03-14T13:00:00.000Z');
  assert.equal(eastern('2026-11-01', '08:00').toISOString(), '2026-11-01T13:00:00.000Z');
  assert.equal(eastern('2026-10-31', '08:00').toISOString(), '2026-10-31T12:00:00.000Z');
  for (const [d, t] of [['2027-03-14', '18:00'], ['2026-11-01', '00:30'], ['2027-07-04', '23:45']]) { const x = eastern(d, t); assert.equal(isoDay(x), d); assert.match(clockTime(x), /am|pm/); }
});
test('a day and time on one line, and short day names', () => {
  assert.deepEqual(short(readWeek('Tues 5pm Elementary room for 4\nThurs Troy Park\n4 open', '2027-01-04')), ['2027-01-05 17:00 yellow 4', '2027-01-07 16:00 all 5 @Troy Park']);
  assert.equal(readWeek('Tuesday 12/29 Troy Park\n4pm open', '2026-12-26').sessions[0].date, '2026-12-29');
});

test('a week said in one breath still splits into its days and times', () => {
  const r = readWeek('Tuesday Troy Park 4 PM high school open 5 PM booked and Wednesday Covenant Park 4 PM elementary room for 3', '2026-12-31');
  assert.deepEqual(r.sessions.map((s) => [s.date, s.time, s.level, s.spots, s.place]), [['2027-01-05', '16:00', 'black', 5, 'Troy Park'], ['2027-01-05', '17:00', 'all', 0, 'Troy Park'], ['2027-01-06', '16:00', 'yellow', 3, 'Covenant Park']]);
});
