-- Club callsigns as bookable resources. A club callsign (e.g. W1AW) may be used
-- by one operator at a time, so it is scheduled exactly like a station: same
-- reservations table, same one-hour blocks, same conflict rules.
--   station  : a remote radio location (status, configuration, location, desktop feed)
--   callsign : a club callsign (name is the callsign; no status/config/location)
ALTER TABLE radios ADD COLUMN kind TEXT NOT NULL DEFAULT 'station' CHECK (kind IN ('station', 'callsign'));
