//! Remote Radio Scheduler desktop display.
//!
//! Draws today's reservations for one radio on the Windows desktop background.
//! It asks the scheduler website for the schedule at start-up and every five
//! minutes after that. All times are UTC and come from the server's clock.
//!
//! First run: prompts (in a console window) for the radio name exactly as it
//! appears in the scheduler, and saves it to %APPDATA%\RemoteRadioScheduler\config.txt.
//! It also registers itself to start at sign-in (HKCU Run key, no admin needed).
//!
//! Switches:  --setup   change the radio name
//!            --uninstall   remove the start-at-sign-in entry and exit
//!            --no-autostart   run without (re)registering start-at-sign-in

#![windows_subsystem = "windows"]

use std::ffi::c_void;
use std::io::{self, Write};
use std::mem::{size_of, zeroed};
use std::path::PathBuf;
use std::ptr::{null, null_mut};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Networking::WinHttp::*;
use windows_sys::Win32::System::Console::{AllocConsole, FreeConsole};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Registry::*;
use windows_sys::Win32::System::Threading::CreateMutexW;
use windows_sys::Win32::System::Time::SystemTimeToTzSpecificLocalTime;
use windows_sys::Win32::UI::HiDpi::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

const APP_TITLE: &str = "Remote Radio Scheduler";
const DEFAULT_SERVER: &str = "https://scheduler.remote.radio";
const POLL_SECONDS: u64 = 300;

/// RRS_POLL_SECONDS overrides the poll interval (testing only; minimum 10).
fn poll_seconds() -> u64 {
    std::env::var("RRS_POLL_SECONDS").ok().and_then(|s| s.parse().ok()).map(|n: u64| n.max(10)).unwrap_or(POLL_SECONDS)
}
const RETRY_SECONDS: u64 = 60;
const RUN_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_VALUE: &str = "RemoteRadioScheduler";

const WM_APP_UPDATE: u32 = WM_APP + 1;
const TIMER_TICK: usize = 1;
/// Repaints the clock; fires several times a second so seconds never skip.
const TIMER_CLOCK: usize = 2;
const PBT_APMRESUMEAUTOMATIC: usize = 0x12;

// ---------------------------------------------------------------------------
// Pure helpers (unit tested below)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq)]
struct Config {
    radio: String,
    server: String,
    /// Club callsign, upper case: the first path segment of the scheduler site.
    club: String,
}

/// RRS_SERVER overrides the built-in address (used for testing against a local server).
fn default_server() -> String {
    std::env::var("RRS_SERVER").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| DEFAULT_SERVER.to_string())
}

fn parse_config(text: &str) -> Option<Config> {
    let mut radio = String::new();
    let mut club = String::new();
    let mut server = default_server();
    for line in text.lines() {
        let line = line.trim().trim_start_matches('\u{feff}');
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            let v = v.trim();
            match k.trim().to_ascii_lowercase().as_str() {
                "radio" => radio = v.to_string(),
                "club" => club = v.to_ascii_uppercase(),
                "server" if !v.is_empty() => server = v.trim_end_matches('/').to_string(),
                _ => {}
            }
        }
    }
    if radio.is_empty() || club.is_empty() {
        None
    } else {
        Some(Config { radio, server, club })
    }
}

fn config_to_text(cfg: &Config) -> String {
    format!(
        "# Remote Radio Scheduler desktop display. Run RemoteRadioScheduler.exe --setup to change these.\r\nserver={}\r\nclub={}\r\nradio={}\r\n",
        cfg.server, cfg.club, cfg.radio
    )
}

fn url_encode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

#[derive(Clone, Debug, PartialEq)]
struct Reservation {
    callsign: String,
    start: i64,
    end: i64,
    /// Special-event description ("CQ WW CW"), empty for an ordinary booking.
    event: String,
}

#[derive(Clone, Debug)]
struct Schedule {
    radio: String,
    /// Club name for the title bar (feed field "title").
    title: Option<String>,
    now: i64,
    day_start: i64,
    day_end: i64,
    items: Vec<Reservation>,
    /// Station status key (available / radio_down / power_off) and label.
    status: Option<String>,
    status_label: Option<String>,
    status_at: Option<i64>,
    status_by: Option<String>,
    /// Station configuration notes (max 256 chars).
    config: String,
    /// Change counter for the long poll; None from servers without it.
    version: Option<String>,
    /// Station position for sunrise/sunset; None when no location is set.
    latitude: Option<f64>,
    longitude: Option<f64>,
}

