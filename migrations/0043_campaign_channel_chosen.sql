-- OSMM or PSMM is no longer decided when a campaign is created (owner,
-- 2026-10-22): the same art and motion often serve both, so the text layout
-- and disclaimer are picked later, in the campaign or before files are made.
-- `campaigns.channel` stays NOT NULL and is the layout the editors preview;
-- this flag says whether a person has chosen it. Existing campaigns were
-- created with a channel, so they count as chosen. Additive only.
ALTER TABLE campaigns ADD COLUMN channel_chosen INTEGER NOT NULL DEFAULT 1 CHECK (channel_chosen IN (0, 1));
