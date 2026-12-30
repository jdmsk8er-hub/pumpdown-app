# Pumpdown Refrigeration

React + Vite app, Supabase (auth + database), Netlify (hosting + AI function).

## AI assistant setup (Netlify)
Site configuration -> Environment variables -> add:
- `ANTHROPIC_API_KEY` = your key from console.anthropic.com (keep it secret, never put it in the code)
- optional `AI_MODEL` (default `claude-sonnet-5-5`)

Then trigger a deploy. Until the key exists the chat falls back to basic answers.

## Database migrations (run in order in the Supabase SQL Editor)
v3, v4, v5, v6, v7, v8. Run a new migration BEFORE uploading the matching app version.
v6 added controllers (no longer used by the app). v7 replaces its caps with circuit caps:
200 circuits per location plus a pooled total per plan (600 / 1,800 / 6,000), and adds report counts.

## Email invites (Netlify environment variable)
`netlify/functions/send-invite.mjs` (path /api/send-invite) emails the invite link through Resend.
Add `RESEND_API_KEY` (a Resend key with sending access; keep it secret, never in the code).
Optional: `INVITE_FROM` (default "Pumpdown Refrigeration <no-reply@pumpdownrefrigeration.net>"), `APP_URL`.
Without the key, the app says email isn't set up and the copy-link and text options still work.

## Notes
- v8 adds Updates (notes + photos per case/RTU; private `case-photos` storage bucket), refrigerant per rack, and invite send tracking.
- Elevation is no longer stored; the assistant asks for it when a pressure calculation needs it.
- The website link in the header is the SITE_URL constant at the top of src/App.jsx.


## v9 — join a team with an existing account
Run `pumpdown-migration-v9.sql` in the Supabase SQL editor (safe to repeat), then upload this folder's contents.

- Someone who already has a package opens a team invite link, signs in, sees a consent screen, and joins. Their package ends; their locations and people come along and become visible to the team above.
- If the team has no room (locations, circuits, supervisor seats, technician seats) the request waits. The team sees a card with what's over and can remove people, ask for space, check again, or decline. It completes by itself once there is room.
- Leave team (menu) and Remove from team (member page) are new. Remove lets you either keep their locations or let them take them.
- Add-on space is granted by hand while in beta (no Stripe yet):
  `update public.profiles set extra_locations = 10 where id = '<contractor id>';` — also `extra_circuits`, `extra_supervisors`, `extra_seats` (technicians).
- See who asked for space: `select * from public.join_requests where space_requested_at is not null and status = 'pending';`
- UI lives in `src/JoinTeam.jsx` (consent + waiting banner) and the Team / Member / Leave screens in `src/App.jsx`.

## v10 — Team page for everyone, promo codes, Terms & Privacy
Run `pumpdown-migration-v10.sql` first (safe to repeat), then upload this folder's contents.

- **Team page** is in the menu for everyone. Technicians see the people above them and the technicians beside them (names and roles only), and "Leave this team" lives there. Anyone above a person can remove them from their member page.
- **Promo codes** give free access with no card and no trial clock (`profiles.comped`). Make codes in the Supabase SQL editor:
  `select * from public.make_promo_codes('supervisor', 5, 'Tech friends', 1);`  (plan, how many, a note, uses per code)
  Stop a code: `update public.promo_codes set active = false where code = 'PD-XXXX-XXXX';`
  Take free access away: `update public.profiles set comped = false, plan = null, subscription_status = 'incomplete' where id = '<user id>';`
  See who used what: `select * from public.promo_redemptions;`
- **Terms and Privacy** are static pages in `public/terms.html` and `public/privacy.html` (served at /terms.html and /privacy.html). The effective date and contact email are in `src/legal.js` and at the top of each page. New sign-ups tick a box; existing users see a one-time "I agree" screen. Bump `TERMS_VERSION` in `src/legal.js` to make everyone re-accept after a real change.
- The contact email in the legal pages is support@pumpdownrefrigeration.net. Make sure that address actually receives mail before launch.

## v11 — Stripe billing, technicians under a supervisor

**Order:** (1) run `pumpdown-migration-v11.sql` in the Supabase SQL Editor (safe to run twice), (2) upload the zip contents to GitHub, (3) Netlify builds.