fn parse_schedule(body: &[u8]) -> Result<Schedule, String> {
    let v: serde_json::Value =
        serde_json::from_slice(body).map_err(|e| format!("Bad response from scheduler ({e})"))?;
    let int = |x: &serde_json::Value| x.as_i64().ok_or_else(|| "Unexpected response from scheduler".to_string());
    let mut items = Vec::new();
    for r in v["reservations"].as_array().ok_or("Unexpected response from scheduler")? {
        items.push(Reservation {
            callsign: r["callsign"].as_str().unwrap_or("?").to_string(),
            start: int(&r["startUtc"])?,
            end: int(&r["endUtc"])?,
            event: r["description"].as_str().unwrap_or("").trim().to_string(),
        });
    }
    Ok(Schedule {
        radio: v["radio"].as_str().unwrap_or("").to_string(),
        title: v["title"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        now: int(&v["nowUtc"])?,
        day_start: int(&v["dayStartUtc"])?,
        day_end: int(&v["dayEndUtc"])?,
        items,
        status: v["status"].as_str().map(str::to_string),
        status_label: v["statusLabel"].as_str().map(str::to_string),
        status_at: v["statusUpdatedAt"].as_i64(),
        status_by: v["statusUpdatedBy"].as_str().map(str::to_string),
        config: v["config"].as_str().unwrap_or("").trim().to_string(),
        version: v["version"].as_str().map(str::to_string),
        latitude: v["latitude"].as_f64(),
        longitude: v["longitude"].as_f64(),
    })
}

/// Join back-to-back hours held by the same callsign into one range.
fn merge_runs(items: &[Reservation]) -> Vec<Reservation> {
    let mut sorted = items.to_vec();
    sorted.sort_by_key(|r| r.start);
    let mut out: Vec<Reservation> = Vec::new();
    for r in sorted {
        match out.last_mut() {
            Some(last) if last.callsign == r.callsign && last.event == r.event && last.end == r.start => last.end = r.end,
            _ => out.push(r),
        }
    }
    out
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// "Mon 17 Aug 2026" for a UTC epoch.
fn format_date(epoch: i64) -> String {
    const DOW: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const MON: [&str; 12] =
        ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let days = epoch.div_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!("{} {} {} {}", DOW[(days + 4).rem_euclid(7) as usize], d, MON[(m - 1) as usize], y)
}

/// "14:05" for a UTC epoch.
fn format_hm(epoch: i64) -> String {
    let s = epoch.rem_euclid(86_400);
    format!("{:02}:{:02}", s / 3600, (s % 3600) / 60)
}

/// "14:05:09" for a UTC epoch.
fn format_hms(epoch: i64) -> String {
    let s = epoch.rem_euclid(86_400);
    format!("{:02}:{:02}:{:02}", s / 3600, (s % 3600) / 60, s % 60)
}

#[derive(Debug, PartialEq)]
enum Sun {
    /// Sunrise and sunset, UTC epoch seconds.
    Times(i64, i64),
    /// Polar day: the sun does not set.
    AlwaysUp,
    /// Polar night: the sun does not rise.
    AlwaysDown,
}

/// Sunrise and sunset for the station's local day containing `now`.
///
/// Standard sunrise equation (NOAA/Meeus simplification) with the usual
/// -0.833 degree altitude for refraction and the sun's radius; accurate to
/// a minute or two away from the poles. Longitude is east-positive.
fn sun_times(now: i64, lat: f64, lon: f64) -> Sun {
    // Local mean solar date, so a station far east or west of Greenwich gets
    // its own day's sunrise and sunset rather than the UTC date's.
    let day = ((now as f64 + lon / 360.0 * 86_400.0) / 86_400.0).floor() as i64;
    let n = (day - 10_957) as f64; // days since 2000-01-01 (J2000.0 is noon that day)
    let j_star = n - lon / 360.0;
    let m = (357.5291 + 0.985_600_28 * j_star).rem_euclid(360.0);
    let mr = m.to_radians();
    let c = 1.9148 * mr.sin() + 0.0200 * (2.0 * mr).sin() + 0.0003 * (3.0 * mr).sin();
    let lambda = (m + c + 180.0 + 102.9372).rem_euclid(360.0).to_radians();
    let transit = 2_451_545.0 + j_star + 0.0053 * mr.sin() - 0.0069 * (2.0 * lambda).sin();
    let sin_d = lambda.sin() * 23.4397f64.to_radians().sin();
    let cos_d = (1.0 - sin_d * sin_d).sqrt();
    let phi = lat.to_radians();
    let cos_w = ((-0.833f64).to_radians().sin() - phi.sin() * sin_d) / (phi.cos() * cos_d);
    if cos_w < -1.0 {
        return Sun::AlwaysUp;
    }
    if cos_w > 1.0 {
        return Sun::AlwaysDown;
    }
    let w = cos_w.acos().to_degrees();
    let to_epoch = |j: f64| ((j - 2_440_587.5) * 86_400.0).round() as i64;
    Sun::Times(to_epoch(transit - w / 360.0), to_epoch(transit + w / 360.0))
}

/// "SR 03:41 SS 16:22" (UTC) for the station, or placeholders without a location.
fn sun_line(now: i64, lat: Option<f64>, lon: Option<f64>) -> String {
    match (lat, lon) {
        (Some(lat), Some(lon)) => match sun_times(now, lat, lon) {
            Sun::Times(rise, set) => format!("SR {} SS {}", format_hm(rise), format_hm(set)),
            Sun::AlwaysUp => "Sun up all day".to_string(),
            Sun::AlwaysDown => "Sun down all day".to_string(),
        },
        _ => "SR --:-- SS --:--".to_string(),
    }
}

/// Local wall-clock time of the PC's time zone for a UTC epoch.
fn local_hms(epoch: i64) -> String {
    let days = epoch.div_euclid(86_400);
    let (y, mo, d) = civil_from_days(days);
    let s = epoch.rem_euclid(86_400);
    let utc = SYSTEMTIME {
        wYear: y as u16,
        wMonth: mo as u16,
        wDayOfWeek: 0,
        wDay: d as u16,
        wHour: (s / 3600) as u16,
        wMinute: ((s % 3600) / 60) as u16,
        wSecond: (s % 60) as u16,
        wMilliseconds: 0,
    };
    let mut local: SYSTEMTIME = unsafe { zeroed() };
    if unsafe { SystemTimeToTzSpecificLocalTime(null(), &utc, &mut local) } != 0 {
        format!("{:02}:{:02}:{:02}", local.wHour, local.wMinute, local.wSecond)
    } else {
        "--:--:--".to_string()
    }
}

struct Row {
    time: String,
    who: String,
    /// Special-event description, may be empty.
    event: String,
    current: bool,
}

struct View {
    /// Title bar text: the club name, or the app name until the feed arrives.
    title: String,
    radio_line: String,
    date_line: String,
    /// Station status label; None until the first fetch.
    station: Option<String>,
    /// Radio Down / Power Off: drawn in reverse video so it stands out.
    station_alert: bool,
    /// "Set by N1ABC, Fri 4 Dec 2026 14:05 UTC"
    station_meta: String,
    config: String,
    /// Clock block, upper right: "14:27:05" (UTC), local time, "SR 03:41 SS 16:22".
    clock_utc: String,
    clock_local: String,
    sun: String,
    rows: Vec<Row>,
    empty_msg: Option<String>,
    status: String,
}

struct State {
    radio: String,
    schedule: Option<Schedule>,
    /// Server time minus local time, in milliseconds.
    offset_ms: i64,
    /// Server epoch seconds of the last successful fetch.
    last_ok: Option<i64>,
    error: Option<String>,
    /// Connected to a long-poll server: changes arrive within a second.
    live: bool,
}

fn make_view(st: &State, now: i64) -> View {
    let mut view = View {
        title: st.schedule.as_ref().and_then(|s| s.title.clone()).unwrap_or_else(|| APP_TITLE.to_string()),
        radio_line: st.radio.clone(),
        date_line: String::new(),
        station: None,
        station_alert: false,
        station_meta: String::new(),
        config: String::new(),
        clock_utc: format_hms(now),
        clock_local: String::new(), // filled in by current_view (needs the OS time zone)
        sun: sun_line(
            now,
            st.schedule.as_ref().and_then(|s| s.latitude),
            st.schedule.as_ref().and_then(|s| s.longitude),
        ),
        rows: Vec::new(),
        empty_msg: None,
        status: String::new(),
    };
    // Station details come from the last good fetch, even if that day is over.
    if let Some(s) = &st.schedule {
        view.station = Some(s.status_label.clone().unwrap_or_else(|| "Status not set".to_string()));
        view.station_alert =
            matches!(s.status.as_deref(), Some("radio_down") | Some("power_off") | Some("off_notice"));
        view.station_meta = match (s.status_at, &s.status_by) {
            (Some(t), Some(by)) => format!("Set by {by}, {} {} UTC", format_date(t), format_hm(t)),
            (Some(t), None) => format!("Set {} {} UTC", format_date(t), format_hm(t)),
            _ => String::new(),
        };
        view.config = s.config.clone();
    }
    match &st.schedule {
        // Data for a day that has ended is not shown; a refresh is on its way.
        Some(s) if now < s.day_end && now >= s.day_start => {
            view.radio_line = s.radio.clone();
            view.date_line = format!("{} (UTC)", format_date(s.day_start));
            for r in merge_runs(&s.items) {
                view.rows.push(Row {
                    time: format!(
                        "{}\u{2013}{}",
                        format_hm(r.start),
                        if r.end >= s.day_end { "24:00".to_string() } else { format_hm(r.end) }
                    ),
                    who: r.callsign,
                    event: r.event,
                    current: now >= r.start && now < r.end,
                });
            }
            if view.rows.is_empty() {
                view.empty_msg = Some("No reservations today".to_string());
            }
        }
        _ => {
            view.date_line = format!("{} (UTC)", format_date(now));
            view.empty_msg = Some("Loading schedule\u{2026}".to_string());
        }
    }
    view.status = match (&st.error, st.last_ok) {
        (Some(e), Some(t)) => format!("{e} \u{b7} last update {} UTC", format_hm(t)),
        (Some(e), None) => e.clone(),
        (None, Some(t)) if st.live => format!("Live \u{b7} updated {} UTC", format_hm(t)),
        (None, Some(t)) => format!("Updated {} UTC", format_hm(t)),
        (None, None) => String::new(),
    };
    view
}

// ---------------------------------------------------------------------------
// Shared state
// ---------------------------------------------------------------------------

static STATE: OnceLock<Mutex<State>> = OnceLock::new();
static REFRESH: OnceLock<Mutex<Option<Sender<()>>>> = OnceLock::new();
static TASKBAR_CREATED: OnceLock<u32> = OnceLock::new();

fn state() -> &'static Mutex<State> {
    STATE.get().expect("state initialised")
}

fn local_now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Current UTC epoch seconds on the server's clock.
fn server_now() -> i64 {
    let off = state().lock().map(|s| s.offset_ms).unwrap_or(0);
    (local_now_ms() + off).div_euclid(1000)
}

fn request_refresh() {
    if let Some(m) = REFRESH.get() {
        if let Ok(g) = m.lock() {
            if let Some(tx) = g.as_ref() {
                let _ = tx.send(());
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Windows plumbing
// ---------------------------------------------------------------------------

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn config_path() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|p| PathBuf::from(p).join("RemoteRadioScheduler").join("config.txt"))
}

fn load_config() -> Option<Config> {
    parse_config(&std::fs::read_to_string(config_path()?).ok()?)
}

fn save_config(cfg: &Config) -> io::Result<()> {
    let path = config_path().ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "APPDATA is not set"))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, config_to_text(cfg))
}

