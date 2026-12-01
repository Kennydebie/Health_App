CREATE TABLE IF NOT EXISTS project73_account_leases (
  user_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id, scope)
);
CREATE TABLE IF NOT EXISTS project73_cart_ownership (
  user_id TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project73_research_rounds (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  cycle_start TEXT NOT NULL,
  due_slot TEXT NOT NULL,
  started_at TEXT NOT NULL,
  status TEXT NOT NULL,
  reserved_cost_microusd INTEGER NOT NULL DEFAULT 0,
  actual_cost_microusd INTEGER,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, due_slot)
);
CREATE INDEX IF NOT EXISTS idx_project73_research_rounds_user_started ON project73_research_rounds (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_project73_research_rounds_started ON project73_research_rounds (started_at);
CREATE TABLE IF NOT EXISTS project73_research_scheduler (
  source TEXT PRIMARY KEY,
  last_seen_at TEXT NOT NULL
);
