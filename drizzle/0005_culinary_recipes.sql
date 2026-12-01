CREATE TABLE IF NOT EXISTS project73_culinary_recipes (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  identity_key TEXT NOT NULL,
  identity_group TEXT NOT NULL,
  payload TEXT NOT NULL,
  first_discovered_at TEXT NOT NULL,
  last_discovered_at TEXT NOT NULL,
  last_planned_at TEXT,
  last_eaten_at TEXT,
  rating TEXT,
  feedback_at TEXT,
  estimated_cost_cents INTEGER,
  cost_verified_at TEXT,
  source_title TEXT,
  source_access TEXT,
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, identity_key)
);
CREATE INDEX IF NOT EXISTS idx_culinary_recipes_group ON project73_culinary_recipes (user_id, identity_group);
CREATE INDEX IF NOT EXISTS idx_culinary_recipes_selection ON project73_culinary_recipes (user_id, last_planned_at, last_discovered_at DESC);
CREATE INDEX IF NOT EXISTS idx_culinary_recipes_library ON project73_culinary_recipes (user_id, first_discovered_at DESC, id);
CREATE TABLE IF NOT EXISTS project73_culinary_recipe_sources (
  user_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  access TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  PRIMARY KEY (user_id, recipe_id, url)
);
CREATE TABLE IF NOT EXISTS project73_culinary_recipe_aliases (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS project73_culinary_imports (
  user_id TEXT PRIMARY KEY NOT NULL,
  imported_at TEXT NOT NULL
);
