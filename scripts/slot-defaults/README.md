# Built-slot defaults, changed by hand

A game's default built slot (`game_slot_setups.default_spec`) and its game UI
list (`hud`) came from Slot Lab. When a default leaves out something the game
is known for, it is corrected here, one game at a time: each game's change is
its own, written against its facts (`game_facts`) and gameplay videos.

Each batch is a script and the folder it writes:

- `<batch>.mjs` reads the current rows from production (read only) and writes
  `before/<slug>.json`, `after/<slug>.json`, `apply.sql` and `revert.sql`.
- Check a game before applying:
  `node scripts/render-built-slot.mjs <slug> <out dir> --prod --spec scripts/slot-defaults/<batch>/after/<slug>.json`
- The owner approves each batch. Note a Time Travel bookmark, then
  `npx wrangler d1 execute bedlam --remote --file scripts/slot-defaults/<batch>/apply.sql`.
  Every UPDATE checks the row's revision, so a row changed since is left alone.

Campaigns that saved their own slot keep it; the new default shows in campaigns
still on the game's default and after "Back to the default" in the slot builder.
