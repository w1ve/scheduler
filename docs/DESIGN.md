# Remote Radio Scheduler: design

A free, open-source booking scheduler for remote amateur radio stations,
generalised from the 7Q scheduler built for the Jeffrey Dahn Memorial
Foundation. Any club or station can create its own scheduler site at
`https://scheduler.remote.radio/<CLUBCALL>`, or self-host the same code on
their own Cloudflare account.

- Hosted service: https://scheduler.remote.radio
- Source: https://github.com/w1ve/scheduler (constant `GITHUB_URL`, one place to change)
- License: MIT. Footer on every page: "A free service from Downeast Skunkworks, Gerry Hull W1VE".

This document is the contract between the Worker (backend), the React client
and the desktop app. Field names, routes and codes below are exact.

---

## 1. Stack and layout

| Part | Technology |
|---|---|
| Backend | Cloudflare Worker (JavaScript ES modules), router: **Hono** |
| Database | Cloudflare **D1** (SQLite), one database, every row scoped by `club_id` |
| Live updates and email batching | **Durable Object** `ClubHub`, one instance per club (`idFromName(String(clubId))`) |
| Static files | Workers Static Assets (`dist/`), `run_worker_first = true` |
| Client | React 19 + Vite, single-page app, no router library (small history-API router) |
| Email | Mailgun HTTP API via `fetch` |
| Desktop display | Rust, single Windows EXE (`desktop/`), ported from the 7Q app |

```
scheduler/
  LICENSE                     MIT
  README.md                   overview, self-hosting, development
  package.json                scripts: dev, build, test, deploy, db:migrate:local
  wrangler.toml
  migrations/0001_init.sql
  worker/src/
    index.js                  fetch handler (Hono app) + export { ClubHub }
    hub.js                    Durable Object: change versions, long-poll waiters, batched emails
    db.js                     small query helpers
    auth.js                   PBKDF2 hashing, sessions, tokens, middleware
    limits.js                 D1-backed rate limiter
    mail.js                   Mailgun sender + dev outbox
    emails.js                 HTML/text email templates (inline CSS)
    i18n/emails/<lang>.json   email strings, 14 languages
    moderation.js             bad-language filter (copied from 7Q server/moderation.js)
    sanitize.js               HTML allowlist for the station information page (npm "xss")
    location.js               grid square / lat,lon parser (copied from 7Q server/location.js)
    statuses.js               status keys
    routes/global.js          /api/* (health, create club, callsign check, dev outbox)
    routes/club.js            /:club/api/* (everything for one club)
  client/                     Vite root
    index.html
    public/img/               desktop-example.png, desktop-panel.png, logo-mark.svg
    src/
      main.jsx, App.jsx (top-level router), api.js, time.js, router.js, config.js
      i18n/index.js, i18n/<lang>.json (14 languages)
      styles.css               based on the 7Q styles (same palette and fonts)
      pages/ Landing.jsx, GetStarted.jsx, Privacy.jsx, Terms.jsx, NotFound.jsx
      club/ ClubApp.jsx, Header.jsx, Login.jsx, TokenLogin.jsx, ChangePassword.jsx,
            RadioPicker.jsx, RadioStatus.jsx, DayView.jsx, MonthView.jsx, ReserveDialog.jsx,
            StationInfo.jsx, AdminPanel.jsx (+ ClubSettings, RadiosAdmin, PeopleAdmin,
            HtmlEditor), Toast.jsx
      components/ Footer.jsx, LanguagePicker.jsx
  dist/                       build output (git-ignored); wrangler serves it
  desktop/                    Rust desktop display (RemoteRadioScheduler.exe)
  test/e2e.test.js            node:test against `wrangler dev --local`
```

## 2. URL map (handled by the Worker, `run_worker_first = true`)

| Path | Result |
|---|---|
| `/assets/*`, `/img/*`, any path whose last segment has a file extension | `env.ASSETS.fetch(request)` |
| `/`, `/get-started`, `/privacy`, `/terms` | SPA `index.html` (200) |
| `/api/*` | global API (section 5) |
| `/:club` and `/:club/...` where `:club` matches `^[A-Za-z0-9]{3,12}$` and is not reserved | club routes below |
| anything else | SPA `index.html` with status 404 (client shows Not Found) |

