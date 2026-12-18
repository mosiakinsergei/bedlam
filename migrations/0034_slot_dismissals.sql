-- People remove slot takes they don't want from the picker. The take stays
-- (for comparing models later); it just isn't offered any more.
ALTER TABLE campaign_slots ADD COLUMN dismissed_at TEXT;
