-- Site owner console (/owner). The owner signs in with a one-time link sent to
-- the OWNER_EMAIL secret; no password is stored.
CREATE TABLE owner_tokens (
  token_hash    TEXT PRIMARY KEY,              -- SHA-256 hex of the emailed token
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER
);
CREATE TABLE owner_sessions (
  token_hash    TEXT PRIMARY KEY,              -- SHA-256 hex of the rrs_owner cookie
  expires_at    INTEGER NOT NULL
);
-- Record of owner actions, kept after the club itself is gone.
CREATE TABLE owner_audit (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  at            INTEGER NOT NULL,
  action        TEXT NOT NULL,                 -- 'delete_club'
  club_callsign TEXT NOT NULL,
  club_name     TEXT NOT NULL,
  detail        TEXT NOT NULL DEFAULT '',      -- reason entered by the owner, plus counts
  ip            TEXT
);