**Netlify environment variables** (add them yourself, never paste keys in chat):
- `STRIPE_SECRET_KEY` (test key `sk_test_…` while testing, live key later)
- `STRIPE_WEBHOOK_SECRET` (`whsec_…` from the webhook endpoint below)
- `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API → the *secret* key; server-side only)
- Optional: `APP_URL` (default `https://app.pumpdownrefrigeration.net`), `AI_TOPUP_MICRO` (default 3000000 = about $3.00 of AI)

**Stripe setup (test mode first):**
- Products with lookup keys: `technician_monthly` ($9.99), `supervisor_monthly` ($24.99), `contractor_monthly` ($50), `extra_tech_monthly` ($5 recurring monthly), `ai_topup_5` ($5 one-time).
- Customer portal: update payment method, invoice history, cancel at end of period, plan switching OFF (the app handles plan changes), Terms and Privacy links.
- Webhook endpoint `https://app.pumpdownrefrigeration.net/api/stripe-webhook`, events: `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `checkout.session.completed`.

**Billing mode switch** (SQL Editor):
- `update app_settings set value='stripe' where key='billing_mode';` card-required 7-day Stripe trial. Promo codes still work.
- `update app_settings set value='beta' where key='billing_mode';` no-card beta trial (default).

**Rules built in:** comped accounts are never touched by Stripe; joining a team cancels the person's own subscription (queued, swept hourly); one trial per account, plus one per card in live mode; invited technicians never pay; the shared technician pool is split however the contractor wants and a technician can be moved between supervisors; removing a supervisor keeps their technicians on the team under the person who removed them.

**Terms/Privacy** were rewritten for Pumpdown Software LLC and billing (version `2026-12-15`, everyone re-accepts on next sign-in). Have a flat-fee lawyer or the Colorado SBDC look at them before going live.

**Don't** re-run `pumpdown-setup.sql` once real customers exist. It drops and rebuilds everything.

## v12 — notification bell
Run `pumpdown-migration-v12.sql` first (adds `note_reads`, safe to run twice). The bell now has **Alarms** and **Recent notes** (notes your teammates added to cases in the last 14 days). Each has Acknowledge, Delete/Remove, Acknowledge all, and Clear all. Deleting an alarm is permanent for the whole team. Removing a note only clears it from your own bell; the note stays on the case. Acknowledged/removed notes are remembered per person.

## v13–v17 — blizzard background (v17: 5,000 dim white flakes on desktop, 2,500 on phones)
The dot-wave background is now a drifting blizzard that slowly spins around the whole screen and gets gently stirred by the cursor (or your finger on a phone) only while it is moving. It pauses when the tab is hidden and shows a still frame if the device asks for reduced motion. No SQL needed; v13 includes everything in v12.

## v18 — faster billing changes
Plan switches and extra-seat changes now update the database right when Stripe confirms them (the webhook still arrives afterwards as a backup), so the screen updates in a second or two. Coming back with the browser's back arrow from Stripe now reloads the page fresh. No SQL needed.

## v19 — upgrades are charged right away
Mid-cycle changes: moving to a pricier plan or adding seats charges the difference immediately (and is refused if the card fails). Moving down or removing seats puts a credit on the next invoice. During a free trial nothing is charged for a change. No SQL needed.

## v20 — prices match Stripe
Contractor shows $49.99, extra seat $4.99, AI top-up $4.99 (display only; the real prices live in Stripe). No SQL.

## v21 — new logo everywhere
New pd mark and wordmark: favicon, home-screen icon (apple-touch-icon + manifest), sign-in screen, app header, and the logo banner on invite emails. Files are in `public/` (favicon.svg, favicon-32.png, apple-touch-icon.png, icon-192.png, icon-512.png, lockup.png, email-header.png). The invite email loads `https://app.pumpdownrefrigeration.net/email-header.png`. No SQL.