/// Append a line to %APPDATA%\RemoteRadioScheduler\RemoteRadioScheduler.log (kept under ~256 KB).
fn log(line: &str) {
    let Some(path) = config_path().map(|p| p.with_file_name("RemoteRadioScheduler.log")) else { return };
    if std::fs::metadata(&path).map(|m| m.len() > 256 * 1024).unwrap_or(false) {
        let _ = std::fs::rename(&path, path.with_extension("log.old"));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&path) {
        let now = local_now_ms() / 1000;
        let _ = writeln!(f, "{} {} UTC  {line}", format_date(now), format_hm(now));
    }
}

fn message_box(text: &str, flags: u32) {
    unsafe {
        MessageBoxW(null_mut(), wide(text).as_ptr(), wide(APP_TITLE).as_ptr(), flags);
    }
}

/// Run at sign-in. Re-written on every launch so it follows the EXE if moved.
fn register_autostart() {
    let Ok(exe) = std::env::current_exe() else { return };
    let value = wide(&format!("\"{}\"", exe.display()));
    unsafe {
        let mut key: HKEY = null_mut();
        if RegCreateKeyExW(HKEY_CURRENT_USER, wide(RUN_KEY).as_ptr(), 0, null(), 0, KEY_SET_VALUE, null(), &mut key, null_mut())
            == 0
        {
            RegSetValueExW(key, wide(RUN_VALUE).as_ptr(), 0, REG_SZ, value.as_ptr() as *const u8, (value.len() * 2) as u32);
            RegCloseKey(key);
        }
    }
}

fn remove_autostart() {
    unsafe {
        RegDeleteKeyValueW(HKEY_CURRENT_USER, wide(RUN_KEY).as_ptr(), wide(RUN_VALUE).as_ptr());
    }
}

// --- HTTP (WinHTTP: system proxy settings and certificate store) -----------

enum FetchError {
    NotFound,
    Other(String),
}

struct Handle(*mut c_void);
impl Drop for Handle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                WinHttpCloseHandle(self.0);
            }
        }
    }
}

fn split_url(url: &str) -> Result<(bool, String, u16, String), String> {
    let (secure, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        return Err("Server address must start with http:// or https://".into());
    };
    let (hostport, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, "/"),
    };
    let (host, port) = match hostport.rsplit_once(':') {
        Some((h, p)) => (h.to_string(), p.parse::<u16>().map_err(|_| "Bad port in server address")?),
        None => (hostport.to_string(), if secure { 443 } else { 80 }),
    };
    if host.is_empty() {
        return Err("Server address has no host".into());
    }
    Ok((secure, host, port, path.to_string()))
}

fn http_get(url: &str) -> Result<(u32, Vec<u8>), String> {
    let (secure, host, port, path) = split_url(url)?;
    unsafe {
        let session = Handle(WinHttpOpen(
            wide("RemoteRadioScheduler-Desktop/1.0").as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        ));
        if session.0.is_null() {
            return Err("Network unavailable".into());
        }
        // Receive timeout covers the server holding a long poll (25 s) plus slack.
        WinHttpSetTimeouts(session.0, 10_000, 15_000, 15_000, 60_000);
        let conn = Handle(WinHttpConnect(session.0, wide(&host).as_ptr(), port, 0));
        if conn.0.is_null() {
            return Err("Cannot reach scheduler".into());
        }
        let flags = if secure { WINHTTP_FLAG_SECURE } else { 0 };
        let req = Handle(WinHttpOpenRequest(
            conn.0,
            wide("GET").as_ptr(),
            wide(&path).as_ptr(),
            null(),
            null(),
            null(),
            flags,
        ));
        if req.0.is_null() {
            return Err("Cannot reach scheduler".into());
        }
        if WinHttpSendRequest(req.0, null(), 0, null(), 0, 0, 0) == 0 || WinHttpReceiveResponse(req.0, null_mut()) == 0 {
            return Err("Cannot reach scheduler".into());
        }
        let mut status: u32 = 0;
        let mut len = size_of::<u32>() as u32;
        if WinHttpQueryHeaders(
            req.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            &mut status as *mut u32 as *mut c_void,
            &mut len,
            null_mut(),
        ) == 0
        {
            return Err("Bad response from scheduler".into());
        }
        let mut body = Vec::new();
        loop {
            let mut avail: u32 = 0;
            if WinHttpQueryDataAvailable(req.0, &mut avail) == 0 {
                return Err("Connection lost".into());
            }
            if avail == 0 {
                break;
            }
            let mut buf = vec![0u8; avail as usize];
            let mut read: u32 = 0;
            if WinHttpReadData(req.0, buf.as_mut_ptr() as *mut c_void, avail, &mut read) == 0 {
                return Err("Connection lost".into());
            }
            body.extend_from_slice(&buf[..read as usize]);
            if body.len() > 1_000_000 {
                return Err("Response too large".into());
            }
        }
        Ok((status, body))
    }
}

/// Club existence check used by first-run setup: 200 = exists, 404 = no such club.
fn club_url(server: &str, club: &str) -> String {
    format!("{}/{}/api/club", server, url_encode(club))
}

/// Feed URL. With since, the server holds the request until that version
/// changes (long poll).
fn feed_url(cfg: &Config, since: Option<&str>) -> String {
    let mut url = format!("{}/{}/api/public/schedule?radio={}", cfg.server, url_encode(&cfg.club), url_encode(&cfg.radio));
    if let Some(v) = since {
        url.push_str("&since=");
        url.push_str(&url_encode(v));
    }
    url
}

fn fetch_schedule(cfg: &Config, since: Option<&str>) -> Result<Schedule, FetchError> {
    let url = feed_url(cfg, since);
    let (status, body) = http_get(&url).map_err(FetchError::Other)?;
    match status {
        200 => parse_schedule(&body).map_err(FetchError::Other),
        404 => Err(FetchError::NotFound),
        429 => Err(FetchError::Other("Scheduler is busy".into())),
        s => Err(FetchError::Other(format!("Scheduler returned HTTP {s}"))),
    }
}

// --- First-run setup (console prompt) --------------------------------------

fn prompt(label: &str) -> String {
    print!("{label}");
    let _ = io::stdout().flush();
    let mut line = String::new();
    let _ = io::stdin().read_line(&mut line);
    line.trim().to_string()
}

fn run_setup(existing: Option<Config>) -> Option<Config> {
    unsafe {
        AllocConsole();
    }
    println!("{APP_TITLE} - desktop display setup\n");
    let server = existing.as_ref().map(|c| c.server.clone()).unwrap_or_else(default_server);

    // Step 1: the club callsign (the address of the scheduler site).
    println!("Enter your club's scheduler callsign, the name in the web address");
    println!("({server}/CALLSIGN).\n");
    let club = loop {
        let hint = existing.as_ref().map(|c| format!(" [{}]", c.club)).unwrap_or_default();
        let mut call = prompt(&format!("Club callsign{hint}: ")).to_ascii_uppercase();
        if call.is_empty() {
            match &existing {
                Some(c) => call = c.club.clone(),
                None => continue,
            }
        }
        if !call.chars().all(|ch| ch.is_ascii_alphanumeric()) {
            println!("Use letters and digits only. Try again.\n");
            continue;
        }
        println!("Checking with the scheduler...");
        match http_get(&club_url(&server, &call)) {
            Ok((200, _)) => break call,
            Ok((404, _)) => println!("No scheduler with that callsign. Try again.\n"),
            Ok((s, _)) => println!("The scheduler returned HTTP {s}. Try again.\n"),
            Err(e) => {
                println!("Could not check the callsign: {e}.");
                if prompt("Use it anyway? (y/N): ").eq_ignore_ascii_case("y") {
                    break call;
                }
                println!();
            }
        }
    };

    // Step 2: the radio location.
    println!("\nEnter the radio location name exactly as it appears in the scheduler");
    println!("(for example: IC-7610 Remote).\n");
    let mut result: Option<Config>;
    loop {
        let default_hint = existing.as_ref().map(|c| format!(" [{}]", c.radio)).unwrap_or_default();
        let mut name = prompt(&format!("Radio name{default_hint}: "));
        if name.is_empty() {
            if let Some(c) = &existing {
                name = c.radio.clone();
            } else {
                continue;
            }
        }
        let cfg = Config { radio: name, server: server.clone(), club: club.clone() };
        println!("Checking with the scheduler...");
        match fetch_schedule(&cfg, None) {
            Ok(s) => {
                // Store the name as the scheduler spells it.
                let cfg = Config { radio: s.radio, ..cfg };
                println!("Found \"{}\".", cfg.radio);
                result = Some(cfg);
                break;
            }
            Err(FetchError::NotFound) => {
                println!("The scheduler has no active radio with that name. Try again.\n");
            }
            Err(FetchError::Other(e)) => {
                println!("Could not check the name: {e}.");
                let ans = prompt("Save it anyway? (y/N): ");
                if ans.eq_ignore_ascii_case("y") {
                    result = Some(cfg);
                    break;
                }
                println!();
            }
        }
    }
    if let Some(cfg) = &result {
        match save_config(cfg) {
            Ok(()) => println!("\nSaved. The schedule will appear on your desktop and start at sign-in."),
            Err(e) => {
                println!("\nCould not save settings: {e}");
                let _ = prompt("Press Enter to exit.");
                result = None;
            }
        }
        std::thread::sleep(Duration::from_millis(1500));
    }
    unsafe {
        FreeConsole();
    }
    result
}