Club routes:
- Lower or mixed case `:club` → `301` to the same URL with `:club` upper-cased (cookie paths are case-sensitive).
- `/:club/logo.png` → club logo (`image/png`, `Cache-Control: public, max-age=300`) or 404.
- `/:club/api/*` → club API (section 6). Unknown club → `404 {"error":"club_not_found"}`.
- Any other `/:club/...` → SPA `index.html`, status 200 if the club exists, else **404** (the SPA shows "Scheduler not found" with a link to https://scheduler.remote.radio).

To get index.html from assets: `env.ASSETS.fetch(new Request(new URL('/', request.url)))`, then copy it into a new Response with the wanted status.

Reserved club names (case-insensitive): `API ASSETS IMG STATIC ADMIN LOGIN LOGOUT GET-STARTED PRIVACY TERMS HELP ABOUT DOCS WWW MAIL ROOT SUPPORT DEMO INDEX DESKTOP DOWNLOAD FAVICON ROBOTS SITEMAP NULL UNDEFINED TEST`.

Security headers on every HTML response: CSP `default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`.

## 3. Data model (`migrations/0001_init.sql`)

All times are UTC epoch seconds. D1 enforces foreign keys.

```sql
CREATE TABLE clubs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  callsign      TEXT NOT NULL UNIQUE,          -- upper case, the URL segment
  name          TEXT NOT NULL,                 -- "Ourtown ARC"
  location      TEXT NOT NULL DEFAULT '',      -- "Portland, Maine, USA"
  email         TEXT NOT NULL,                 -- club contact address
  language      TEXT NOT NULL DEFAULT 'en',    -- default UI + email language
  config_html   TEXT NOT NULL DEFAULT '',      -- sanitized "Station information" page
  logo          BLOB,                          -- PNG, already scaled by the browser
  logo_updated_at INTEGER,
  created_at    INTEGER NOT NULL,
  created_ip    TEXT
);
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  callsign      TEXT NOT NULL,
  first_name    TEXT NOT NULL,
  last_name     TEXT NOT NULL,
  email         TEXT NOT NULL,
  password_hash TEXT,                          -- NULL until the super admin sets one
  role          TEXT NOT NULL CHECK (role IN ('super_admin','admin','user')),
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  UNIQUE (club_id, callsign)
);
CREATE INDEX idx_users_email ON users (club_id, email);
CREATE TABLE radios (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,                 -- "IC-7610"
  description   TEXT NOT NULL DEFAULT '',      -- "Hilltop site, 100 W, hex beam"
  active        INTEGER NOT NULL DEFAULT 1,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  status        TEXT,                          -- see section 7, NULL = not set
  status_updated_at INTEGER,
  status_updated_by TEXT,
  config        TEXT NOT NULL DEFAULT '',      -- station configuration notes, max 512
  location      TEXT NOT NULL DEFAULT '',      -- grid square or "lat, lon"
  latitude      REAL,
  longitude     REAL,
  created_at    INTEGER NOT NULL,
  UNIQUE (club_id, name)
);
CREATE TABLE reservations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id       INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  radio_id      INTEGER NOT NULL REFERENCES radios(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  callsign      TEXT NOT NULL,
  start_utc     INTEGER NOT NULL,
  end_utc       INTEGER NOT NULL,
  description   TEXT NOT NULL DEFAULT '',      -- special event, max 50
  created_at    INTEGER NOT NULL,
  UNIQUE (radio_id, start_utc)
);
CREATE INDEX idx_res_window ON reservations (radio_id, start_utc);
CREATE INDEX idx_res_user ON reservations (user_id);
CREATE TABLE sessions (
  token_hash    TEXT PRIMARY KEY,              -- SHA-256 hex of the cookie value
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at    INTEGER NOT NULL,
  can_set_password INTEGER NOT NULL DEFAULT 0  -- signed in by emailed link: may set a password without the current one
);
CREATE TABLE login_tokens (
  token_hash    TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose       TEXT NOT NULL CHECK (purpose IN ('setup','reset')),
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER
);
CREATE TABLE rate_limits (
  key           TEXT PRIMARY KEY,
  window_start  INTEGER NOT NULL,
  count         INTEGER NOT NULL
);
-- Only written when MAIL_ENABLED = "false" (local development and tests).
CREATE TABLE outbox (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    INTEGER NOT NULL,
  recipients    TEXT NOT NULL,                 -- JSON array
  subject       TEXT NOT NULL,
  html          TEXT NOT NULL,
  text          TEXT NOT NULL,
  tag           TEXT NOT NULL
);
```

## 4. Auth, roles and security

**Roles.** `super_admin` (exactly one per club: whoever created it), `admin`, `user` (operator).

| Action | super_admin | admin | user |
|---|---|---|---|
| Reserve / release own hours | yes | yes | yes |
| Release anyone's hours, book past hours | yes | yes | no |
| Radios, statuses, station config, station information page, club details | yes | yes | no |
| Create / edit / delete operators (`user`) | yes | yes | no |
| Create / edit / delete admins, promote or demote | yes | **no** | no |
| Delete the club | yes | no | no |

The super admin cannot be deleted or demoted. Admins cannot change an admin's
or the super admin's details.

**Passwords.** PBKDF2-HMAC-SHA256 via WebCrypto, 100,000 iterations (the
Workers maximum), 16-byte random salt. Stored as
`pbkdf2$100000$<salt b64>$<hash b64>`. Minimum length 8; may not equal the
user's callsign (case-insensitive). Compare in constant time. When the
callsign is unknown, still hash once against a dummy so timing does not reveal it.

**Sessions.** Random 32-byte token (base64url) in cookie `rrs_sid`,
`Path=/<CLUBCALL>`, `HttpOnly; Secure; SameSite=Lax` (omit `Secure` when
`env.DEV_MODE === "true"` so http://localhost works). Store its SHA-256 hex in
`sessions`. Lifetime 12 hours, refreshed (new expiry, same token) when less
than 6 hours remain. Every request re-reads the user row (role and flags are
never cached in the session). Logout deletes the row.

**CSRF.** Every non-GET/HEAD/OPTIONS request under `/api` and `/:club/api`
must carry `X-Requested-With: XMLHttpRequest`, otherwise `403 {"error":"bad_origin"}`.

**Emailed links.** 32-byte random token, SHA-256 stored in `login_tokens`.
- `setup` (super admin welcome): valid 7 days, single use.
- `reset` ("email me a sign-in link"): valid 1 hour, single use.
Using one creates a session with `can_set_password = 1`; the client then shows
"Choose your password" without asking for a current one.

**Temporary passwords.** New admins and operators get a random temporary
password (12 characters from `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789`),
emailed to them, with `must_change_password = 1`. Until it is changed every
club API route except `/me`, `/me/password`, `/logout` answers
`403 {"error":"password_change_required"}`. The super admin never gets a
temporary password; they set theirs through the setup link.

**Rate limits** (fixed window in D1 `rate_limits`, key includes client IP from `CF-Connecting-IP`):

| Key | Limit | Error |
|---|---|---|
| `login:<club>:<ip>` | 10 / 15 min | 429 `too_many_attempts` |
| `password:<userId>` | 10 / 15 min | 429 `too_many_attempts` |
| `forgot:<ip>` | 5 / hour | 429 `too_many_attempts` |
| `create-club:<ip>` | 5 / hour | 429 `too_many_attempts` |
| `invite:<clubId>` | 50 / day | 429 `too_many_attempts` |

**Moderation.** `containsProfanity(text)` (copied from the 7Q server) runs on
every free-text field a person submits: club name, club location, names,
radio names, descriptions, station config, event descriptions, and the text
content of the station information HTML. A hit is `400 {"error":"offensive"}`.

**HTML.** The station information page accepts HTML up to 20,000 characters,
cleaned with the `xss` package allowlist: `p br strong b em i u s h2 h3 h4 ul
ol li a(href,title) blockquote code pre hr img(src,alt,width,height)
table thead tbody tr th td span div`. `href` must be `http:`, `https:` or
`mailto:`; `img src` must be `https:`. All other tags are escaped, all other
attributes removed. Links get `rel="noopener noreferrer" target="_blank"`.

## 5. Global API

All JSON. Errors are `{"error": "<code>", "message": "<English text>", ...extra}`;
the client translates `error.<code>` and falls back to `message`.

### `GET /api/health`
`{"ok":true,"now":<epoch s>}`

### `GET /api/clubs/check?callsign=N1XXX`
`{"callsign":"N1XXX","valid":true,"available":true}`; `valid:false` for bad
format or a reserved name.

### `POST /api/clubs` (create a scheduler site)
Body:
```json
{
  "clubName": "Ourtown ARC",          // required, 2-80
  "callsign": "N1XXX",                // required, ^[A-Z0-9]{3,12}$ (upper-cased), not reserved, unique
  "location": "Portland, Maine, USA", // optional, <= 80
  "clubEmail": "club@example.org",    // required, valid email
  "adminFirstName": "Pat",            // required
  "adminLastName": "Jones",           // required
  "adminCallsign": "N1ABC",           // required, operator callsign used to sign in
  "adminEmail": "pat@example.org",    // required
  "language": "en",                   // one of en fr de it es nl el ja zh
  "logo": "data:image/png;base64,...",// optional; PNG only (the browser converts and scales); <= 300 KB decoded; must start with the PNG signature
  "acceptTerms": true                 // required true
}
```
Creates the club and the super admin (no password), a `setup` token, and
sends the welcome email (section 9). Response `201`:
`{"club":{"callsign":"N1XXX","name":"Ourtown ARC","url":"https://scheduler.remote.radio/N1XXX"},"emailSent":true}`.
Errors: `400 invalid_field` (with `"field":"<name>"`), `400 offensive`,
`409 callsign_taken`, `429 too_many_attempts`.

### `GET /api/dev/outbox` (only when `env.DEV_MODE === "true"`, else 404)
`{"messages":[{"id","createdAt","recipients":[...],"subject","html","text","tag"}]}` newest first.
`DELETE /api/dev/outbox` clears it.

## 6. Club API (`/:club/api/...`)

`req.user` is the signed-in user of this club. Admin means `admin` or `super_admin`.

### Public (no session)
- `GET /club` → `{"club":{"callsign","name","location","language","logoUrl":"/N1XXX/logo.png"|null,"configHtml"}}`. (`configHtml` is public: it is shown on the station information tab and only contains what admins chose to publish.)
- `GET /health` → `{"ok":true,"now"}`
- `GET /public/schedule?radio=<name>&since=<version>` → desktop feed, identical to the 7Q feed plus `title` and `clubCallsign`:
  ```json
  {"title":"Ourtown ARC","clubCallsign":"N1XXX","radio":"IC-7610","version":"<boot>-<n>",
   "status":"available","statusLabel":"Available, check internet","statusUpdatedAt":1796408973,"statusUpdatedBy":"N1ABC",
   "config":"...","latitude":43.66,"longitude":-70.26,
   "nowUtc":...,"dayStartUtc":...,"dayEndUtc":...,
   "reservations":[{"callsign":"N1ABC","startUtc":...,"endUtc":...,"description":"CQ WW"}]}
  ```
  `statusLabel` is in the club's language. With `since` equal to the current
  version the request is held (via `ClubHub`) until that radio changes, 25 s
  pass (`FEED_WAIT_MS`), or the UTC day ends. Radio name match is case-insensitive, active radios only; unknown → `404 radio_not_found`.

### Session
- `POST /login` `{"login":"N1ABC" or "pat@example.org","password"}` → `{"user":<User>}` + cookie. `401 bad_credentials`. A super admin who has not set a password yet gets `401 bad_credentials` too.
- `POST /token-login` `{"token"}` → `{"user":<User>,"canSetPassword":true}` + cookie. `400 invalid_token` when unknown, used or expired.
- `POST /forgot` `{"login"}` → always `{"ok":true}`; if a user matches (callsign or email), emails a `reset` link `https://.../N1XXX/reset?token=...`.
- `POST /logout` → `{"ok":true}`
- `GET /me` → `{"user":<User>,"canSetPassword":bool}` or `401 not_signed_in`.
- `PATCH /me/password` `{"currentPassword","newPassword"}` → `{"ok":true,"user":<User>}`. `currentPassword` is not required when the session has `can_set_password`; that flag is cleared afterwards. Errors: `400 password_too_short`, `400 password_is_callsign`, `400 password_unchanged`, `401 wrong_password`.

`User` = `{"id","callsign","firstName","lastName","email","role","mustChangePassword"}`.

### Club details (admin)
- `PATCH /club` `{"name"?,"location"?,"email"?,"language"?,"configHtml"?,"logo"?: dataURL | null}` → `{"club":...}` (same shape as GET). `logo: null` removes it.
- `DELETE /club` `{"confirm":"N1XXX"}` (super admin) → `{"ok":true}`; deletes everything (cascade). Clears the cookie.

### People (admin)
- `GET /users` → `{"users":[<User> + {"createdAt","reservationCount"}]}` ordered super_admin, admin, user, then callsign.
- `POST /users` `{"callsign","firstName","lastName","email","role":"admin"|"user"}` → `201 {"user":...,"emailSent":bool}`. `role:"admin"` needs super admin (`403 forbidden`). Sends the admin or operator invite email with the temporary password. `409 callsign_taken`.
- `PATCH /users/:id` `{"firstName"?,"lastName"?,"email"?,"role"?}`. Admins may edit operators only; only the super admin may edit admins or change `role` (`admin`↔`user`). Nobody can edit the super admin's role. → `{"user":...}`.
- `POST /users/:id/reset-password` (same permission rule) → new temporary password emailed, `must_change_password = 1`, `{"ok":true,"emailSent":bool}`.
- `DELETE /users/:id` (same permission rule; not yourself; never the super admin) → `{"ok":true}`. Their reservations cascade away.

### Radios
- `GET /radios[?all=1]` (signed in; `all=1` admins only, includes retired) → `{"radios":[<Radio>]}` ordered by sort_order, name.
- `POST /radios` (admin) `{"name","description"}` → `201 {"radio"}`. `409 radio_exists`.
- `PATCH /radios/:id` (admin) `{"name"?,"description"?,"active"?,"config"?,"location"?}` → `{"radio"}`. `config` ≤ 512 (`400 config_too_long`), newlines flattened to spaces. `location` grid or "lat, lon" (`400 invalid_location`).
- `PUT /radios/:id/status` (admin) `{"status"}` → `{"radio"}`. `400 invalid_status`.
- `DELETE /radios/:id[?force=1]` (admin) → `{"ok":true}` or `409 radio_has_reservations` with `"reservations": n`.

`Radio` = `{"id","name","description","active","sortOrder","status","statusUpdatedAt","statusUpdatedBy","config","location","latitude","longitude"}`.

### Reservations (signed in)
- `GET /reservations?start=&end=&radioId=` (range ≤ 62 days) → `{"reservations":[<Reservation>]}`.
- `POST /reservations` `{"radioId","startUtc","hours"?:1-48,"description"?:<=50}` → `201 {"reservation":<first>,"reservations":[...]}`. All hours or none (one D1 `batch`). `409 hours_taken` with `"conflicts":[<Reservation>]`. Operators cannot start in a finished hour (`400 hour_passed`); admins can. Retired or unknown radio → `404 radio_not_found`.
- `DELETE /reservations/:id` → own, or any for admins. `403 forbidden`, `404 not_found`.

`Reservation` = `{"id","radioId","userId","callsign","startUtc","endUtc","description"}`.

Every change to a radio's reservations, status, config, name, location or
active flag calls `hub.bump(radioId)`. Deleting a user calls `hub.bumpAll()`.
Every reservation add/remove calls `hub.queueChange(actor, change)`.

## 7. Station statuses

| Key | English label | Colour (banner) | Desktop |
|---|---|---|---|
| `available` | Available, check internet | green | outlined box |
| `radio_down` | Radio Down | red | reverse video |
| `power_off` | Power Off | dark | reverse video |
| `off_notice` | Off until further notice | amber | reverse video |

Client labels come from i18n keys `status.<key>`; the feed's `statusLabel`
uses the club language (the Worker keeps the 9-language table in `statuses.js`).

## 8. `ClubHub` Durable Object

One per club. Internal HTTP API used by the Worker through `env.HUB.get(id).fetch(...)`:
- `POST /bump` `{"radioId"}` and `POST /bump-all` → increments versions, wakes waiters.
- `GET /version?radioId=` → `{"version"}`.
- `GET /wait?radioId=&since=&ms=` → resolves when the version differs from `since` or after `ms` → `{"version","changed":bool}`. Cap of 200 concurrent waiters per club.
- `POST /queue` `{"clubId","actor":{"id","callsign"},"change":{"action":"added"|"removed","radioId","radioName","callsign","startUtc","endUtc","description"}}` → stores pending changes per actor in DO storage, (re)sets an alarm for `NOTIFY_DELAY_MS` (default 120000). Reserve-then-release of the same hour in the window cancels out.
- `alarm()` → for each actor with pending changes: load club + all user emails from D1 (`env.DB`), render the schedule-change email in the club language, send one message to every user (Mailgun batch with recipient-variables so nobody sees other addresses).

Versions are `<boot>-<global>-<n>` like the 7Q server (boot = DO start time in base36).

## 9. Email

Sender: `env.MAIL_FROM` (default `Remote Radio Scheduler <noreply@scheduler.remote.radio>`)
via `https://api.mailgun.net/v3/<MAILGUN_DOMAIN>/messages` (`api.eu.mailgun.net` when `MAILGUN_REGION = "EU"`),
basic auth `api:<MAILGUN_API_KEY>`. Club emails use `h:Reply-To: <club email>`.
`MAIL_ENABLED = "false"` writes to the `outbox` table instead of sending.

Look: same as the 7Q emails (dark `#212529` header, gold `#ffc800` rule and
buttons, light `#f8f9fa` page, Montserrat headings with Arial fallback, Roboto
Slab body with Georgia fallback, inline styles, 600 px table). The header
shows the club logo (`<SITE_URL>/<CALL>/logo.png`, 80 px tall) above the club
name when the club has a logo; otherwise the header title is the text
**scheduler.remote.radio**. Every email has an HTML and a plain-text part and
is written in the club language (strings in `worker/src/i18n/emails/<lang>.json`).

| Template | To | Content |
|---|---|---|
| `welcome_super_admin` | first admin | Welcome; your scheduler is at `<SITE_URL>/<CALL>`; button "Set up your scheduler" → `<SITE_URL>/<CALL>/welcome?token=…` (valid 7 days); what to do next: add radio locations, write the station information page, invite admins and operators, install the desktop display |
| `invite_admin` | new admin | You have been added as an administrator of <club> by <inviter>; sign in at `<SITE_URL>/<CALL>` with callsign + temporary password; you must change it at first sign-in; what admins can do (everything except managing other admins) |
| `invite_user` | new operator | Welcome; sign in with callsign + temporary password; change it; how to reserve, statuses, special events |
| `reset_link` | any user | Sign-in link valid 1 hour; ignore if you did not ask |
| `schedule_change` | all users | "<CALL> reserved 3 hours on IC-7610" table like the 7Q email, with special-event descriptions |

## 10. Client

**Language.** Fourteen languages: `en fr de it es pt nl da sv fi hr el ja zh` (pt = Brazilian Portuguese, zh = Simplified
Chinese). Flat JSON dictionaries in `client/src/i18n/<lang>.json`; `t(key, vars)`
replaces `{name}` placeholders. Inside a club scheduler the **club language always`napplies** (set by its administrators in Club details), so every page and email`nfor that club stays in one language and no picker is shown. On the main site the`norder is `localStorage['rrs.lang']` (the picker in the header and footer), then`n`navigator.languages`, then `en`; that choice is the default language of a club`ncreated from Get Started. Dates use `Intl.DateTimeFormat(lang, {timeZone:'UTC'})`.
The Privacy Policy and Terms are English only, with a translated note saying so.

**Pages.**
- **Landing `/`**: hero placeholder (empty 16:6 box reserved for a hero graphic,
  `<div class="hero-art" aria-hidden="true">`), headline and intro ("A radio use
  scheduler for remote amateur radio stations"), big **GET Started** button,
  feature grid (day/month views, one-hour blocks up to 48 at a time, special
  events, station status, station configuration, live desktop display, email
  notifications, administrators and operators, 14 languages, UTC everywhere,
  free and open source), a section on the live desktop display with
  `img/desktop-example.png` and `img/desktop-panel.png`, a section showing the
  four statuses with their colours, a section on station configuration and the
  station information page, "Use it free here or host your own" (GitHub link,
  Cloudflare Workers + D1), MIT license note.
- **Get Started `/get-started`**: the form from section 5. Live callsign
  availability check. Logo picker accepts any image the browser can decode
  (PNG, JPEG, GIF, WebP, BMP, SVG, AVIF); it is drawn onto a canvas, scaled to
  fit **276 × 92 px** (2× the 46 px header logo height, max 3:1 width), and sent
  as PNG. Preview shown at header size. Terms checkbox. Buttons **Create
  Scheduler Site** and **Cancel** (back to `/`). Success screen: "Check your
  email" with the site address.
- **Privacy `/privacy`**, **Terms `/terms`**: free service, provided as is, no
  warranty, no liability, what is stored and why, Mailgun as processor,
  Cloudflare as host, deleting a club, contact, MIT-licensed code.
- **Not found**: shown for unknown club paths: "No scheduler called N1XXX was
  found" + link to https://scheduler.remote.radio.
- **Club app `/:club`**: ported from the 7Q client: header with club logo
  (46 px) and name, live UTC clock, account menu; Day and Month views with radio
  picker, status banner, reserve dialog (special event + 1–48 hours, conflict
  list), "In Past" button (black with yellow text) for finished hours;
  **Station information** tab rendering `configHtml`; **Administration** tab for admins.
  - `/:club/welcome?token=` and `/:club/reset?token=` → token login → "Choose your password" → administration (super admin) or schedule.
  - Login screen has "Email me a sign-in link".
- **Administration**: sections
  1. *Club details*: name, location, email, language, logo (same canvas scaling).
  2. *Radio locations*: add (name, description), per radio: status, station
     configuration (512, counter), location (grid or lat/lon), retire/reactivate, delete.
  3. *Station information page*: HTML editor (toolbar: bold, italic, heading,
     bulleted and numbered list, link, image by URL, "HTML" source toggle;
     contenteditable + preview), saved through `PATCH /club`.
  4. *People*: explanation box: "The super admin (the person who created this
     scheduler) can add administrators. Administrators can do everything else,
     including adding operators, but cannot add or change other administrators.
     New administrators and operators receive an email with a temporary password,
     which they must change when they first sign in." Table with role pills,
     add-person form (first name, last name, callsign, email, role selector shown
     only to the super admin), reset password, delete.
  5. *Desktop display*: how to install it, the feed address
     (`https://scheduler.remote.radio/<CALL>`), download link (GitHub releases).
  6. *Danger zone* (super admin): delete this scheduler (type the callsign to confirm).

**Footer (every page).** Centered: "A free service from Downeast Skunkworks,
Gerry Hull W1VE". Links: Privacy Policy · Terms of Service · MIT License ·
GitHub. Language picker.

**Styles.** Start from the 7Q `client/src/styles.css` (palette `--df-*`, gold
#ffc800, dark #212529, Montserrat + Roboto Slab), rename variables to `--rr-*`.

## 11. Desktop display (`desktop/`)

Port of the 7Q `desktop/` app. Changes: binary `RemoteRadioScheduler.exe`,
AppData folder and Run key `RemoteRadioScheduler`, mutex
`Local\RemoteRadioSchedulerDesktop`, default server `https://scheduler.remote.radio`.
`config.txt` holds `server=`, `club=` and `radio=`; the feed is
`<server>/<club>/api/public/schedule`. First run asks for the club callsign
(checked with `GET <server>/<club>/api/club`) and then the radio name. Title bar
text is the feed's `title` (club name), falling back to "Remote Radio Scheduler".

## 12. Configuration (`wrangler.toml` vars and secrets)

| Name | Default | Notes |
|---|---|---|
| `SITE_URL` | `https://scheduler.remote.radio` | links in emails |
| `MAIL_ENABLED` | `"true"` | `"false"` → `outbox` table |
| `MAIL_FROM` | `Remote Radio Scheduler <noreply@scheduler.remote.radio>` | |
| `MAILGUN_DOMAIN` | `scheduler.remote.radio` | must be verified in Mailgun |
| `MAILGUN_REGION` | `US` | |
| `MAILGUN_API_KEY` | secret | `wrangler secret put MAILGUN_API_KEY` |
| `NOTIFY_DELAY_MS` | `120000` | batching window for schedule emails |
| `FEED_WAIT_MS` | `25000` | long-poll hold |
| `DEV_MODE` | `"false"` | `"true"`: non-Secure cookies, `/api/dev/outbox` |

## 13. Tests

`npm test` starts `wrangler dev --local` on a free port with a throwaway
`--persist-to` directory, applies the D1 migrations locally, sets
`MAIL_ENABLED=false`, `DEV_MODE=true`, `NOTIFY_DELAY_MS=300`, `FEED_WAIT_MS=600`,
and runs `test/e2e.test.js` (node:test) against it: club creation and
validation, welcome email + setup link, password setup, login, roles and
permissions, invites with temporary passwords and forced change, radios,
statuses, block reservations and conflicts, long-poll feed, schedule-change
email batching, moderation, HTML sanitizing, not-found handling, rate limits,
club deletion.
