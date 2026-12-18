-- How large each market's disclaimer badges show in each ad format, as a
-- JSON object of format id to a multiple of the template's size (missing:
-- 1). Null: the template's size everywhere.
ALTER TABLE markets ADD COLUMN badge_sizes TEXT;
