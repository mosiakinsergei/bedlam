# 40 Super Hot Bell Link

Changed (`changes/40-super-hot-bell-link.mjs`), from facts only: the package has no reference
stills, no clips and no game document, so nothing here was checked against the real game.

## What changed and why

- **Logo** 1.9 times larger and to the left in the tall formats (it was about 9% of the width
  and unreadable); the slot starts a little lower to make the room.
- **Bell Link badge** (`slot/effects/bell-link-badge.png`, the pack's own) beside the logo. The
  engine has no plain image element and refuses an effect file as a character, so the badge is
  a one-plate `jackpots` element (id `bell-link`) drawn with the badge art and a blank label.
  It shows as "Jackpots" in the builder; switch it off there if this is not wanted.
- **Win.** No BIG WIN title and no ribbon: the facts say classic EGT fruit slots count the win
  up with no title screen, and the title was an inferred look. The amount ($1,250) counts up as
  plain gold figures over the dimmed reels, with the coins. The ribbon cut by both edges is gone
  with it.
- **The 7** (stored as `wild.png`) has the weight of a top symbol (2, was 0.5): in 40 Super Hot
  it is the best paying symbol and lands stacked, it is not a wild.
- Spins are unchanged: three lemons, then five 7s on the second row with watermelons on the top
  and bottom rows (three straight lines of the 40).

## The final sheet

9:16 at 1, 5, 9, 12 s: readable logo with the small badge at its right, the three winning rows,
then the amount counting up over the reels. Better than the old row in the logo and the win
(nothing cut, no invented title). 16:9 at 5 and 9 s: clean; the logo touches the panel's top
edge there as it did before.

## Still different, or unknown

- **Bell Link itself** (art): no bell symbol with a blank face for values is in the package, so
  the bells, the link (hold-and-win) round and its jackpots are not built. With the bell art it
  is data: `respin` with lives 3, plates and four jackpots, a trigger spin with a `coins` rule
  and respins.
- **Jackpot plates** (data, once known): the link levels and the Jackpot Cards suits are not
  added, because their names, values and colours for this game are in no source we have.
- **Frame, grid, lines** are assumed (5x4, 40 lines, like the sibling); the drawn gold-red panel
  is not from the game. Needs screenshots.
- **Win look** needs a recording of a real win.
- The pay line through the top row runs a few pixels past the panel on both sides (engine).
- The lower 40% of the tall frame is plain background, as before.

Render times worth a look: 5, 9, 12.
