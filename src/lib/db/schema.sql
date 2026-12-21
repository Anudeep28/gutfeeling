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
ALTER TABLE report_cache ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'compound';
ALTER TABLE report_cache ADD COLUMN IF NOT EXISTS e_number TEXT;
CREATE INDEX IF NOT EXISTS idx_report_cache_e_number ON report_cache(e_number);

-- Phase 2: EFSA OpenFoodTox health-based guidance values (ADI/TDI/UL/ARfD),
-- loaded by `npm run ingest:openfoodtox`. The dataset is CC BY-ND 4.0, so
-- transformed records live only in this database and are never committed.
CREATE TABLE IF NOT EXISTS dose_references (
  id SERIAL PRIMARY KEY,
  substance TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  cas_number TEXT,
  e_number TEXT,
  kind TEXT NOT NULL,
  value DOUBLE PRECISION NOT NULL,
  unit TEXT NOT NULL,
  mg_per_kg_bw_per_day DOUBLE PRECISION,
  mg_per_day DOUBLE PRECISION,
  population TEXT,
  source_title TEXT,
  source_url TEXT,
  year INTEGER,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dose_references_cas ON dose_references(cas_number);
CREATE INDEX IF NOT EXISTS idx_dose_references_name ON dose_references(normalized_name);
CREATE INDEX IF NOT EXISTS idx_dose_references_enumber ON dose_references(e_number);

-- Phase 3: Open Food Facts product cache (ODbL; attribution shown in UI).
-- Caching respects the API rate limits (~15 product reads/min/IP).
CREATE TABLE IF NOT EXISTS product_cache (
  barcode TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
