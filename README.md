<div align="center">

<img src="client/public/img/hero.jpg" alt="A remote club station in the snow, linked to four operators using it from home" width="860">

# Remote Radio Scheduler

**A free booking scheduler for remote amateur radio stations and shared club callsigns.**

[![Live site](https://img.shields.io/badge/live-scheduler.remote.radio-ffc800?style=flat-square&labelColor=212529)](https://scheduler.remote.radio)
[![Latest release](https://img.shields.io/github/v/release/w1ve/scheduler?style=flat-square&label=desktop%20display&color=ffc800&labelColor=212529)](https://github.com/w1ve/scheduler/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-ffc800?style=flat-square&labelColor=212529)](LICENSE)
[![Runs on Cloudflare Workers](https://img.shields.io/badge/runs%20on-Cloudflare%20Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white&labelColor=212529)](https://workers.cloudflare.com)
[![Languages](https://img.shields.io/badge/languages-14-ffc800?style=flat-square&labelColor=212529)](#languages)

[Use it free](https://scheduler.remote.radio) ·
[Download the desktop display](https://github.com/w1ve/scheduler/releases/latest/download/RemoteRadioScheduler.exe) ·
[Host your own](#self-hosting-on-cloudflare) ·
[Donate](https://remote.radio/#donate)

</div>

---

Club members book the radio by the hour, admins keep everyone informed about the state of the station, and a small Windows program shows today's schedule on the station computer's desktop. Each club gets its own address, such as `https://scheduler.remote.radio/W1XYZ`.

It started as the scheduler for the Jeffrey Dahn Memorial Foundation's 7Q6M station in Malawi, where operators in several countries share one remote rig.

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Getting started](#getting-started)
- [Roles](#roles)
- [Desktop display](#desktop-display)
- [Languages](#languages)
- [How it works](#how-it-works)
- [Self-hosting on Cloudflare](#self-hosting-on-cloudflare)
- [Site owner console](#site-owner-console)
- [Development](#development)
- [Releasing the desktop display](#releasing-the-desktop-display)
- [Project layout](#project-layout)
- [Contributing](#contributing)
- [License and credits](#license-and-credits)

## Features

| | |
|---|---|
| 📅 **Day and month views** | 24 hourly rows for one day, or the whole month at a glance. Click a day to open it. |
| ⏱️ **One-hour blocks** | Reserve 1 to 48 hours in one go. It is all or nothing: if any hour is taken, nothing is booked and the taken hours are listed. |
| 🏆 **Special events** | Tag a booking with a short description such as "CQ WW DX CW". It shows on the schedule, in emails and on the desktop. |
| 📻 **Several stations** | One scheduler can hold any number of radio locations, each with its own schedule. |
| 🔤 **Club callsigns** | Schedule a shared club callsign exactly like a station, so only one operator holds it in any hour. |
| 🚦 **Station status** | Available (check internet), Radio Down, Power Off, or Off until further notice, shown at the top of the schedule. |
| 🛠️ **Station configuration** | A 512-character note per radio on how it is set up, plus a station information page with a simple HTML editor. |
| 🖥️ **Live desktop display** | A Windows program draws the schedule on the station PC's desktop background and updates within about a second. |
| ✉️ **Email notifications** | Everyone is told when hours are booked or released, batched into one message per person's changes. |
| 👥 **Admins and operators** | A super admin, administrators and operators, with temporary passwords and "email me a sign-in link". |
| 🌍 **Fourteen languages** | The site and all of its emails. Each club picks one, and it applies to everything for that club. |
| 🕐 **UTC everywhere** | Everyone sees the same hours, taken from the server's clock rather than each computer's. |
| 🛡️ **Polite by default** | A bad-language filter in fourteen languages on everything people type. |
| 💸 **Free and open** | No ads, no tracking, MIT licensed. Use the hosted service or run your own copy. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-day.png" alt="Day view"><br><sub><b>Day view</b>: one row per UTC hour. Finished hours show "In Past".</sub></td>
    <td width="50%"><img src="docs/screenshots/04-reserve-dialog.png" alt="Booking dialog"><br><sub><b>Booking dialog</b>: special-event description and 1 to 48 hours.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/05-month.png" alt="Month view"><br><sub><b>Month view</b>: hours booked per day, with event names.</sub></td>
    <td><img src="docs/screenshots/07-station-info.png" alt="Station information"><br><sub><b>Station information</b>: connection instructions written by the club.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/06-admin.png" alt="Administration"><br><sub><b>Administration</b>: club details, radios, callsigns, people and more.</sub></td>
    <td><img src="docs/screenshots/10-landing-ja.png" alt="Japanese landing page"><br><sub><b>Fourteen languages</b>: here, the landing page in Japanese.</sub></td>
  </tr>
</table>

## Getting started

1. Open <https://scheduler.remote.radio> and choose **Get Started**.
2. Enter the club or station name, the club callsign (this becomes your address), the club location and email, the first administrator's details and, if you like, a logo. Pick the club's language.
3. Open the welcome email and follow the link to choose your password.
4. Your scheduler is at `https://scheduler.remote.radio/<CALLSIGN>`. Add radio locations and club callsigns, write the station information page, and invite administrators and operators.

Setup takes about two minutes.

## Roles

| Role | What they can do |
|---|---|
| **Super admin** | The person who created the scheduler. Everything an admin can do, plus adding, editing and removing admins, and deleting the whole scheduler. There is exactly one. |
| **Admin** | Radios, club callsigns, statuses, station configuration, the station information page and club details. Add, edit and remove operators. Release anyone's hours and book past hours. Cannot manage other admins. |
| **Operator** | Reserve and release their own hours. |

New admins and operators get an email with a temporary password, which they must change at first sign-in.

## Desktop display

<img src="client/public/img/desktop-example.png" alt="The desktop display on a Windows desktop, behind open windows" width="100%">

`RemoteRadioScheduler.exe` is a single Windows program with no installer. On the station PC it draws, on the desktop background and behind any open windows:

- the radio's name and today's date
- the station status, with who set it and when
- the station configuration note
- today's bookings, with the current hour highlighted and special events named
- UTC and local time, and sunrise and sunset at the station (`SR HH:MM SS HH:MM`, UTC)

It keeps one long-poll HTTPS request open to the scheduler, so changes appear within about a second. It only makes outbound connections, which means it works behind Starlink, CGNAT and ordinary firewalls with no port forwarding.

**Install**

1. Download **[RemoteRadioScheduler.exe](https://github.com/w1ve/scheduler/releases/latest/download/RemoteRadioScheduler.exe)** from the latest release and put it somewhere permanent, for example `%LOCALAPPDATA%\RemoteRadioScheduler\`.
2. Run it. A console window asks for the club callsign and the radio location name, checks both with the scheduler and saves them to `%APPDATA%\RemoteRadioScheduler\config.txt`.
3. It adds itself to start at every Windows sign-in, without administrator rights.

The program is not code-signed, so Windows may show "Windows protected your PC" the first time. Choose **More info**, then **Run anyway**. Each release includes a SHA-256 checksum. Run it with `--setup` to change the club or radio, or `--uninstall` to remove the start-at-sign-in entry. For a self-hosted scheduler, change `server=` in `config.txt`. More in [desktop/README.md](desktop/README.md).

## Languages

The site and every email are available in:

English · Français · Deutsch · Italiano · Español · Português · Nederlands · Dansk · Svenska · Suomi · Hrvatski · Ελληνικά · 日本語 · 中文

On the main site, visitors choose from the menu in the header. Inside a club, the club's language always applies, and its admins can change it under Club details. The Privacy Policy and Terms of Service are in English only.

## How it works

| Part | Technology |
|---|---|
| Web app and API | [Cloudflare Workers](https://workers.cloudflare.com), routed with [Hono](https://hono.dev) |
| Database | [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite), every row scoped to its club |
| Live updates and email batching | A [Durable Object](https://developers.cloudflare.com/durable-objects/) per club |
| Front end | React 19 and Vite, served as static assets by the same Worker |
| Email | [Mailgun](https://www.mailgun.com) HTTP API |
| Desktop display | Rust, WinHTTP and GDI; one static EXE of about 350 KB |

Running on Cloudflare's network puts the site close to members wherever they are, and it costs very little to run. Passwords are hashed with PBKDF2-SHA256 (100,000 iterations). Sessions are HttpOnly cookies. State-changing requests require a custom header as CSRF protection. Sign-in, password changes, sign-up and invitations are rate limited.

The full design and API contract is in [docs/DESIGN.md](docs/DESIGN.md).

## Self-hosting on Cloudflare

You need a Cloudflare account, Node.js 20 or later, and a Mailgun account for outgoing email.

```bash
npm install
npx wrangler login

# Create the database, then put the database_id it prints into wrangler.toml
npx wrangler d1 create remote-radio-scheduler
```

In `wrangler.toml`:

- set `SITE_URL`, `MAIL_FROM` and `MAILGUN_DOMAIN` under `[vars]` (and `MAILGUN_REGION = "EU"` for an EU Mailgun account)
- change `routes` to your own hostname, on a zone in your Cloudflare account, or remove it to use `*.workers.dev`

Then store the secrets and deploy:

```bash
npx wrangler secret put MAILGUN_API_KEY
npx wrangler secret put OWNER_EMAIL     # optional: enables the site owner console
npm run deploy                          # build, migrate the remote database, deploy
```

In Mailgun, add and verify the sending domain, including its MX records. Some receiving mail servers refuse mail from a domain without MX records.

Use the **Workers Paid** plan. Password hashing needs more CPU than the Free plan's 10 ms per request, so sign-in can fail on the Free plan.

All settings are listed in [docs/DESIGN.md](docs/DESIGN.md), section 12.

## Site owner console

The operator of a deployment has a private page at `/owner`. It lists every scheduler with its super admin, size and activity, and can delete any of them, as the Terms of Service allow. Only the address in the `OWNER_EMAIL` secret can sign in, using a one-time link emailed to that address and valid for 15 minutes. No owner password is stored. Deletions are kept in a short log on the same page. Without `OWNER_EMAIL` the console stays locked.

## Development

```bash
npm install
npm run dev     # local D1 database, no email sent, http://localhost:8787
npm test        # builds, starts a throwaway local server, runs the end-to-end tests
```

With `DEV_MODE=true` (set by `npm run dev`), cookies are not marked `Secure`. With `MAIL_ENABLED=false`, emails go to an `outbox` table that you can read at `GET /api/dev/outbox`. Use it to find a welcome link.

The desktop display has its own tests. Building it needs the MSVC toolchain:

```bash
cd desktop
cargo test
cargo build --release   # target/release/RemoteRadioScheduler.exe
```

## Releasing the desktop display

Each release on the [Releases page](https://github.com/w1ve/scheduler/releases) carries `RemoteRadioScheduler.exe` and its SHA-256 checksum. The website's download button points at `/releases/latest/download/RemoteRadioScheduler.exe`, which GitHub redirects to the newest release, so the site never needs updating.

To publish a new version:

1. Bump `version` in `desktop/Cargo.toml` and commit.
2. Build and test: `cd desktop && cargo test && cargo build --release`.
3. Create a release for a new tag (for example `v1.0.1`) and attach `desktop/target/release/RemoteRadioScheduler.exe` and a `.sha256` file.

A GitHub Actions workflow that does steps 2 and 3 on a Windows runner whenever a `v*` tag is pushed is ready in [docs/ci/release.yml](docs/ci/release.yml). To turn it on, move it to `.github/workflows/release.yml`. Pushing a workflow file needs a GitHub token with the `workflow` scope.
## Project layout

```
client/             React + Vite single-page app; client/public/img holds the site graphics
desktop/            Rust desktop display for Windows
docs/               DESIGN.md (design and API contract), screenshots, ci/ release workflow
migrations/         D1 schema migrations
test/               end-to-end tests (node:test against wrangler dev)
worker/src/         Cloudflare Worker: routes, Durable Object, email templates and translations
wrangler.toml       Worker configuration
```

## Contributing

Bug reports, ideas and pull requests are welcome in [Issues](https://github.com/w1ve/scheduler/issues).

**Translations** live in `client/src/i18n/<lang>.json` (interface) and `worker/src/i18n/emails/<lang>.json` (emails), and `en.json` is the reference. To fix one, edit the file and open a pull request, or open an issue with the corrected text. Keep the `{placeholders}` exactly as they are.

Please run `npm test`, and `cargo test` in `desktop/` if you changed it, before opening a pull request.

## License and credits

Released under the [MIT License](LICENSE).

A free service from **Downeast Skunkworks, Gerry Hull W1VE**. If it is useful to your club, you can [support the hosted service](https://remote.radio/#donate).

Originally built for the [Jeffrey Dahn Memorial Foundation](https://dahnfoundation.org)'s 7Q6M station in Malawi.