## v22 — Install helper
- `src/install.js` + `src/InstallPrompt.jsx`: on phones that haven't installed the app, a dismissible banner ("Put Pumpdown on your Home Screen"). Android gets a real Install button (beforeinstallprompt); iPhone gets a 3-step guide; Instagram/Facebook/TikTok in-app browsers are told to open the page in their browser first. Hidden for 14 days after "Not now", forever once installed. Menu → "Add to Home Screen" re-opens it.
- `public/sw.js`: a do-nothing service worker (caches nothing) so Android treats the app as installable. `netlify.toml` serves it with no-cache. Registered in `src/main.jsx`.

## v23 — Owner dashboard + link-source tracking
- Run `pumpdown-migration-v13.sql` first (adds `admins`, `site_visits`, `is_admin()`, `admin_overview()`, `admin_users()`, `log_visit()`; the last line makes the owner). Safe to re-run.
- `src/Admin.jsx`: owner-only screen. Menu → "Owner dashboard", or open `/#admin`. Buckets: Paying, Card trial, Promo code, Signed up (no card), Payment problem, Canceled, Team member. Money estimates, AI cost, trials ending in 3 days, signups per day, and a source table (site visits → app visits → signups → card → promo → paying).
- `src/track.js`: remembers `?src=` (e.g. `?src=tiktok`), sends it with sign-up as user metadata, and counts one app visit per browser session. The website (v6) does the same and passes `src` on to the app links.
- `public/privacy.html`: one line added about source tracking.

## v24 — Owner money section
- Run `pumpdown-migration-v14.sql` first (needs v13): `owner_costs`, `owner_prefs`, `admin_finance()`, `admin_cost_save()`, `admin_cost_delete()`, `admin_set_tax_pct()`. Owner-only; safe to re-run.
- `netlify/functions/admin-stripe.mjs` (`POST /api/admin-stripe`): read-only. Checks the caller is signed in AND on the owner list, then reads Stripe balance transactions + balance (sales, refunds, fees, net for this and last month, Denver time). Uses the existing `STRIPE_SECRET_KEY`; nothing new to set in Netlify.
- Dashboard: "Needs attention", one-tap shortcuts (Stripe, Mercury, Claude console, Supabase, Netlify, GitHub, Resend, Bitwarden, CO SOS), "Profit and costs" (editable fixed costs incl. yearly, AI cost, profit before income tax, optional set-aside %).

## v25: smart case analysis (no AI cost)
Run `pumpdown-migration-v15.sql` first (adds `defrost` and `alarm` columns to `readings`; safe to re-run), then upload.
`src/analyze.js` ranks cases by how long and how far they have been out of range (not just red vs amber), ignores readings taken in defrost, labels each case (SUSTAINED / PERSISTING / NEW / INTERMITTENT / RECOVERED / IN RANGE), flags drifting, stuck-probe, overcooling and stale data, and spots circuit-wide and rack-wide problems. It is plain code run in the browser. The same read is passed to the Ask Pumpdown chat as `READ:` lines.
Each report is one snapshot per case, so this works best with frequent report imports. Graph-PDF import (continuous curves) is still not built. Imports still work if the v15 SQL has not been run (the app retries without the new columns).

## v26: Superheat & PT, alarm decoder, since your last visit, service summary
No database change. Upload the zip contents and Commit changes.
- **Superheat & PT** (menu, and a button on every case): refrigerant picker, elevation from the phone (location only on tap, via Open-Meteo) or typed, superheat, subcooling, pressure/temperature lookup and a PT chart. Data is `src/ptdata.js`, from the Arkema Forane chart PPC/SDC 05-2025 (NIST REFPROP v10.0), cross-checked against Honeywell TCS-24-11-EN (R-448A, within 0.1 F), Chemours R-449A and R-513A charts, and Honeywell/Genetron R-404A points. Cells printed in inHg (vacuum) are not used; the few rows below atmosphere are computed from a fit (checked against R-134a and R-22 vacuum values, under 0.3 F). R-507A and R-407A are not in the source chart, so they are not in the tool.
- **The Ask Pumpdown chat now uses the same table** (`netlify/functions/_lib/refrigerants.mjs`), so the chat and the screen agree. R-507A, R-407A, R-290 and R-744 still use the old curve fits and the chat labels them as estimates.
- **Alarm decoder** (menu): Danfoss AK-CC55 codes from user guide BC364229688105en-010301 (2026.05), explained in plain English with common causes and what to check, plus general alarm types for any controller. Emerson and Carel codes are not included yet.
- **Since your last visit** (location page): what changed since you last opened that location on this device (new reports, cases that got worse or better, new notes and photos). A visit ends after 30 quiet minutes. The timestamp is kept on the device only.
- **Service summary** (location and case pages): copy, share or email a plain-text summary with your own "what I did" line.