// --- Polling thread ---------------------------------------------------------

fn spawn_worker(cfg: Config, hwnd: usize) {
    let (tx, rx) = mpsc::channel::<()>();
    *REFRESH.get_or_init(|| Mutex::new(None)).lock().unwrap() = Some(tx);
    std::thread::spawn(move || {
        // Wait up to `secs`, returning early if a refresh is requested.
        // Returns false when the app is shutting down.
        let pause = |secs: u64| !matches!(rx.recv_timeout(Duration::from_secs(secs)), Err(RecvTimeoutError::Disconnected));

        let mut version: Option<String> = None;
        let mut backoff = 2u64;
        let mut failing = false;
        loop {
            let started = std::time::Instant::now();
            match fetch_schedule(&cfg, version.as_deref()) {
                Ok(s) => {
                    let changed = version.is_none() || s.version != version;
                    let live = s.version.is_some();
                    if changed || failing {
                        log(&format!(
                            "{} {} reservation(s) for {} (version {})",
                            if failing { "reconnected;" } else { "update:" },
                            s.items.len(),
                            s.radio,
                            s.version.as_deref().unwrap_or("-")
                        ));
                    }
                    failing = false;
                    backoff = 2;
                    version = s.version.clone();
                    if let Ok(mut st) = state().lock() {
                        st.offset_ms = s.now * 1000 - local_now_ms();
                        st.last_ok = Some(s.now);
                        st.error = None;
                        st.live = live;
                        st.schedule = Some(s);
                    }
                    unsafe {
                        PostMessageW(hwnd as HWND, WM_APP_UPDATE, 0, 0);
                    }
                    let keep_going = if !live {
                        // Server without long-poll support: poll on a timer.
                        pause(poll_seconds())
                    } else if !changed && started.elapsed() < Duration::from_secs(1) {
                        // Server answered at once without a change (busy); don't spin.
                        pause(5)
                    } else {
                        true // ask again straight away; the server holds the request
                    };
                    if !keep_going {
                        return;
                    }
                }
                Err(e) => {
                    let msg = match e {
                        FetchError::NotFound => format!("Radio \"{}\" not found in scheduler", cfg.radio),
                        FetchError::Other(m) => m,
                    };
                    log(&format!("fetch failed: {msg}; retrying in {backoff} s"));
                    failing = true;
                    // Fetch the full schedule after reconnecting.
                    version = None;
                    if let Ok(mut st) = state().lock() {
                        st.error = Some(msg);
                        st.live = false;
                    }
                    unsafe {
                        PostMessageW(hwnd as HWND, WM_APP_UPDATE, 0, 0);
                    }
                    if !pause(backoff) {
                        return;
                    }
                    backoff = (backoff * 2).min(RETRY_SECONDS);
                }
            }
        }
    });
}
// --- Desktop window ----------------------------------------------------------

struct Metrics {
    scale: f32,
}

impl Metrics {
    fn new() -> Self {
        let dpi = unsafe { GetDpiForSystem() };
        Metrics { scale: if dpi == 0 { 1.0 } else { dpi as f32 / 96.0 } }
    }
    fn s(&self, n: i32) -> i32 {
        (n as f32 * self.scale).round() as i32
    }
    fn width(&self) -> i32 {
        self.s(380)
    }
    fn title_h(&self) -> i32 {
        self.s(38)
    }
    fn pad(&self) -> i32 {
        self.s(16)
    }
    fn row_h(&self) -> i32 {
        self.s(26)
    }
}
/// Where the display window lives on the desktop.
#[derive(Clone, Copy)]
struct Host {
    parent: HWND,
    /// Windows 11 24H2+: keep our window directly beneath the icon layer
    /// (SHELLDLL_DefView), which Explorer composites with transparency.
    below: HWND,
}

/// Find the layer between the wallpaper and the desktop icons.
unsafe fn find_host() -> Option<Host> {
    let progman = FindWindowW(wide("Progman").as_ptr(), null());
    if progman.is_null() {
        return None;
    }
    // Ask Explorer to create the wallpaper-layer WorkerW window.
    let mut res: usize = 0;
    SendMessageTimeoutW(progman, 0x052C, 0xD, 1, SMTO_NORMAL, 1000, &mut res);

    // Windows 11 24H2+: icons (SHELLDLL_DefView) and wallpaper (WorkerW) are
    // both children of Progman.
    let defview = FindWindowExW(progman, null_mut(), wide("SHELLDLL_DefView").as_ptr(), null());
    if !defview.is_null() {
        return Some(Host { parent: progman, below: defview });
    }

    // Windows 10 / Windows 11 before 24H2: a top-level WorkerW holds the icons;
    // the WorkerW right after it is the wallpaper layer.
    unsafe extern "system" fn each(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let defview = FindWindowExW(hwnd, null_mut(), wide("SHELLDLL_DefView").as_ptr(), null());
        if !defview.is_null() {
            *(lparam as *mut HWND) = FindWindowExW(null_mut(), hwnd, wide("WorkerW").as_ptr(), null());
            return 0;
        }
        1
    }
    let mut worker: HWND = null_mut();
    EnumWindows(Some(each), &mut worker as *mut HWND as LPARAM);
    if !worker.is_null() {
        return Some(Host { parent: worker, below: null_mut() });
    }
    None
}

unsafe fn target_rect(parent: HWND, m: &Metrics, h: i32) -> (i32, i32, i32, i32) {
    let mut work: RECT = zeroed();
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut work as *mut RECT as *mut c_void, 0);
    let w = m.width();
    let margin = m.s(24);
    let mut pt = POINT { x: work.right - w - margin, y: work.top + margin };
    if !parent.is_null() {
        MapWindowPoints(null_mut(), parent, &mut pt, 1);
    }
    (pt.x, pt.y, w, h)
}

static HOST_BELOW: Mutex<usize> = Mutex::new(0);

unsafe fn relayout(hwnd: HWND) {
    let m = Metrics::new();
    let h = measure_height(&current_view(), &m);
    let parent = GetParent(hwnd);
    let (x, y, w, h) = target_rect(parent, &m, h);
    let below = *HOST_BELOW.lock().unwrap() as HWND;
    if below.is_null() {
        SetWindowPos(hwnd, null_mut(), x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE);
    } else {
        SetWindowPos(hwnd, below, x, y, w, h, SWP_NOACTIVATE);
    }
    InvalidateRect(hwnd, null(), 0);
}

