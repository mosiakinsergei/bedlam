# Slot audit brief (2026-11-27)

Bedlam builds each slot game's reels from the game's own art ("built slot"). A game's
default is a JSON scene spec in production (`game_slot_setups.default_spec`, plus `hud` and
`look`). The owner wants every built slot "as true to the original as possible", and
designers complain the built slots differ from the real games. Your job: audit your slice of
games, one by one, and write a verdict per game. You change nothing in production and
nothing in the repository outside `tmp/slot-audit/`.

Work from `/Users/bocharov.i@brainrocket.com/Documents/web/addx-library` (the main checkout;
do not switch branches, do not commit, do not edit tracked files).

## Per game

1. Run (about 1 minute; production is read only):

   `node --env-file=.env scripts/slot-defaults/audit-2026-11-27/audit-game.mjs <slug> --times 1,3,5,7,9,12`

   It writes `tmp/slot-audit/games/<slug>/`: `facts.json` (the real game's rules: grid,
   pays, features), `setup.json` (our spec, hud, look, closeness), `videos.json` (described
   real gameplay videos: what happens, win banners, moments), `ref-*.jpg` (stills of the REAL
   game: reels, win, big-win), and `<slug>_9x16_<t>s.png` (OUR built slot at those seconds;
   times past the end repeat the last frame). If the render fails, record the error in the
   verdict and move on; don't debug the renderer.
2. Look at the images (Read tool): every `ref-*` and at least three of ours (an early spin,
   a mid one, the last). Read facts.json, videos.json and the spec in setup.json.
3. Compare OURS with the REAL game. Check each of these and be concrete (name the thing):
   - **Grid**: columns × rows, shaped windows, megaways top reel, as facts say and refs show.
   - **Symbols**: the real set, sizes and fill in their cells, no stretched/tiny/cropped art,
     no symbols that aren't this game's.
   - **Frame and reels background**: real frame art vs a drawn panel; colours; proportions.
   - **Logo and header**: present, right place and size compared with the reference.
   - **Characters**: the game's character present where the real game has it.
   - **Signature mechanic**: what the game is known for (facts.features): tumble,
     multipliers, collect (fisherman), hold-and-win, expanding wilds/symbols, free spins with
     a growing multiplier, jackpots, mystery symbols, wheel… Does our spec's spins show it?
     Does it play a mechanic the game doesn't have?
   - **Game UI (hud)**: jackpot plates, multiplier ladders, ways counter, meters the real
     game shows on screen; missing, wrong values, or badly placed/overlapping.
   - **Win presentation**: win title wording and tiers (real banners are quoted in
     videos.json/facts), lettering style and colours vs the big-win reference, plaque,
     amount legible, nothing overlapping (e.g. two texts drawn on top of each other),
     coins/effects.
   - **Plain defects** in our render: overlapping text, elements off screen, empty or
     broken art, wrong z-order, unreadable text.
4. Write `tmp/slot-audit/games/<slug>/verdict.json`:

```json
{
  "slug": "…",
  "rendered": true,
  "fidelity": "good | ok | weak | broken",
  "summary": "one or two sentences a designer would agree with",
  "defects": ["plain bugs visible in our render, each one line"],
  "differences": [
    {
      "area": "grid | symbols | frame | logo | characters | mechanic | hud | win | effects",
      "real": "what the real game shows/does",
      "ours": "what ours shows/does",
      "fix": "data | engine | art",
      "how": "data: the exact spec/hud/look change (path and value). engine: the feature the engine lacks. art: the file the package lacks."
    }
  ],
  "missing_reference": false
}
```

   `fix: "data"` only when the engine can already do it and the change is in the game's
   spec, hud or look. To judge that, read the spec schema: `SCHEMA_DOC` in
   `src/render/built-slot/engine/spec.ts` (starts near line 2135), the hud kinds in
   `src/render/built-slot/hud.ts`, and one worked example,
   `scripts/slot-defaults/2026-11-10-batch-1.mjs`. Known engine gaps (use `fix: "engine"`
   and name which): a free-spins round (counter, growing total multiplier, retrigger),
   win-tier escalation (BIG → MEGA → …), wild and win multipliers, held reels with a respin,
   wheel and pick bonuses, mystery symbols, special hold-and-win coins, a banner behind the
   win title, a 3D shade colour for the amount, a win-screen emblem.
   Without reference stills, judge from facts and videos, set `missing_reference: true`,
   and say so in the summary. Be honest and specific; "looks fine" needs a reason too. Don't
   pad: a game that matches gets an empty `differences`.

## Rules

- Each game's treatment is its own: never propose one template for all games.
- Never write to D1 or R2, never run wrangler with anything but the helper's SELECTs.
- Don't print or log anything from `.env`.
- Do the games in the order of your slice file (games with campaigns come first). Finish
  every game in the slice; don't stop early. If a game takes more than ~6 minutes, write
  what you have and go on.
- Run one render at a time (other auditors share this machine).

## When done

Reply with only: how many games you finished, how many each of good/ok/weak/broken, any
render failures (slug + one line), and the five most common differences in your slice. The
detail lives in the verdict files.

## Correction (added while the audit was running)

Until 11:13 the helper rendered the slot WITHOUT the game's stored UI list (`setup.json` →
`hud`), so in those renders jackpot plates, meters, ways counters and ladders were missing
through the tool's fault, not the product's. The helper now draws it. If a verdict you
already wrote says a hud element is "configured but not drawn", that finding is void: don't
repeat it for later games, and for games you render from now on judge the hud as drawn.
