-- A campaign's own image and video model; NULL uses the admin default in
-- automation_models. Additive: previews and production share this database.
ALTER TABLE campaigns ADD COLUMN image_model TEXT;
ALTER TABLE campaigns ADD COLUMN video_model TEXT;
