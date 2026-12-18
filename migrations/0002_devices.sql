-- Only the private dashboard deployment uses this enrollment table.
-- The primary key is a public fingerprint. The device secret never leaves its cookie.
CREATE TABLE IF NOT EXISTS test_devices (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=24 AND id NOT GLOB '*[^0-9A-F]*'),
  principal TEXT NOT NULL DEFAULT 'owner',
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  expires INTEGER NOT NULL DEFAULT (unixepoch()+2592000)
);
CREATE INDEX IF NOT EXISTS device_expiry ON test_devices(expires);
CREATE TABLE IF NOT EXISTS test_throttle (
  id TEXT PRIMARY KEY NOT NULL, minute INTEGER NOT NULL, requests INTEGER NOT NULL
);
