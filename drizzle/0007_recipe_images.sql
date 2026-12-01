CREATE TABLE IF NOT EXISTS project73_culinary_recipe_images (
  user_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  metadata TEXT,
  image_base64 TEXT,
  content_type TEXT,
  checked_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id, recipe_id)
);
CREATE INDEX IF NOT EXISTS idx_culinary_recipe_images_expiry ON project73_culinary_recipe_images (user_id, expires_at);
