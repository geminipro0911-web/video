CREATE TABLE voice_requests (
  token_hash TEXT PRIMARY KEY,
  keys_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
