-- Ad-automation pilot: character concept stills. Additive only.
-- Several stills are made per campaign; a person picks one, and the hook clip
-- animates that still. `prompt` keeps what each still was asked for.
ALTER TABLE campaign_jobs ADD COLUMN selected INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0, 1));
ALTER TABLE campaign_jobs ADD COLUMN prompt TEXT;

-- Stills now come from an OpenRouter image model, and Seedance 2.5 replaces
-- Seedance 1.0 Pro. Only rows still on the first defaults change.
UPDATE automation_models SET image_model = 'openai/gpt-image-2.5-sunburst'
WHERE id = 1 AND image_model = 'fal-ai/flux-pro/kontext';
UPDATE automation_models SET video_model = 'bytedance/seedance-2.5/image-to-video'
WHERE id = 1 AND video_model = 'fal-ai/bytedance/seedance/v1/pro/image-to-video';
