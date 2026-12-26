CREATE TABLE IF NOT EXISTS sutra_translations (
  text_sha256 TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (text_sha256, target_lang)
);

CREATE INDEX IF NOT EXISTS idx_sutra_translations_created ON sutra_translations (created_at DESC);

CREATE TABLE IF NOT EXISTS translation_usage_daily (
  day_utc TEXT PRIMARY KEY,
  chars_translated INTEGER NOT NULL DEFAULT 0,
  entries_translated INTEGER NOT NULL DEFAULT 0,
  requests_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
