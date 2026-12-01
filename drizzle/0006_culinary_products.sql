CREATE TABLE IF NOT EXISTS project73_culinary_products (
  user_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  category TEXT,
  price_cents INTEGER,
  unavailable INTEGER,
  package_size TEXT,
  promo_label TEXT,
  verified_at TEXT,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_project73_culinary_products_name ON project73_culinary_products (user_id, normalized_name);
CREATE INDEX IF NOT EXISTS idx_project73_culinary_products_verified ON project73_culinary_products (user_id, verified_at DESC);
CREATE TABLE IF NOT EXISTS project73_culinary_product_links (
  user_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, ingredient_id, product_id)
);
CREATE TABLE IF NOT EXISTS project73_culinary_product_observations (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  ingredient_id TEXT,
  kind TEXT NOT NULL,
  query TEXT,
  observed_at TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project73_culinary_observations_product ON project73_culinary_product_observations (user_id, product_id, observed_at DESC);
