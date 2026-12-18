-- A text style's drop shadow below its letters, apart from the glow: Lodur's
-- offer has a sharp dark shadow (no blur) that reads as a 3D edge. Offset and
-- blur are pixels at the style's own size and scale with the text.
ALTER TABLE text_styles ADD COLUMN shadow_color TEXT;
ALTER TABLE text_styles ADD COLUMN shadow_y REAL NOT NULL DEFAULT 0;
ALTER TABLE text_styles ADD COLUMN shadow_blur REAL NOT NULL DEFAULT 0;
