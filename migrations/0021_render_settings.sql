-- Per-campaign adjustments to the rendered videos (text size, word spacing,
-- logo size and shadow, effects, packshot length), for all formats and per
-- format, as JSON. NULL means the template's defaults.
ALTER TABLE campaigns ADD COLUMN render_settings TEXT;