/// Put the window into the desktop host, adjusting style for 24H2 if needed.
unsafe fn attach(hwnd: HWND, host: Host) {
    let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
    if host.below.is_null() {
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex & !(WS_EX_LAYERED as isize));
    } else {
        // Child windows of Progman only render on 24H2 when layered.
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex | WS_EX_LAYERED as isize);
        SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
    }
    SetParent(hwnd, host.parent);
    *HOST_BELOW.lock().unwrap() = host.below as usize;
    log(&format!(
        "attached to {} ({})",
        if host.below.is_null() { "WorkerW" } else { "Progman" },
        if host.below.is_null() { "classic desktop" } else { "24H2 desktop" }
    ));
    relayout(hwnd);
}
fn current_view() -> View {
    let now = server_now();
    let mut v = {
        let st = state().lock().unwrap();
        make_view(&st, now)
    };
    v.clock_local = local_hms(now);
    v
}

const BLACK: u32 = 0x0000_0000;
const WHITE: u32 = 0x00FF_FFFF;

unsafe fn make_font(px: i32, bold: bool) -> HFONT {
    CreateFontW(
        -px, 0, 0, 0,
        if bold { 700 } else { 400 },
        0, 0, 0,
        DEFAULT_CHARSET as u32,
        OUT_DEFAULT_PRECIS as u32,
        CLIP_DEFAULT_PRECIS as u32,
        CLEARTYPE_QUALITY as u32,
        DEFAULT_PITCH as u32,
        wide("Segoe UI").as_ptr(),
    )
}

unsafe fn text(hdc: HDC, s: &str, rect: &mut RECT, flags: u32) {
    // An empty Vec has a dangling pointer, which DrawTextW will read from.
    if s.is_empty() {
        return;
    }
    let w = wide(s);
    DrawTextW(hdc, w.as_ptr(), (w.len() - 1) as i32, rect, flags);
}

struct Fonts {
    title: HFONT,
    radio: HFONT,
    body: HFONT,
    bold: HFONT,
    label: HFONT,
    small: HFONT,
    status: HFONT,
}

impl Fonts {
    unsafe fn new(m: &Metrics) -> Self {
        Fonts {
            title: make_font(m.s(18), true),
            radio: make_font(m.s(18), true),
            body: make_font(m.s(15), false),
            bold: make_font(m.s(15), true),
            label: make_font(m.s(11), true),
            small: make_font(m.s(12), false),
            status: make_font(m.s(17), true),
        }
    }
}

impl Drop for Fonts {
    fn drop(&mut self) {
        unsafe {
            for f in [self.title, self.radio, self.body, self.bold, self.label, self.small, self.status] {
                DeleteObject(f);
            }
        }
    }
}

/// Height of word-wrapped text in the given width.
unsafe fn wrapped_height(hdc: HDC, s: &str, width: i32) -> i32 {
    if s.is_empty() {
        return 0;
    }
    let w = wide(s);
    let mut r = RECT { left: 0, top: 0, right: width, bottom: 0 };
    DrawTextW(hdc, w.as_ptr(), (w.len() - 1) as i32, &mut r, DT_WORDBREAK | DT_NOPREFIX | DT_CALCRECT);
    r.bottom
}

/// Lay out the panel top to bottom. With `paint` false nothing is drawn and
/// only the total height is computed, so the window is sized to fit the
/// wrapped configuration text exactly.
unsafe fn layout(hdc: HDC, v: &View, m: &Metrics, w: i32, paint: bool) -> i32 {
    let f = Fonts::new(m);
    let black = CreateSolidBrush(BLACK);
    let white = CreateSolidBrush(WHITE);
    SetBkMode(hdc, TRANSPARENT as i32);
    let single = DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX | DT_END_ELLIPSIS;
    let pad = m.pad();
    let inner = w - 2 * pad;

    // Single line of text at y with the given height.
    let line = |font: HFONT, s: &str, x: i32, y: i32, right: i32, h: i32, color: u32, flags: u32| {
        if paint {
            SelectObject(hdc, font);
            SetTextColor(hdc, color);
            let mut r = RECT { left: x, top: y, right, bottom: y + h };
            text(hdc, s, &mut r, flags | single);
        }
    };
    let rule = |y: i32| {
        if paint {
            let r = RECT { left: pad, top: y, right: w - pad, bottom: y + 1 };
            FillRect(hdc, &r, black);
        }
    };

    // Reverse title bar.
    if paint {
        let bar = RECT { left: 0, top: 0, right: w, bottom: m.title_h() };
        FillRect(hdc, &bar, black);
    }
    line(f.title, &v.title, 0, 0, w, m.title_h(), WHITE, DT_CENTER);
    let mut y = m.title_h() + m.s(12);

    // Radio and date on the left; clock block in the upper right.
    let clock_w = m.s(150);
    let left_right = w - pad - clock_w - m.s(8);
    line(f.radio, &v.radio_line, pad, y, left_right, m.s(24), BLACK, DT_LEFT);
    line(f.body, &v.date_line, pad, y + m.s(24), left_right, m.s(20), BLACK, DT_LEFT);
    let cx = w - pad - clock_w;
    line(f.label, "UTC", cx, y, w - pad, m.s(20), BLACK, DT_LEFT);
    line(f.bold, &v.clock_utc, cx, y, w - pad, m.s(20), BLACK, DT_RIGHT);
    line(f.label, "LOCAL", cx, y + m.s(20), w - pad, m.s(20), BLACK, DT_LEFT);
    line(f.body, &v.clock_local, cx, y + m.s(20), w - pad, m.s(20), BLACK, DT_RIGHT);
    line(f.small, &v.sun, cx, y + m.s(40), w - pad, m.s(16), BLACK, DT_RIGHT);
    y += m.s(56) + m.s(10);

    // Station status box: outlined when available, reverse video when the
    // radio is down or powered off.
    if let Some(station) = &v.station {
        let label_w = inner - 2 * m.s(12);
        SelectObject(hdc, f.status);
        // Long labels ("Off Until Further Notice...") wrap onto two lines.
        let label_h = wrapped_height(hdc, station, label_w).max(m.s(24));
        let box_h = m.s(10) + m.s(14) + label_h + m.s(2) + if v.station_meta.is_empty() { 0 } else { m.s(16) } + m.s(8);
        let fg = if v.station_alert { WHITE } else { BLACK };
        if paint {
            let r = RECT { left: pad, top: y, right: w - pad, bottom: y + box_h };
            if v.station_alert {
                FillRect(hdc, &r, black);
            } else {
                FrameRect(hdc, &r, black);
                let r2 = RECT { left: r.left + 1, top: r.top + 1, right: r.right - 1, bottom: r.bottom - 1 };
                FrameRect(hdc, &r2, black);
            }
        }
        let bx = pad + m.s(12);
        let mut by = y + m.s(10);
        line(f.label, "STATION STATUS", bx, by, w - pad - m.s(12), m.s(14), fg, DT_LEFT);
        by += m.s(14);
        if paint {
            SelectObject(hdc, f.status);
            SetTextColor(hdc, fg);
            let mut r = RECT { left: bx, top: by, right: bx + label_w, bottom: by + label_h };
            text(hdc, station, &mut r, DT_LEFT | DT_WORDBREAK | DT_NOPREFIX);
        }
        by += label_h + m.s(2);
        if !v.station_meta.is_empty() {
            line(f.small, &v.station_meta, bx, by, w - pad - m.s(12), m.s(16), fg, DT_LEFT);
        }
        y += box_h + m.s(14);
    }

    // Station configuration, word-wrapped.
    if !v.config.is_empty() {
        line(f.label, "STATION CONFIGURATION", pad, y, w - pad, m.s(14), BLACK, DT_LEFT);
        y += m.s(14) + m.s(4);
        SelectObject(hdc, f.body);
        let ch = wrapped_height(hdc, &v.config, inner);
        if paint {
            SetTextColor(hdc, BLACK);
            let mut r = RECT { left: pad, top: y, right: w - pad, bottom: y + ch };
            text(hdc, &v.config, &mut r, DT_LEFT | DT_WORDBREAK | DT_NOPREFIX);
        }
        y += ch + m.s(14);
    }

    // Today's reservations.
    rule(y);
    y += m.s(10);
    line(f.label, "TODAY'S RESERVATIONS (UTC)", pad, y, w - pad, m.s(14), BLACK, DT_LEFT);
    y += m.s(14) + m.s(6);
    let who_x = pad + m.s(130);
    if v.rows.is_empty() {
        line(f.body, v.empty_msg.as_deref().unwrap_or(""), pad, y, w - pad, m.row_h(), BLACK, DT_LEFT);
        y += m.row_h();
    }
    for row in &v.rows {
        let (font, color) = if row.current { (f.bold, WHITE) } else { (f.body, BLACK) };
        if paint && row.current {
            let band = RECT { left: pad - m.s(6), top: y, right: w - pad + m.s(6), bottom: y + m.row_h() };
            FillRect(hdc, &band, black);
        }
        line(font, &row.time, pad, y, who_x - m.s(6), m.row_h(), color, DT_LEFT);
        if row.event.is_empty() {
            line(font, &row.who, who_x, y, w - pad, m.row_h(), color, DT_LEFT);
        } else {
            let event_x = who_x + m.s(78);
            line(font, &row.who, who_x, y, event_x - m.s(4), m.row_h(), color, DT_LEFT);
            line(f.small, &row.event, event_x, y, w - pad, m.row_h(), color, DT_LEFT);
        }
        y += m.row_h();
    }

    // Last update / error.
    y += m.s(8);
    rule(y);
    y += m.s(4);
    line(f.small, &v.status, pad, y, w - pad, m.s(20), BLACK, DT_LEFT);
    y += m.s(20) + m.s(4);

    if paint {
        let full = RECT { left: 0, top: 0, right: w, bottom: y };
        FrameRect(hdc, &full, black);
    }
    DeleteObject(black);
    DeleteObject(white);
    y
}

