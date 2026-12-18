# Batch 2: how each game's change is written

The audit of 2026-11-27 (`../audit-2026-11-27/REPORT.md`, `verdicts.json`) rated these 13
games with campaigns weak. Each gets its own change to its default built slot
(`game_slot_setups.default_spec`) and game UI list (`hud`), so it is closer to the real
game. Nothing is applied to production here: the owner applies `apply.sql` after looking.

Work from this worktree's root. Don't commit, don't push, don't switch branches, don't touch
files outside `scripts/slot-defaults/2026-11-27-batch-2/` and `tmp/`. Never write to D1 or
R2. Don't print anything from `.env`.

## Per game

1. Read the game's verdict (`../audit-2026-11-27/verdicts.json`, the entry with its slug):
   `defects` and every `differences` item with `fix: "data"`. Read the real game:
   `../../../tmp/slot-audit/games/<slug>/` has `facts.json`, `videos.json`, `setup.json`
   (the current spec, hud, look) and `ref-*.jpg` (the real game's stills). Look at the refs.
2. Know what the engine can do before proposing anything: `SCHEMA_DOC` in
   `src/render/built-slot/engine/spec.ts` (near line 2135), the hud kinds in
   `src/render/built-slot/hud.ts`, and the worked examples `../2026-11-10-batch-1.mjs` and
   `../2026-11-24-5-lions-megaways.mjs`. Only use symbol, character and effect ids that are
   in the game's catalog (`setup.json` lists what the spec uses; the batch script passes the
   full `catalog` to `change`, so a change may look ids up there).
3. Write `changes/<slug>.mjs`: `export const why = "…"` (one or two plain sentences: what
   was wrong, what it is now) and `export function change(spec, hud, { catalog, look })`
   that edits `spec` in place and returns the hud list. Keep everything that is already
   right. Make it the game's own: its real grid, its own symbols at the size they fill the
   cells in the reference, its signature mechanic where the engine plays it (collect,
   tumble, multiplier orbs, hold-and-win, expanding symbols, megaways rows), its real
   jackpot names, order and plausible values, its win title wording and tier from
   facts/videos, the character where the real game has it. A win must be a valid win of
   the game (a real line, enough symbols for a pay-anywhere win, amounts that add up to the
   big win shown). Don't invent features the game doesn't have, and don't try to fake a
   feature the engine lacks (free-spins rounds, tier escalation, wheel bonuses): leave it
   and say so in the notes.
4. Build and check: `node --env-file=../../../.env scripts/slot-defaults/2026-11-27-batch-2.mjs <slug>`.
   Every line starting with `!` is the engine refusing or changing something: fix the
   change until there is none.
5. Render beside the real game:
   `python3 scripts/slot-defaults/2026-11-27-batch-2/compare.py <slug>` (about a minute;
   add times such as `2,4,6,8,10,13` to see other moments, and `16:9` as a third argument
   for the wide format). Open the sheet it names (Read tool): top row the real game, then
   the new render, then the old one. Judge the new row honestly against the top row and
   against the old row; iterate (steps 3 to 5) until it is clearly better than the old and
   has no plain defects (overlapping texts, things cut by the edge, unreadable values, an
   empty board at the start). Two or three rounds per game is normal; stop at five.
   The engine in this branch already fixes: the pay line through expanded reels, the logo
   over the reels, the logo under the win title, reels wider than the picture, the
   multiplier landing on the WIN amount. Don't work around those in data.
6. Write `notes/<slug>.md`: what changed and why (plain sentences), what you saw in the
   final sheet, what is still different from the real game and whether that needs an
   engine feature, art the package lacks, or more data work, and the render times worth
   looking at. If a game should not be changed (it already matches with this branch's
   engine, or nothing in data improves it), say so in the note and write no change file.

## When done

Reply with one line per game: changed or not, the one-sentence `why`, and what remains
different. The detail lives in the notes.