## v27: Owner dashboard email masking
Emails on the owner dashboard are hidden by default (j***@g***). Tap **Show emails** at the top to reveal, **Hide emails** to cover again. It resets to hidden every time the page opens. This is a display mask for screen recording, not encryption. No SQL.

## v28: 7 more refrigerants in Superheat & PT (18 total)
Added R-407A, R-507A, R-454A, R-454C, R-744 (CO2), R-290 and R-600a. Every fluid now names its own published source on screen (`PT_SOURCES` in `src/ptdata.js`), with its cross-checks.
- R-407A, R-507A: Arkema Forane thermodynamic tables (REFPROP 9.0), psia converted to psig. Match Arkema's psig charts within 0.1 psi.
- R-454A, R-454C: Solstice Advanced Materials pressure-based charts converted to temperature rows. The lower temperature at a pressure is bubble, the higher is dew. Checked against National Refrigerants, Hudson and an independent REFPROP 10 sheet.
- R-744: Carrier Transicold chart (every 2 F), checked against Hudson. Subcritical only (87.8 F critical point).
- R-290, R-600a: Nu-Calgon EcoPure chart, checked against Hudson. The R-600a 125 F cell in the source is a misprint and is left out.
- The chat calculator now uses the same table for all of them (old curve fits retired). CO2 above its critical point returns a clear error.
- Data is built by `ptdata/gen2.py` and checked by `ptdata/validate2.py` (not shipped in the app zip). No SQL.


## v29
- Owner dashboard: a count of 0 is no longer yellow. Zero payment problems / canceled / signed-up-no-card show green, other zero counts show neutral.
- A $0 fixed-cost line (a free plan) is shown normally, and the "cost line is still $0" warning is removed.
- No SQL.

## v30
- Case graph: drag across the graph to zoom in (mouse: click and drag; phone: drag sideways, up and down still scrolls). Works on Day, Week and Month, and you can zoom in again inside a zoom.
- "Reset zoom" button next to Day / Week / Month, or double-click the graph. Changing Day/Week/Month or opening another case resets it.
- The time labels follow what is on screen (clock times when zoomed to a day or less, day + time up to 4 days, then days / dates). The vertical scale tightens when zoomed.
- Rack-mate compare follows the same zoom. No SQL.


## v31: US and metric units
No SQL and no new Netlify variables. Upload the zip contents and Commit changes.
- Menu -> **Units & converter**: US or Metric in one tap, or set each one: °F / °C, psig / psia / kPa gauge / kPa abs / bar gauge / bar abs, ft / m. The same picker is on the Superheat & PT screen. New devices start in US units.
- **Nothing in the database changed.** Readings are still stored in °F, and the PT math still runs in °F and psig. `src/units.js` converts what is shown and typed. The choice is saved per device, not per account.
- Covers case, rack and location screens, the graph, briefing, alarms, service summary, Superheat & PT and its chart (2°C steps in metric). Warning / critical limits are the same real temperatures (+2°F / +6°F, shown as +1.1°C / +3.3°C). In °C, readings show "°C" so they can't be mistaken for °F.
- Rack suction and condenser always show as gauge pressure, because the app doesn't store a location's elevation. Notes people typed are left alone.
- **Imports:** Danfoss report PDFs in °C / kPa / bar are read and converted. CSV previews show which unit the file is in, with a °F / °C switch to check before saving. CSVs with ; columns and decimal commas work.
- **Assistant:** the calculator tools take and return US or metric (`_lib/refrigerants.mjs`), so the AI never converts pressures itself.
- **Quick converter:** pressure, vacuum, temperature, temperature difference, length, weight, capacity, airflow, air speed, volume.

