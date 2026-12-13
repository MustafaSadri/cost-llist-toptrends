-- Initial schema for Cost Intelligence.
-- CARGO and CONTAINER are stored in the same tables but are always kept apart by the
-- "category" column: the unique key is (category, name_key), so an item with the same
-- name in both tabs is two completely independent records.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE users (
  id             SERIAL PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'viewer')),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  token_version  INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at  TIMESTAMPTZ
);

CREATE TABLE products (
  id               SERIAL PRIMARY KEY,
  category         TEXT NOT NULL CHECK (category IN ('CARGO', 'CONTAINER')),
  name             TEXT NOT NULL,          -- as written in the sheet
  name_key         TEXT NOT NULL,          -- normalised (upper-case, single spaces) for matching
  rate             NUMERIC(18, 4),
  dollar           NUMERIC(18, 4),
  rmb              NUMERIC(18, 4),
  rate_text        TEXT,                   -- original cell text when it is not a plain number
  dollar_text      TEXT,
  rmb_text         TEXT,
  date_updated     DATE,
  date_text        TEXT,
  section_date     DATE,                   -- from the nearest "DATE: ..." separator row above
  sheet_row        INTEGER,
  occurrences      INTEGER NOT NULL DEFAULT 1,  -- how many rows in the tab carry this item name
  row_hash         TEXT NOT NULL,          -- detects any change to the row
  price_fingerprint TEXT NOT NULL,         -- detects price/date changes (drives price history)
  is_deleted      BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at       TIMESTAMPTZ,
  first_seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_changed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT products_category_name_key UNIQUE (category, name_key)
);

CREATE INDEX products_name_trgm_idx ON products USING gin (name_key gin_trgm_ops);
CREATE INDEX products_category_active_idx ON products (category, is_deleted);
CREATE INDEX products_date_idx ON products (date_updated);

CREATE TABLE price_history (
  id            BIGSERIAL PRIMARY KEY,
  product_id    INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  category      TEXT NOT NULL CHECK (category IN ('CARGO', 'CONTAINER')),
  rate          NUMERIC(18, 4),
  dollar        NUMERIC(18, 4),
  rmb           NUMERIC(18, 4),
  date_updated  DATE,
  fingerprint   TEXT NOT NULL,
  source        TEXT NOT NULL CHECK (source IN ('sheet', 'change')),
  sheet_row     INTEGER,
  observed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX price_history_product_idx ON price_history (product_id, observed_at);

CREATE TABLE sync_runs (
  id            SERIAL PRIMARY KEY,
  trigger       TEXT NOT NULL CHECK (trigger IN ('scheduled', 'manual', 'startup', 'cli')),
  triggered_by  INTEGER REFERENCES users (id) ON DELETE SET NULL,
  status        TEXT NOT NULL CHECK (status IN ('running', 'success', 'partial', 'failed')),
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at   TIMESTAMPTZ,
  duration_ms   INTEGER,
  stats         JSONB NOT NULL DEFAULT '{}'::jsonb,
  warnings      JSONB NOT NULL DEFAULT '[]'::jsonb,
  error         TEXT
);

CREATE INDEX sync_runs_started_idx ON sync_runs (started_at DESC);

CREATE TABLE change_log (
  id           BIGSERIAL PRIMARY KEY,
  sync_run_id  INTEGER REFERENCES sync_runs (id) ON DELETE SET NULL,
  product_id   INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  category     TEXT NOT NULL CHECK (category IN ('CARGO', 'CONTAINER')),
  change_type  TEXT NOT NULL CHECK (change_type IN ('added', 'modified', 'deleted', 'restored')),
  before       JSONB,
  after        JSONB,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX change_log_created_idx ON change_log (created_at DESC);
CREATE INDEX change_log_product_idx ON change_log (product_id, created_at DESC);

CREATE TABLE app_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  INTEGER REFERENCES users (id) ON DELETE SET NULL
);

INSERT INTO app_settings (key, value) VALUES
  ('calculator', '{"currencyLabel": "Rate", "usdToLocal": 0, "rmbToLocal": 0, "defaultDutyPercent": 0, "defaultMarginPercent": 0}'::jsonb);
