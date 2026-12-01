CREATE TABLE IF NOT EXISTS project75_planner_image_attempts (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 6),
  kind TEXT NOT NULL CHECK (kind IN ('recipe', 'product')),
  image_key TEXT NOT NULL,
  claim_token TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  lease_until INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'saving', 'succeeded', 'failed')),
  finished_at INTEGER,
  error_code TEXT,
  PRIMARY KEY (user_id, day, slot),
  UNIQUE (user_id, kind, image_key, day)
);
CREATE INDEX IF NOT EXISTS idx_planner_image_attempts_key ON project75_planner_image_attempts (user_id, kind, image_key, lease_until);
