# Remote Radio Scheduler

A free scheduler for remote amateur radio stations. Operators book one-hour
blocks on a shared radio, administrators set the station status, and a small
Windows program draws today's schedule on the radio computer's desktop.

- Use it free, hosted: <https://scheduler.remote.radio>
- Source code: <https://github.com/w1ve/scheduler>
- License: MIT

It runs on Cloudflare Workers with a D1 database, so you can also host your
own copy for little or no money.

## Features

- Day and month views, with a radio picker for clubs that have several radio locations.
- Reserve one-hour blocks, up to 48 hours at a time. Operators cannot book hours that have passed; administrators can.
- Special events: add a short description (for example "CQ WW DX CW") to a booking. It shows in the schedule, the emails and the desktop display.
- Station status for each radio: Available (check internet), Radio Down, Power Off, Off until further notice.
- Station configuration notes (512 characters) per radio, and a free-form Station information page with a simple HTML editor.
- Live desktop display for the radio computer, updated within about a second of any change.
- Email notifications: one batched message to everyone when the schedule changes, plus welcome, invitation and sign-in link emails.
- Administrators and operators, with temporary passwords that must be changed at first sign-in, and "email me a sign-in link".
- Fourteen languages: English, French, German, Italian, Spanish, Portuguese (Brazil), Dutch, Danish, Swedish, Finnish, Croatian, Greek, Japanese and Simplified Chinese.
- All times are UTC, so everyone sees the same hours.
- Free and open source (MIT).

## Screenshots

The desktop display in the top-right corner of the radio computer. Normal windows sit on top of it.

![Remote Radio Scheduler desktop display on a Windows desktop](client/public/img/desktop-example.png)

## How a club signs up

1. Open <https://scheduler.remote.radio> and choose **GET Started**.
2. Fill in the club name, a callsign for the site address, the club email, and the details of the first administrator. You can add a logo.
3. Open the welcome email and use its link to choose a password.
4. Your scheduler is now at `https://scheduler.remote.radio/<CALLSIGN>`. Add your radio locations, write the Station information page, and invite administrators and operators.

## Roles

| Role | Can do |
|---|---|
| Super admin | The person who created the scheduler. Everything an admin can do, plus adding, editing and removing admins, and deleting the whole scheduler. There is exactly one, and it cannot be removed. |
| Admin | Manage radios, statuses, station configuration, the Station information page and club details. Add, edit and remove operators. Release anyone's reservations and book past hours. Cannot manage other admins. |
| Operator | Reserve and release their own hours. |

New admins and operators receive an email with a temporary password.

## Desktop display

`RemoteRadioScheduler.exe` is a single Windows program, with no installer, that shows the radio's schedule, status, station configuration and a UTC/local clock with sunrise and sunset on the desktop background.

1. Download `RemoteRadioScheduler.exe` from https://scheduler.remote.radio/download/RemoteRadioScheduler.exe (also linked from Administration > Desktop display) and put it somewhere permanent on the radio computer.
2. Run it. A console window asks for your club callsign and the radio location name. Both are checked against the scheduler and saved to `%APPDATA%\RemoteRadioScheduler\config.txt`.
3. The panel appears in the top-right corner. The program registers itself to start at every sign-in, with no administrator rights.

It only makes outbound HTTPS requests, so it works behind Starlink, CGNAT and ordinary firewalls without port forwarding. Run it with `--setup` to change the club or radio. For a self-hosted scheduler, edit `server=` in `config.txt`. More detail is in [desktop/README.md](desktop/README.md).

![The panel alone](client/public/img/desktop-panel.png)

## Self-hosting on Cloudflare

You need a Cloudflare account, Node.js 20 or later, and a Mailgun account for outgoing email.

1. Install dependencies:
   ```
   npm install
   ```
2. Sign in to Cloudflare:
   ```
   npx wrangler login
   ```
3. Create the database, then paste the `database_id` it prints into `wrangler.toml`:
   ```
   npx wrangler d1 create remote-radio-scheduler
   ```
4. In `wrangler.toml`, set the `[vars]` for your site: `SITE_URL` (for example `https://scheduler.example.org`), `MAIL_FROM` and `MAILGUN_DOMAIN`. Set `MAILGUN_REGION = "EU"` if your Mailgun account is in the EU region.
5. Store the Mailgun API key as a secret:
   ```
   npx wrangler secret put MAILGUN_API_KEY
   ```
6. In Mailgun, add and verify the sending domain (the DNS records Mailgun shows you).
7. Build, migrate the remote database and deploy:
   ```
   npm run deploy
   ```
8. Add a custom domain or route for your hostname (Cloudflare dashboard, Workers & Pages, your worker, Settings, Domains & Routes). The Worker handles every path on that hostname.

Password hashing uses PBKDF2 with 100,000 iterations, which needs more CPU than the 10 ms per request the Workers Free plan allows. The Workers Paid plan is recommended; on the Free plan, sign-in and password changes may fail with CPU-limit errors.

All settings are listed in `docs/DESIGN.md`, section 12.

## Site owner console

The operator of a deployment has a private page at `/owner` that lists every
scheduler (with its super admin, size and activity) and can delete any of them.
Only the address in the `OWNER_EMAIL` secret can sign in, using a one-time link
emailed to that address (valid 15 minutes); no owner password is stored. Owner
deletions are kept in a short log on the same page.

```
npx wrangler secret put OWNER_EMAIL
```

Without `OWNER_EMAIL` the console stays locked.

## Local development

```
npm install
npm run dev
```

`npm run dev` builds the client, applies the D1 migrations to a local database and starts `wrangler dev --local` with `DEV_MODE=true` and `MAIL_ENABLED=false`. Open the address it prints (normally <http://localhost:8787>).

With `DEV_MODE=true`, session cookies are not marked `Secure`, so plain http works. With `MAIL_ENABLED=false`, no email is sent. Messages are written to the `outbox` table and can be read at `GET /api/dev/outbox` (use it to find the welcome link). `DELETE /api/dev/outbox` clears it.

## Tests

```
npm test
```

This builds the client, starts `wrangler dev --local` on a free port with a throwaway database, and runs the end-to-end tests with `node --test`. The desktop app has its own unit tests: `cd desktop && cargo test`.

## Project layout

```
docs/DESIGN.md     design and API contract
migrations/        D1 schema
worker/src/        Cloudflare Worker (Hono), Durable Object, email, i18n for emails
client/            React + Vite single-page app (client/public/img has the landing-page graphics)
desktop/           Rust Windows desktop display
test/              end-to-end tests
wrangler.toml      Worker configuration
```

## Translations

The interface and the emails are available in fourteen languages: `en fr de it es pt nl da sv fi hr el ja zh`.

- Interface strings: `client/src/i18n/<lang>.json`
- Email strings: `worker/src/i18n/emails/<lang>.json`

To fix a translation, edit the file for that language and open a pull request, or open an issue at <https://github.com/w1ve/scheduler> with the corrected text. Keep the `{placeholders}` unchanged. `en.json` is the reference for which keys exist. The Privacy Policy and Terms are English only.

## License

MIT. See [LICENSE](LICENSE).

## Credits

A free service from Downeast Skunkworks, Gerry Hull W1VE.

Originally built for the Jeffrey Dahn Memorial Foundation's 7Q station in Malawi.
