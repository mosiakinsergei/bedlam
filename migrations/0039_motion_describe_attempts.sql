-- Gameplay videos are described on the server too, by a scheduled job, when
-- the uploader's tab closed before it described them. It counts its tries so
-- a video the model can't read isn't sent again forever.
ALTER TABLE motion_files ADD COLUMN describe_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE motion_files ADD COLUMN describe_attempted_at TEXT;
