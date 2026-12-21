CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS searches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query TEXT NOT NULL,
  nutrient TEXT,
  status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
  source_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Phase 1: generated reports are cached so a repeat search is instant, does
-- not re-call the evidence APIs / DeepSeek, and does not consume the daily
-- search limit. Searches link to the cache entry they used, which also gives
-- each user a reopenable history.
ALTER TABLE searches ADD COLUMN IF NOT EXISTS cache_key TEXT;
ALTER TABLE searches ADD COLUMN IF NOT EXISTS cached BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE searches ADD COLUMN IF NOT EXISTS bookmarked BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS report_cache (
  cache_key TEXT PRIMARY KEY,
  cid INTEGER,
  query TEXT NOT NULL,
  nutrient TEXT,
  title TEXT NOT NULL,
  evidence JSONB NOT NULL,
  report JSONB NOT NULL,
  source_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_searches_user_created ON searches(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_searches_user_cache_key ON searches(user_id, cache_key);
CREATE INDEX IF NOT EXISTS idx_report_cache_cid ON report_cache(cid);
