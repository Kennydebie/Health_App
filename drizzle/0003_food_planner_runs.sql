CREATE TABLE IF NOT EXISTS project73_planning_runs (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  cycle_start TEXT NOT NULL,
  run_key TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('scheduled', 'manual', 'app_open')),
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  message TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  UNIQUE (user_id, run_key)
);
CREATE INDEX IF NOT EXISTS idx_project73_planning_runs_user ON project73_planning_runs (user_id, cycle_start DESC);
