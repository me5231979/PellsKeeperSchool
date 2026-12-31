# Pells Keeper School website

Marketing site with online booking for Pells Keeper School, a goalkeeper-only training school in Howard County, Maryland, run by Laurie Pells George. It is plain HTML, CSS and JS with no build step, plus a small server part in `api/` for booking, hosted on Vercel from the `main` branch.

The person asking for changes is usually Laurie, who is not a developer. Keep replies short and plain. Confirm what changed in a sentence or two, with no code talk.

## Files

| What | Where |
|---|---|
| Weekly private training schedule | `private-sessions.js` (the only file that changes weekly) |
| Camp cards, About, FAQ, testimonials, all page text | `index.html` |
| Styles (colors and fonts are tokens at the top in `:root`) | `styles.css` |
| Filters, schedule rendering, nav | `main.js` |
| Online booking, emails, texts and Laurie's page | `api/`, `app/`, see `BOOKING.md` |
| Photos and logo | `assets/img/` (WebP, max 1600px wide) |

## Common requests

**Private sessions** ("Tuesday 5pm is booked", "add Thursday 6pm HS, 3 spots", "new week"): edit `private-sessions.js` only. The format is documented at the top of that file.
- `level` is a training group: `yellow` (Learning, typically gr. 3–5), `red` (Growing, gr. 6–8), `black` (Perfecting, gr. 9–12), or `all`. If Laurie says elementary / middle school / HS, use yellow / red / black.
- Open: no extra field. Spots left: `spots: 2`. Full: `booked: true`. Full with a waitlist: `booked: true, waitlist: true`.
- For a new week, set `weekStart` to that week's Monday (`"2026-12-14"`) and replace every day's sessions. Each day then shows its date (e.g. "Monday 12/14"), and the "Week of" label builds itself.
- A session somewhere other than the day's place: add `location: "SAC"` to that session.
- Days that have passed come off by themselves. When the whole week has passed, the site shows "Ask for this week's times" until `weekStart` changes.
- Never add coach or player names. Every private session is with Laurie.
- Day notes go in `note`, kept short and public-facing. Leave out personal details.

**Camps**: each camp is an `<article class="camp">` card in the `#camps` section of `index.html`.
- Copy an existing card and change the date badge, title, When, Where (keep the Google Maps link), Ages, price and note.
- Set the data attributes. They drive auto-hiding, Add to calendar and the Google event listing:
  - `data-cat`: `half`, `full` or `boot`
  - `data-date`: first day, `YYYY-MM-DD`
  - `data-end`: last day. The card hides itself after this date.
  - `data-time`: `"09:00-12:00"` (24-hour)
  - `data-first-time` (optional): the first day's hours, when that day runs at another time
  - `data-repeat` (optional): `"daily:2"` for 2 days in a row, or `"weekly:SU:2027-03-14"` for weekly until that date
  - `data-swap` (optional): `"2027-02-14:2027-02-13"` when one weekly session moves to another day (skipped day, then new day)
  - `data-venue`: full address, used for the calendar and map
  - `data-price`: a number, e.g. `"155"`
- Every Register button links to the ACTIVE registration URL already used on the page. There is no on-site sign-up.

**Testimonials, FAQ, About**: edit the matching section in `index.html`. Keep quotes in the family's own words.

**Once Laurie's page is on**, the week isn't edited in `private-sessions.js`. Laurie runs it at `/coach` from her phone, and that file is only the fallback.

## Rules

- Contact email is `pellsgkschool@gmail.com`. Every email link pre-fills a body that asks for the parent's name and best phone number. Booking phone (call/text) is `(908) 338-7026`. Instagram is `@pellsgkschool`.
- Keep the existing look: brand red, black, Maryland gold; Barlow Condensed headings; Inter body text. Reuse existing classes and don't add new libraries or frameworks.
- Every `<svg>` needs `width` and `height` attributes. Every image needs `alt` text, `width` and `height`.
- Never put a family's name, email or number in this repo. It's public. Made-up ones only, in tests.
- Don't invent facts (dates, prices, credentials). If something is unclear, ask Laurie.

## Before saving

1. Run `node --check private-sessions.js && node --check main.js`. A syntax error blanks the schedule.
   If anything in `api/` or `app/` changed, run `npm test` too (see `BOOKING.md`).
2. If a browser is available, open `index.html` and check that the changed section renders with no console errors at desktop and phone widths.
3. There are no cache version tags to bump; Vercel serves fresh HTML, CSS and JS.
4. Commit with a short message that says what changed (e.g. "Private: Tue 5pm booked").

## Going live

Vercel publishes `main` automatically and builds a preview link for any other branch. If the change was made on a working branch, tell Laurie it's ready to preview. When she says it looks good, or asks to publish, merge it into `main`.
