-- When a take's cut-out was sent, so one stuck far longer than the
-- background removal normally takes is marked failed instead of running
-- forever. Null for cut-outs sent before this column.
ALTER TABLE campaign_slots ADD COLUMN cutout_started_at TEXT;
