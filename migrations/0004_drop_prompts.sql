-- Prompts were removed from the product. Variants reference actions, so drop
-- them first. This permanently deletes any stored prompt text.
DROP TABLE IF EXISTS prompt_variants;
DROP TABLE IF EXISTS prompt_actions;