## v32: graph counts back from the last update
No SQL. Day / Week / Month on a case graph now end at that case's newest reading instead of the current time, so a case with older data no longer shows a blank graph. A small red "Last update" line above the graph gives the date and time of that reading. Rack-mate compare uses the same window. Includes everything in v31.


## v33: legal pages, consent, one-tap cancel, accessibility
No SQL. Upload the zip contents and Commit changes. Everyone sees the "I agree" screen once (`TERMS_VERSION` is now 2026-12-23).
- **Pages:** terms.html and privacy.html updated to match what the code does; refunds.html, cookies.html and accessibility.html are new.
- **Consent before the monthly charge:** a tick box sits by the start buttons and the server refuses checkout without it. The time they agreed is saved on the Stripe subscription (`autorenew_agreed_at`).
- **One-tap cancel:** Menu -> Package and billing -> Cancel subscription ("Keep my subscription" undoes it). Needs nothing new in Stripe.
- **Terms email:** each new subscriber is emailed the price, renewal and how to cancel (`_lib/ack.mjs`, uses the existing `RESEND_API_KEY`).
- **New optional Netlify variables:** `BUSINESS_ADDRESS` (shown at the bottom of emails), `STRIPE_TAX` = `on` (turns on Stripe Tax at checkout; set up Stripe Tax first or checkout will fail).
- **Elevation lookup** moved from Open-Meteo (its free service bars apps with subscriptions) to the US Geological Survey. US locations only; anyone else types it.
- **Fonts** are served from public/fonts instead of Google. **Link source** is forgotten after 30 days, and nothing is counted when a browser sends Global Privacy Control or Do Not Track.
- **Accessibility:** keyboard use, linked labels, real dialogs, stronger contrast, and a switch to pause the moving background.

## v35: delete fix, simpler menu (includes everything in v33)
No SQL. The menu went from a long list to five choices plus "Settings and help" (`src/Menu.jsx`). Locations, Tools and Team open a second level that slides in while the first steps back.
Rows pulse when tapped, signing out asks for a second tap, and pulling past an edge stretches and springs back. Swipe left closes, swipe right goes back. All motion stops for "reduce motion" or "Pause moving background".

**Fix:** deleting a location crashed to a blank page. It now returns to the page you were on before that location. If a teammate deletes something you have open, the app steps back instead of crashing.

## v36: Recently deleted
**Order:** (1) run `pumpdown-migration-v16.sql` in the Supabase SQL Editor (safe to run twice, changes no existing data), (2) upload the zip contents and Commit changes.
- Deleting a location now keeps a full copy for 30 days (racks, circuits, readings, alarms, notes, photos). Menu -> Locations -> Recently deleted has **Restore** and **Delete forever**.
- The database makes the copy itself, so it works no matter which screen or app version does the deleting. Package limits still apply when restoring. Deleting a whole account keeps nothing.
- `netlify/functions/archive-sweep.mjs` runs hourly and removes expired copies and their photos. It uses the existing `SUPABASE_SERVICE_ROLE_KEY`.
- "Units & converter" is now "Conversion Table".

## v37: AI limits can't be beaten
**Order (different from usual):** (1) upload the zip contents and Commit changes, wait for Netlify to say Published, (2) run `pumpdown-migration-v17.sql`. The AI chat is off between the two steps, on purpose.
- The cost of an answer is set aside before the AI call and corrected after. Sending many questions at once no longer gets past the limits. Two questions at a time per person, 8 a minute.
- If the cost can't be saved, the amount set aside is charged. If it can't be set aside, there is no AI call.
- Only the server can write to the AI meter. `ask.mjs` now needs `SUPABASE_SERVICE_ROLE_KEY` (already in Netlify for billing).
- All free trials together share $5.00 of AI per 24 hours. Change it: `update app_settings set value='10000000' where key='ai_trial_daily_micro';` (1,000,000 = $1.00)

## v38: move the graph marker on a phone
No SQL. Includes v37 (if v37 and `pumpdown-migration-v17.sql` are already live, just upload this).
- On a touch screen, dragging across a case graph moves the marker. To zoom, tap **Zoom**, then drag across the part you want. It switches itself off after each zoom.
- With a mouse nothing changed: hover shows the marker, click and drag zooms.
