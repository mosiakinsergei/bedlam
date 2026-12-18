-- Who added each piece of game content. Everyone can now upload; people edit
-- and delete what they added, admins edit and delete anything. Existing rows
-- keep NULL, which only admins may change. Additive: previews share
-- production D1.
ALTER TABLE assets ADD COLUMN created_by TEXT;
ALTER TABLE motion_files ADD COLUMN created_by TEXT;
ALTER TABLE screencast_links ADD COLUMN created_by TEXT;
ALTER TABLE projects ADD COLUMN created_by TEXT;
