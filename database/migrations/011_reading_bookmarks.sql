CREATE TABLE IF NOT EXISTS qke_reading_bookmarks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES qke_users(id) ON DELETE CASCADE,
  surah_number INTEGER NOT NULL CHECK (surah_number BETWEEN 1 AND 114),
  ayah_number INTEGER NOT NULL CHECK (ayah_number >= 1),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, surah_number, ayah_number)
);

CREATE INDEX IF NOT EXISTS idx_reading_bookmarks_user
  ON qke_reading_bookmarks(user_id, surah_number, ayah_number);
