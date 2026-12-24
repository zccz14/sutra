CREATE TABLE IF NOT EXISTS sutras (
  full_name TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  owner TEXT NOT NULL,
  repo TEXT NOT NULL,
  owner_avatar_url TEXT NOT NULL DEFAULT '',
  html_url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT '',
  topics_json TEXT NOT NULL DEFAULT '[]',
  stars INTEGER NOT NULL DEFAULT 0,
  forks INTEGER NOT NULL DEFAULT 0,
  default_branch TEXT NOT NULL DEFAULT 'main',
  sutra_path TEXT NOT NULL DEFAULT 'sutra.json',
  commit_sha TEXT NOT NULL DEFAULT '',
  repo_pushed_at TEXT NOT NULL DEFAULT '',
  sutra_version INTEGER NOT NULL DEFAULT 1,
  scope_json TEXT NOT NULL DEFAULT '{}',
  limits_json TEXT NOT NULL DEFAULT '{}',
  contract_count INTEGER NOT NULL DEFAULT 0,
  abstract_count INTEGER NOT NULL DEFAULT 0,
  concrete_count INTEGER NOT NULL DEFAULT 0,
  slice_count INTEGER NOT NULL DEFAULT 0,
  total_slice_lines INTEGER NOT NULL DEFAULT 0,
  first_axiom TEXT NOT NULL DEFAULT '',
  raw_bytes INTEGER NOT NULL DEFAULT 0,
  raw_sha256 TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  discovered_at INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sutras_stars ON sutras (stars DESC, fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_sutras_fetched ON sutras (fetched_at ASC);
CREATE INDEX IF NOT EXISTS idx_sutras_updated ON sutras (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sutras_contracts ON sutras (contract_count DESC, stars DESC);

CREATE TABLE IF NOT EXISTS sutra_entries (
  full_name TEXT NOT NULL,
  ord INTEGER NOT NULL,
  entry_id TEXT NOT NULL,
  rank TEXT NOT NULL,
  text TEXT NOT NULL,
  slices_json TEXT NOT NULL DEFAULT '[]',
  slice_count INTEGER NOT NULL DEFAULT 0,
  slice_lines INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (full_name, ord),
  FOREIGN KEY (full_name) REFERENCES sutras(full_name) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sutra_entries_id ON sutra_entries (full_name, entry_id);

CREATE TABLE IF NOT EXISTS discovery_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  candidates_found INTEGER NOT NULL DEFAULT 0,
  ingested_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running',
  notes TEXT NOT NULL DEFAULT ''
);