/// Panel height for this view, measured with the screen DC.
unsafe fn measure_height(v: &View, m: &Metrics) -> i32 {
    let screen = GetDC(null_mut());
    let h = layout(screen, v, m, m.width(), false);
    ReleaseDC(null_mut(), screen);
    h
}

unsafe fn draw(hdc: HDC, v: &View, m: &Metrics, w: i32, h: i32) {
    let white = CreateSolidBrush(WHITE);
    let full = RECT { left: 0, top: 0, right: w, bottom: h };
    FillRect(hdc, &full, white);
    DeleteObject(white);
    layout(hdc, v, m, w, true);
}
unsafe fn paint(hwnd: HWND) {
    let mut ps: PAINTSTRUCT = zeroed();
    let hdc = BeginPaint(hwnd, &mut ps);
    let mut rc: RECT = zeroed();
    GetClientRect(hwnd, &mut rc);
    let (w, h) = (rc.right, rc.bottom);
    let mem = CreateCompatibleDC(hdc);
    let bmp = CreateCompatibleBitmap(hdc, w, h);
    let old = SelectObject(mem, bmp);
    draw(mem, &current_view(), &Metrics::new(), w, h);
    BitBlt(hdc, 0, 0, w, h, mem, 0, 0, SRCCOPY);
    SelectObject(mem, old);
    DeleteObject(bmp);
    DeleteDC(mem);
    EndPaint(hwnd, &ps);
}

