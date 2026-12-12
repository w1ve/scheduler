# Remote Radio Scheduler desktop display

`RemoteRadioScheduler.exe` shows today's reservations for one radio on the
Windows desktop background, behind the icons. It is a single file with no
installer and runs as the signed-in user (no administrator rights).

## Use

1. Copy `RemoteRadioScheduler.exe` somewhere permanent on the radio computer,
   for example `%LOCALAPPDATA%\RemoteRadioScheduler\`.
2. Run it. On first run a console window asks two questions:
   - the **club callsign**, which is the last part of your scheduler address
     (`https://scheduler.remote.radio/N1XXX` -> `N1XXX`). It is checked with
     the server; "No scheduler with that callsign" means it does not exist.
   - the **radio location name**, as it appears in the scheduler (case does
     not matter, for example `IC-7610 Remote`). This is checked too.

   Both are saved to `%APPDATA%\RemoteRadioScheduler\config.txt`.
3. The schedule appears in the top-right corner of the desktop. The app adds
   itself to `HKCU\...\CurrentVersion\Run`, so it starts again at every
   sign-in.

| Switch | Effect |
| --- | --- |
| `--setup` | Ask for the club and radio again (end the running copy first in Task Manager). |
| `--uninstall` | Remove the start-at-sign-in entry. Then delete the EXE and `%APPDATA%\RemoteRadioScheduler`. |
| `--no-autostart` | Run without registering start-at-sign-in (testing). |

## Behaviour

- The title bar shows the club name from the scheduler ("Remote Radio
  Scheduler" until the first update arrives).
- It keeps a long-poll request open to
  `GET <server>/<club>/api/public/schedule?radio=<name>&since=<version>`.
  The server answers as soon as a reservation, status or configuration change
  is saved (or after 25 s with no change), and the app asks again straight
  away, so the display updates within about a second. All connections are
  outbound HTTPS, so it works behind Starlink's carrier-grade NAT and
  firewalls. If the connection drops it retries after 2 s, backing off to
  60 s. Against a server without long-poll support it falls back to polling
  every 5 minutes.
- All times are UTC and taken from the server's clock, so a wrong PC clock
  does not change which hour is highlighted. The panel also shows the PC's
  local time and sunrise/sunset (SR/SS, UTC) for the station location.
- Under the radio name it shows the station status set by an admin, outlined
  for "Available, check internet" and in reverse video for "Radio Down",
  "Power Off" or "Off until further notice", followed by the station
  configuration notes. The panel grows to fit.
- The current reservation is shown in reverse video. Back-to-back hours held
  by the same callsign are merged into one line, and special-event text is
  shown next to the callsign.
- The status line at the bottom shows the last successful update, or the
  error if the server cannot be reached.
- Activity is logged to `%APPDATA%\RemoteRadioScheduler\RemoteRadioScheduler.log`.
- `config.txt` holds three lines: `server=` (default
  `https://scheduler.remote.radio`), `club=` and `radio=`. For a self-hosted
  scheduler, set `server=` to your own address. The `RRS_SERVER` environment
  variable overrides the default server, and `RRS_POLL_SECONDS` sets the
  fallback poll interval (testing only).

## Build

Requires Rust (MSVC toolchain) and the Visual Studio C++ build tools.

```
cd desktop
cargo test
cargo build --release      # -> target\release\RemoteRadioScheduler.exe
```

`cargo test` also renders the panel with sample data to
`target/preview-available.bmp` and `target/preview-down.bmp`, which are used
for the landing-page graphics.

The C runtime is linked statically (`.cargo/config.toml`), so the EXE runs on
any 64-bit Windows 10 or 11 machine without extra DLLs.
