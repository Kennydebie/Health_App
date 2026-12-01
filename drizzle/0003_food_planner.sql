CREATE TABLE IF NOT EXISTS project73_planner_cycles (
  user_id TEXT NOT NULL,
  cycle_start TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, cycle_start)
);
CREATE TABLE IF NOT EXISTS project73_planner_leases (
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
CREATE TABLE IF NOT EXISTS project73_purchase_imports (
  user_id TEXT NOT NULL,
  purchase_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  PRIMARY KEY (user_id, purchase_id)
);
