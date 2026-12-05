CREATE TABLE IF NOT EXISTS tokens (
  hash TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  token TEXT,
  used_at TEXT,
  name TEXT,
  instagram TEXT,
  ip TEXT,
  city TEXT,
  country TEXT,
  lat TEXT,
  lon TEXT,
  last_seen TEXT,
  points INTEGER NOT NULL DEFAULT 0,
  progress TEXT
);

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
