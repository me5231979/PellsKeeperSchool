# Laurie's page, and online booking

There are two switches, and the first works on its own.

1. **Laurie's page** (`/coach`): with `DATABASE_URL` and `BOOKING_SECRET` set, Laurie runs the weekly schedule from her phone and the site shows it within seconds. Families ask for a spot on the site, her phone gets an alert, and she approves or declines. No emails or texts are sent by the site. Until a phone of hers is signed in, the Request form opens the family's own texts or email, as before.
2. **Online booking**: add `BOOKING=on` and the rest of the list below. `/coach` becomes the full week, on the same schedule.

## Laurie's page on its own

| What | Where |
|---|---|
| The page | `coach.html`, `app/board.js` |
| Reading "3 pm is booked" and a pasted week, by fixed rules | `api/_lib/hear.js`, `api/_lib/read-week.js` |
| Making a change, the log, Undo | `api/_lib/board.js` |
| Setup links and phones | `api/_lib/door.js` |
| A family's request, and giving it back | `api/_lib/asks.js`, `app/hold.js`, `booking.html` |
| Alerts (web push) | `api/_lib/push.js`, `sw.js`, `app/coach.webmanifest` |

- She sees every change with its day and date and presses Yes. A tap on a time changes it right away, with Undo.
- Each change names the version it was looking at. If another phone got there first, nothing is changed and she's told.
- The public list is kept by Vercel for 5 seconds. If the database can't be reached, Vercel hands out the last good list for up to two weeks, and after that the site uses `private-sessions.js`.
- **Requests:** asking holds the spot with the session's row locked. It stays held until she answers or the session starts; one reminder goes out after three hours in the daytime. The family sees the answer on its own page and in “Your requests” on the schedule. At most 15 unanswered at once.
- **Players by name:** “add Emma to Monday 4 pm”, “Emma cancelled Monday 4 pm”, or tap the session. `slots.spots` is every spot there is; her page and the site show what's left once names are counted. Names never go in `/api/week` or in an alert, and are deleted 30 days after the session.
- **Alerts** need the page on the iPhone's home screen, iOS 16.4 or newer, and a yes from her. The key pair comes out of `BOOKING_SECRET`; changing it means turning alerts on again.
- Nothing she types is kept, only our own words for what changed. The email to families opens in her own mail app; no addresses come near this site.
- Until the first week is posted, the site goes on showing `private-sessions.js`.

**Switching it on:** make the Neon project, run `schema.sql`, set the two settings and `CRON_SECRET` (for the reminder and the 30-day clean-up) for Production, and publish. Then `node tools/owner-link.mjs https://SITE` prints the owner's own setup link and one line of SQL to run. The owner opens the link, then **Phones > Make a setup link for Laurie**.

**A setup link** is good for a week, and for one day after it's first opened. It works more than once in that day because an iPhone keeps Safari and a home-screen icon apart. **Lost phone:** Phones > Switch off, then make a new link.

# Online booking

Families hold a spot from the site, the Sunday email or a text. Laurie says yes or no from a text, an email or `/coach`. One table (`slots`) feeds the site, the email and the texts, so they always show the same times.

## How it runs

| What | Where |
|---|---|
| The rules: holding, accepting, waitlist, moving, the half-hour clock | `api/_lib/core.js` |
| Reading and answering texts | `api/_lib/texts.js` |
| Words of every email and text, and sending them | `api/_lib/mail.js` |
| Reading the week Laurie pastes | `api/_lib/read-week.js` |
| Calendar holds | `api/_lib/calendar.js` |
| Tables | `api/_lib/schema.sql` |
| The booking sheet on the home page | `app/hold.js` |
| A family's booking, Laurie's answer, Laurie's week | `booking.html`, `answer.html`, `coach.html` with `app/*.js` |

If booking isn't switched on, or the database can't be reached, the home page shows `private-sessions.js` and the old Request form.

## Rules worth knowing

