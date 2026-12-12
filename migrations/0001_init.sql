-- Remote Radio Scheduler: initial schema (docs/DESIGN.md section 3).
-- All times are UTC epoch seconds. D1 enforces foreign keys.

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