unsafe fn reattach(hwnd: HWND) {
    if let Some(host) = find_host() {
        attach(hwnd, host);
    }
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_PAINT => {
            paint(hwnd);
            0
        }
        WM_ERASEBKGND => 1,
        WM_APP_UPDATE => {
            relayout(hwnd);
            0
        }
        WM_TIMER if wparam == TIMER_CLOCK => {
            // Repaint only when the displayed second changes.
            static LAST: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
            let now = server_now();
            if LAST.swap(now, std::sync::atomic::Ordering::Relaxed) != now {
                InvalidateRect(hwnd, null(), 0);
            }
            0
        }
        WM_TIMER => {
            // Keeps the highlighted hour current, and notices the UTC day
            // rolling over so the new day is fetched straight away.
            // Read the clock before taking the lock: server_now() locks the
            // state too, and std Mutex is not re-entrant.
            let now = server_now();
            let ended = state()
                .lock()
                .map(|s| s.schedule.as_ref().map(|x| now >= x.day_end).unwrap_or(false))
                .unwrap_or(false);
            if ended {
                request_refresh();
            }
            relayout(hwnd);
            0
        }
        WM_DISPLAYCHANGE | WM_SETTINGCHANGE | WM_DPICHANGED => {
            relayout(hwnd);
            0
        }
        WM_POWERBROADCAST => {
            if wparam == PBT_APMRESUMEAUTOMATIC {
                request_refresh();
            }
            1
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        m if Some(&m) == TASKBAR_CREATED.get() => {
            // Explorer restarted; its desktop windows are new.
            reattach(hwnd);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn run_display(cfg: Config) {
    let _ = STATE.set(Mutex::new(State {
        radio: cfg.radio.clone(),
        schedule: None,
        offset_ms: 0,
        last_ok: None,
        error: None,
        live: false,
    }));
    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let _ = TASKBAR_CREATED.set(RegisterWindowMessageW(wide("TaskbarCreated").as_ptr()));
        let hinst = GetModuleHandleW(null());
        let class = wide("RemoteRadioSchedulerDesktop");
        let wc = WNDCLASSW {
            style: 0,
            lpfnWndProc: Some(wndproc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinst,
            hIcon: null_mut(),
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hbrBackground: null_mut(),
            lpszMenuName: null(),
            lpszClassName: class.as_ptr(),
        };
        RegisterClassW(&wc);

        // At sign-in Explorer may not have built the desktop yet; wait for it.
        let host = loop {
            if let Some(h) = find_host() {
                break h;
            }
            log("desktop not ready; waiting");
            std::thread::sleep(Duration::from_secs(2));
        };

        let m = Metrics::new();
        let (x, y, w, h) = target_rect(host.parent, &m, measure_height(&current_view(), &m));
        let hwnd = CreateWindowExW(
            0,
            class.as_ptr(),
            wide(APP_TITLE).as_ptr(),
            WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS,
            x, y, w, h,
            host.parent,
            null_mut(),
            hinst,
            null(),
        );
        if hwnd.is_null() {
            log(&format!("CreateWindowExW failed: {}", GetLastError()));
            message_box("Could not create the desktop window.", MB_ICONERROR);
            return;
        }
        attach(hwnd, host);
        SetTimer(hwnd, TIMER_TICK, 30_000, None);
        SetTimer(hwnd, TIMER_CLOCK, 200, None);
        spawn_worker(cfg, hwnd as usize);

        let mut msg: MSG = zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--uninstall") {
        remove_autostart();
        message_box("Start-at-sign-in has been removed. Delete RemoteRadioScheduler.exe to finish.", MB_ICONINFORMATION);
        return;
    }
    let force_setup = args.iter().any(|a| a == "--setup");

    // One copy per sign-in session.
    unsafe {
        CreateMutexW(null(), 0, wide("Local\\RemoteRadioSchedulerDesktop").as_ptr());
        if GetLastError() == ERROR_ALREADY_EXISTS {
            if force_setup {
                message_box("Remote Radio Scheduler is already running. Close it from Task Manager, then run with --setup again.", MB_ICONINFORMATION);
            }
            return;
        }
    }

    let existing = load_config();
    let cfg = if force_setup || existing.is_none() {
        match run_setup(existing) {
            Some(c) => c,
            None => return,
        }
    } else {
        existing.unwrap()
    };
    if !args.iter().any(|a| a == "--no-autostart") {
        register_autostart();
    }
    log(&format!("starting for club {} radio \"{}\" at {}", cfg.club, cfg.radio, cfg.server));
    run_display(cfg);
}

// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn res(c: &str, s: i64, e: i64) -> Reservation {
        Reservation { callsign: c.into(), start: s, end: e, event: String::new() }
    }

    #[test]
    fn config_round_trip() {
        let cfg = Config { radio: "Hospital IC-7610".into(), server: "https://example.org".into(), club: "N1XXX".into() };
        assert_eq!(parse_config(&config_to_text(&cfg)), Some(cfg));
    }

    #[test]
    fn config_defaults_and_rejects_empty() {
        assert_eq!(parse_config("club=n1xxx\nradio=Foo\n").unwrap().server, default_server());
        assert_eq!(parse_config("club=n1xxx\nradio=Foo\n").unwrap().club, "N1XXX");
        assert_eq!(parse_config("radio=Foo\n"), None, "club is required");
        assert_eq!(parse_config("# nothing\n"), None);
        assert_eq!(parse_config("\u{feff}club = w1ve \r\nradio = Bar \r\nserver=http://x/\r\n").unwrap().server, "http://x");
    }

    #[test]
    fn url_encoding() {
        assert_eq!(url_encode("Hospital IC-7610"), "Hospital%20IC-7610");
        assert_eq!(url_encode("a&b=c/é"), "a%26b%3Dc%2F%C3%A9");
    }

    #[test]
    fn url_splitting() {
        assert_eq!(split_url("https://scheduler.remote.radio").unwrap(), (true, "scheduler.remote.radio".into(), 443, "/".into()));
        assert_eq!(split_url("http://127.0.0.1:3001/radio").unwrap(), (false, "127.0.0.1".into(), 3001, "/radio".into()));
        assert!(split_url("ftp://x").is_err());
    }

    #[test]
    fn dates() {
        // 2026-08-17 is a Monday.
        let epoch = 1_786_924_800; // 2026-08-17T00:00:00Z
        assert_eq!(format_date(epoch), "Mon 17 Aug 2026");
        assert_eq!(format_hm(epoch + 14 * 3600 + 5 * 60), "14:05");
        assert_eq!(format_date(0), "Thu 1 Jan 1970");
        assert_eq!(format_date(951_782_400), "Tue 29 Feb 2000");
    }

    #[test]
    fn merges_adjacent_hours_by_same_callsign() {
        let merged = merge_runs(&[res("A", 7200, 10800), res("A", 3600, 7200), res("B", 10800, 14400), res("A", 18000, 21600)]);
        assert_eq!(merged, vec![res("A", 3600, 10800), res("B", 10800, 14400), res("A", 18000, 21600)]);
    }

    #[test]
    fn parses_server_response() {
        let body = br#"{"radio":"R","nowUtc":100,"dayStartUtc":0,"dayEndUtc":86400,
            "reservations":[{"callsign":"N1ABC","startUtc":3600,"endUtc":7200}]}"#;
        let s = parse_schedule(body).unwrap();
        assert_eq!((s.radio.as_str(), s.now, s.day_end), ("R", 100, 86400));
        assert_eq!(s.items, vec![res("N1ABC", 3600, 7200)]);
        assert!(parse_schedule(b"<html>").is_err());
        assert!(parse_schedule(br#"{"radio":"R"}"#).is_err());
    }

    fn sched(items: Vec<Reservation>) -> Schedule {
        Schedule {
            radio: "R".into(),
            title: None,
            now: 0,
            day_start: 0,
            day_end: 86_400,
            items,
            status: None,
            status_label: None,
            status_at: None,
            status_by: None,
            config: String::new(),
            version: None,
            latitude: None,
            longitude: None,
        }
    }

    fn state_with(items: Vec<Reservation>) -> State {
        State { radio: "R".into(), schedule: Some(sched(items)), offset_ms: 0, last_ok: Some(5 * 3600), error: None, live: false }
    }
    #[test]
    fn view_highlights_current_hour() {
        let st = state_with(vec![res("A", 3600, 7200), res("B", 7200, 10800)]);
        let v = make_view(&st, 3600 + 30);
        assert_eq!(v.rows.len(), 2);
        assert_eq!(v.rows[0].time, "01:00\u{2013}02:00");
        assert!(v.rows[0].current && !v.rows[1].current);
        assert_eq!(v.status, "Updated 05:00 UTC");
        assert_eq!(v.date_line, "Thu 1 Jan 1970 (UTC)");
    }

    #[test]
    fn view_handles_empty_day_and_stale_day() {
        let st = state_with(vec![]);
        assert_eq!(make_view(&st, 100).empty_msg.as_deref(), Some("No reservations today"));
        // Past the end of the fetched day: do not show yesterday's rows as today's.
        let st = state_with(vec![res("A", 3600, 7200)]);
        let v = make_view(&st, 86_400 + 10);
        assert!(v.rows.is_empty());
        assert_eq!(v.empty_msg.as_deref(), Some("Loading schedule\u{2026}"));
    }

    #[test]
    fn view_shows_station_status_and_config() {
        let mut st = state_with(vec![]);
        let v = make_view(&st, 100);
        assert_eq!(v.station.as_deref(), Some("Status not set"));
        assert!(!v.station_alert && v.config.is_empty());

        let s = st.schedule.as_mut().unwrap();
        s.status = Some("radio_down".into());
        s.status_label = Some("Radio Down".into());
        s.status_at = Some(3600 + 5 * 60);
        s.status_by = Some("N1ABC".into());
        s.config = "Hex beam".into();
        let v = make_view(&st, 100);
        assert_eq!(v.station.as_deref(), Some("Radio Down"));
        assert!(v.station_alert);
        assert_eq!(v.station_meta, "Set by N1ABC, Thu 1 Jan 1970 01:05 UTC");
        assert_eq!(v.config, "Hex beam");

        // Before the first fetch there is nothing to show.
        st.schedule = None;
        assert_eq!(make_view(&st, 100).station, None);
    }

    /// Days since 1970-01-01 for a civil date (inverse of civil_from_days).
    fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
        let y = if m <= 2 { y - 1 } else { y };
        let era = y.div_euclid(400);
        let yoe = y - era * 400;
        let mp = (m + 9) % 12;
        let doy = (153 * mp + 2) / 5 + d - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        era * 146_097 + doe - 719_468
    }

    fn assert_near(actual: i64, expected: i64, what: &str) {
        assert!((actual - expected).abs() <= 180, "{what}: got {}, expected {}", format_hm(actual), format_hm(expected));
    }

    #[test]
    fn sunrise_sunset_match_published_times() {
        // London, 21 Jun 2024: sunrise 03:43, sunset 20:21 UTC.
        let day = days_from_civil(2024, 6, 21) * 86_400;
        match sun_times(day + 12 * 3600, 51.5074, -0.1278) {
            Sun::Times(r, s) => {
                assert_near(r, day + 3 * 3600 + 43 * 60, "London sunrise");
                assert_near(s, day + 20 * 3600 + 21 * 60, "London sunset");
            }
            other => panic!("{other:?}"),
        }
        // New York, 21 Dec 2024: sunrise 12:16, sunset 21:32 UTC.
        let day = days_from_civil(2024, 12, 21) * 86_400;
        match sun_times(day + 15 * 3600, 40.7128, -74.0060) {
            Sun::Times(r, s) => {
                assert_near(r, day + 12 * 3600 + 16 * 60, "New York sunrise");
                assert_near(s, day + 21 * 3600 + 32 * 60, "New York sunset");
            }
            other => panic!("{other:?}"),
        }
        // Tromso: midnight sun in June, polar night in December.
        assert_eq!(sun_times(days_from_civil(2024, 6, 21) * 86_400, 69.65, 18.96), Sun::AlwaysUp);
        assert_eq!(sun_times(days_from_civil(2024, 12, 21) * 86_400, 69.65, 18.96), Sun::AlwaysDown);
        assert_eq!(sun_line(0, None, None), "SR --:-- SS --:--");
    }

    #[test]
    fn clock_and_event_fields() {
        assert_eq!(format_hms(14 * 3600 + 5 * 60 + 9), "14:05:09");
        let mut a = res("W1VE", 3600, 7200);
        a.event = "CQ WW".into();
        let mut b = res("W1VE", 7200, 10800);
        b.event = "CQ WW".into();
        let c = res("W1VE", 10800, 14400); // same callsign, no event: separate line
        let merged = merge_runs(&[a, b, c]);
        assert_eq!(merged.len(), 2);
        assert_eq!((merged[0].start, merged[0].end, merged[0].event.as_str()), (3600, 10800, "CQ WW"));
        let body = br#"{"radio":"R","nowUtc":1,"dayStartUtc":0,"dayEndUtc":86400,"latitude":-12.1667,"longitude":33.4667,
            "reservations":[{"callsign":"A","startUtc":0,"endUtc":3600,"description":"Field Day"}]}"#;
        let s = parse_schedule(body).unwrap();
        assert_eq!((s.latitude, s.longitude), (Some(-12.1667), Some(33.4667)));
        assert_eq!(s.items[0].event, "Field Day");
    }

    #[test]
    fn long_poll_url_and_version() {
        let cfg = Config { radio: "Hospital IC-7610".into(), server: "https://x.org".into(), club: "N1XXX".into() };
        assert_eq!(feed_url(&cfg, None), "https://x.org/N1XXX/api/public/schedule?radio=Hospital%20IC-7610");
        assert_eq!(feed_url(&cfg, Some("abc-0-3")), "https://x.org/N1XXX/api/public/schedule?radio=Hospital%20IC-7610&since=abc-0-3");
        let body = br#"{"radio":"R","nowUtc":1,"dayStartUtc":0,"dayEndUtc":86400,"reservations":[],"version":"abc-0-3"}"#;
        assert_eq!(parse_schedule(body).unwrap().version.as_deref(), Some("abc-0-3"));
    }

    #[test]
    fn status_line_shows_live() {
        let mut st = state_with(vec![]);
        st.live = true;
        assert_eq!(make_view(&st, 100).status, "Live \u{b7} updated 05:00 UTC");
    }

    #[test]
    fn last_hour_of_day_ends_at_2400() {
        let st = state_with(vec![res("A", 23 * 3600, 86_400)]);
        assert_eq!(make_view(&st, 100).rows[0].time, "23:00\u{2013}24:00");
    }

    #[test]
    fn parses_status_and_config() {
        let body = br#"{"radio":"R","nowUtc":1,"dayStartUtc":0,"dayEndUtc":86400,"reservations":[],
            "status":"available","statusLabel":"Available, check internet","statusUpdatedAt":60,
            "statusUpdatedBy":"N1ABC","config":"  Hex beam  "}"#;
        let s = parse_schedule(body).unwrap();
        assert_eq!(s.status.as_deref(), Some("available"));
        assert_eq!(s.status_label.as_deref(), Some("Available, check internet"));
        assert_eq!((s.status_at, s.status_by.as_deref()), (Some(60), Some("N1ABC")));
        assert_eq!(s.config, "Hex beam");
        // An older server without these fields still parses.
        let old = parse_schedule(br#"{"radio":"R","nowUtc":1,"dayStartUtc":0,"dayEndUtc":86400,"reservations":[]}"#).unwrap();
        assert_eq!((old.status, old.config), (None, String::new()));
    }

    /// Render a view with the real GDI code to a 24-bit BMP.
    unsafe fn render_bmp(v: &View, path: &str) -> (i32, i32) {
        let m = Metrics { scale: 1.0 };
        let w = m.width();
        let h = measure_height(v, &m);
        let screen = GetDC(null_mut());
        let mem = CreateCompatibleDC(screen);
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp);
        draw(mem, v, &m, w, h);
        assert_eq!(GetPixel(mem, 3, 3), BLACK, "title bar is black");
        assert_eq!(GetPixel(mem, 4, h / 2), WHITE, "body is white");

        let mut info: BITMAPINFO = zeroed();
        info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = w;
        info.bmiHeader.biHeight = h;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        let mut px = vec![0u8; (w * h * 4) as usize];
        SelectObject(mem, old);
        GetDIBits(mem, bmp, 0, h as u32, px.as_mut_ptr() as *mut c_void, &mut info, DIB_RGB_COLORS);
        DeleteObject(bmp);
        DeleteDC(mem);
        ReleaseDC(null_mut(), screen);

        let mut file = Vec::new();
        file.extend_from_slice(b"BM");
        file.extend_from_slice(&(54 + px.len() as u32).to_le_bytes());
        file.extend_from_slice(&[0, 0, 0, 0, 54, 0, 0, 0]);
        file.extend_from_slice(std::slice::from_raw_parts(&info.bmiHeader as *const _ as *const u8, 40));
        file.extend_from_slice(&px);
        std::fs::write(path, file).unwrap();
        (w, h)
    }

    /// Renders the panel with generic sample data and saves target/preview-*.bmp
    /// (used for the landing-page graphics), so the layout can be checked
    /// without a desktop.
    #[test]
    fn renders_preview_bitmaps() {
        let _ = STATE.set(Mutex::new(state_with(vec![])));
        let day = 1_796_342_400; // Fri 4 Dec 2026 00:00 UTC
        let hour = |h: i64| day + h * 3600;
        let mut s = sched(vec![
            res("W1AW", hour(8), hour(9)),
            res("W1AW", hour(9), hour(10)),
            res("K1XYZ", hour(11), hour(12)),
            Reservation { event: "CQ WW DX CW".into(), ..res("N1ABC", hour(14), hour(15)) },
            Reservation { event: "CQ WW DX CW".into(), ..res("N1ABC", hour(15), hour(16)) },
            res("W1VE", hour(20), hour(22)),
        ]);
        s.radio = "IC-7610 Remote".into();
        s.title = Some("Ourtown ARC".into());
        s.day_start = day;
        s.day_end = day + 86_400;
        s.status = Some("available".into());
        s.status_label = Some("Available, check internet".into());
        s.status_at = Some(hour(9) + 40 * 60);
        s.status_by = Some("N1ABC".into());
        s.latitude = Some(43.66);
        s.longitude = Some(-70.26);
        s.config = "IC-7610 with RemoteRig, 100 W. Hex beam at 15 m on a rotator; 80/40 m inverted vee on antenna B. \
Log with N1MM+; CW via WinKeyer. Amplifier off unless arranged with the station manager. \
Please set the status to Radio Down if anything misbehaves, and leave the rig on 20 m when you finish."
            .into();
        let mut st = State {
            radio: s.radio.clone(),
            schedule: Some(s),
            offset_ms: 0,
            last_ok: Some(hour(14) + 25 * 60),
            error: None,
            live: true,
        };
        let now = hour(14) + 27 * 60;
        let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/target");
        let mut v = make_view(&st, now);
        v.clock_local = "09:27:05".into(); // US Eastern (EST, UTC-5) in the picture
        assert_eq!(v.title, "Ourtown ARC");
        assert!(v.rows.iter().any(|r| r.current && r.who == "N1ABC"));
        assert!(v.sun.starts_with("SR 1"), "{}", v.sun);
        unsafe {
            render_bmp(&v, &format!("{dir}/preview-available.bmp"));
        }

        let s = st.schedule.as_mut().unwrap();
        s.status = Some("off_notice".into());
        s.status_label = Some("Off until further notice. Check with the station manager.".into());
        let mut v = make_view(&st, now);
        v.clock_local = "09:27:05".into();
        unsafe {
            render_bmp(&v, &format!("{dir}/preview-down.bmp"));
        }
    }

    #[test]
    fn title_comes_from_feed_with_fallback() {
        let with = br#"{"title":" Ourtown ARC ","clubCallsign":"N1XXX","radio":"R","nowUtc":1,"dayStartUtc":0,"dayEndUtc":86400,"reservations":[]}"#;
        let s = parse_schedule(with).unwrap();
        assert_eq!(s.title.as_deref(), Some("Ourtown ARC"));
        let mut st = state_with(vec![]);
        st.schedule = Some(s);
        assert_eq!(make_view(&st, 100).title, "Ourtown ARC");
        let without = br#"{"radio":"R","nowUtc":1,"dayStartUtc":0,"dayEndUtc":86400,"reservations":[]}"#;
        assert_eq!(parse_schedule(without).unwrap().title, None);
        assert_eq!(make_view(&state_with(vec![]), 100).title, "Remote Radio Scheduler");
        st.schedule = None;
        assert_eq!(make_view(&st, 100).title, "Remote Radio Scheduler");
    }

    #[test]
    fn club_check_url() {
        assert_eq!(club_url("https://scheduler.remote.radio", "N1XXX"), "https://scheduler.remote.radio/N1XXX/api/club");
    }
    #[test]
    fn view_status_when_offline() {
        let mut st = state_with(vec![]);
        st.error = Some("Cannot reach scheduler".into());
        assert_eq!(make_view(&st, 100).status, "Cannot reach scheduler \u{b7} last update 05:00 UTC");
        st.last_ok = None;
        assert_eq!(make_view(&st, 100).status, "Cannot reach scheduler");
    }
}