- A tap holds the spot at once. The session's row is locked while that happens, so the last spot goes to one family.
- The first time an email address books, the spot is held at once, but the family has 2 hours to tap a button in their email. Laurie is asked after that. Addresses on her list, or that have done it in the last 30 days, skip this. New addresses can hold 12 spots at once between them, so nobody can fill a week with invented bookings.
- The form never says whether a keeper is already booked. It answers the same, and the family's own inbox gets the note.
- Laurie has 12 hours, and if that runs out overnight, until 9 AM. No answer counts as a yes if the session has a location. Both are in Settings on `/coach`.
- Nothing is confirmed without a location.
- Online booking closes 2 hours before a session.
- A freed spot goes to the waitlist first. That family has 3 hours, or until 10am if it's night.
- Links in messages only show a page. Something changes when a person presses a button, so a mail scanner can't answer for anyone.
- Family details are deleted 30 days after the session. The words of incoming texts are dropped after a day.
- By text, YES or NO counts only with a number, a keeper's name, or all by itself. Anything longer is never taken as an answer. Big changes need the six-digit code from the last text, which only Laurie's own phone has seen. Five wrong ones end it.
- A parent's text books at once only when it's a day, a time and nothing else. Otherwise it asks first.
- Texts stop at `TEXT_CAP` parts a day (150), so a flood can't run up a bill. Emails carry on.

## Switching it on

`privacy.html` describes the small version. Before `BOOKING=on`, bring back the words about emails and texts, and the Text terms: they're in commit 927ef48.

1. Make a Neon project for the live site and run `api/_lib/schema.sql` in it. Running it again is safe.
2. In Vercel, Settings > Environment Variables, Production only, add the list below.
3. Merge to `main`. Vercel starts the half-hour clock from `vercel.json`.
4. On Laurie's phone, open `https://SITE/coach` and press Email me my link, or text LINK to the booking number. The link works once, for half an hour, and that phone stays signed in.
5. On `/coach`, paste the family list, then the week.

| Name | What |
|---|---|
| `DATABASE_URL` | Neon's pooled address, ending `?sslmode=verify-full` |
| `BOOKING` | `on`. Without it only Laurie's page runs |
| `BOOKING_SECRET`, `CRON_SECRET` | Two different random strings: `openssl rand -hex 24` |
| `SITE_URL` | `https://pellskeeperschool.com`, no slash at the end |
| `COACH_EMAIL`, `COACH_PHONE` | Where Laurie's requests go. Phone as `+19085550123` |
| `MAIL_MODE` | `live`. Anything else writes emails down and sends nothing |
| `RESEND_API_KEY`, `MAIL_FROM` | From Resend, after the domain is verified. `Pells Keeper School <bookings@pellskeeperschool.com>` |
| `MAIL_ADDRESS` | The postal address the law wants at the bottom of the Sunday email |
| `TEXT_MODE` | `off` until the number is approved, then `live` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | From Twilio. In Twilio, point the number's incoming messages at `https://SITE/api/sms`, and put the same address in the fallback box so a text is tried twice |

## When something goes wrong

- **A message didn't get through:** it's tried 6 times over about 17 hours, then shows on `/coach` with the family's number to text. Messages stuck for over an hour show there too.
- **Laurie texts STOP or CANCEL by accident:** phone companies block the number. She gets an email about it, `/coach` says so, and START turns it back on.
- **Laurie loses the phone:** the owner opens `/coach` and presses Switch off under Phones, or runs `update devices set off_at=now()` to sign every phone out. She asks for a new link on the next one.
- **A link got out:** changing `BOOKING_SECRET` ends every link already sent. Families still have their emails.
- **Turn booking off:** remove `DATABASE_URL` and redeploy. The home page goes back to the Request form.
- **Undo a release:** in Vercel, Deployments, pick the one before and press Instant Rollback.
- **Logs** hold an id and the kind of error, never what a family typed.

## Working on it

`npm install`, then a Postgres on this computer and `DATABASE_URL=… npm test`. The tests wipe their database, and refuse any whose name doesn't have `_test` in it. `node test/story.js` prints a whole week as texts, and `node test/soak.js` has everyone press everything at once for 20 seconds. `npm run dev` runs the site at localhost:3000.

On a preview nothing is really sent. `/phones` has pretend phones and an inbox to try it with. They need `STANDIN=1` on a preview or on this computer (`npm run dev` sets it), and stay shut everywhere else. Never set `STANDIN` for Production.
