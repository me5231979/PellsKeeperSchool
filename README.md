# Pells Keeper School website

A static rebuild of pellskeeperschool.com. It's plain HTML, CSS and JS, with no build step.

- `index.html`: all content (camps, training, coach, FAQ, contact)
- `styles.css`: design tokens at the top (`:root`), then one section per component
- `main.js`: mobile nav, camp filters, scroll-spy, reveal on scroll, form validation
- `assets/img/`: optimized WebP photos and the official crest (`logo.png`)

Preview by opening `index.html`, or run `python3 -m http.server`.

## Updating private training each week

Edit **`private-sessions.js`**. The schedule on the site is built from it, so there's no HTML to touch.

1. Set `weekStart` to that week's Monday (e.g. `"2026-12-14"`). Every day shows its date from it, and the "Week of" label builds itself. Only set `weekOf` to override that label.
2. For each day, set the `location` and list the `sessions`.
3. For each session, set the `time` and the `level` (`elementary`, `middle`, `high` or `all`). Then add whichever of these apply:
   - `spots: 2`: shows "2 spots left"
   - `booked: true`: shows "Booked"
   - `waitlist: true`: with `booked`, adds a Join waitlist button
   - `price`, `tag`, `about`, `label`: optional extras

Request and Waitlist open a short form (parent, phone, keeper). Parents then send it by text, email app or Gmail, or copy it. It goes to `phone` and `email`. The form can remember only the parent’s name and phone on that device for 7 days; keeper details are not stored, and a successful send clears the saved name and phone.

## Before launch, replace these

- [ ] **Camp sessions**: cards in `index.html` match the ACTIVE listing as of Oct 2026. Add new sessions as `<article class="camp">` cards; each hides itself after its `data-end` date.
- [x] **Registration**: every CTA links to ACTIVE (`campscui.active.com/orgs/PellsKeeperSchool`). No on-site sign-up.
- [x] **Email**: pellsgkschool@gmail.com
- [x] **Social links**: Instagram in the footer and contact section.
- [ ] **About & testimonials**: copied from the old site. Confirm wording and the career timeline with Laurie.

## Hosting and SEO

- Hosted on Vercel (`vercel.json` sets the security and caching headers, including Content-Security-Policy). Browsers always re-check HTML, CSS and JS, so there are no version tags to bump.
- `.vercelignore` keeps `CLAUDE.md` and `README.md` off the public deployment.
- The site address `https://pellskeeperschool.com/` appears in `index.html` (canonical, link-preview tags, business details), `robots.txt` and `sitemap.xml`. If the domain changes, find and replace it.
- Upcoming camps are published to Google as events, built automatically from the camp cards.
- Vercel Web Analytics: switch it on under Project → Analytics. The script tag is already on the page.
