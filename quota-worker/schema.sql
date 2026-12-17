CREATE TABLE IF NOT EXISTS gemini_daily_usage (
  pacific_day TEXT PRIMARY KEY NOT NULL,
  requests INTEGER NOT NULL CHECK (requests >= 0)
) STRICT;
