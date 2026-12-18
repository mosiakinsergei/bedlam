-- Offer layouts belong to brands: each brand lists the arrangements its own
-- ads use (a JSON array of layout ids, the first its default); null offers
-- every arrangement. Campaigns pick among the brand's.
ALTER TABLE brands ADD COLUMN offer_layouts TEXT;

-- What a brand file is for when its kind is shared: the offer box and its
-- ribbon are stored as "badge" rows like the free spins icon (brand_files'
-- kind CHECK can't be widened additively). Free text, checked by the app.
ALTER TABLE brand_files ADD COLUMN purpose TEXT;
