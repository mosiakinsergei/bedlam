# Eruption Blaze CASHINGO

Changed (`changes/eruption-blaze-cashingo.mjs`).

## What changed and why

- **Window.** The package's `slot/frame.png` is redrawn art about 1.8:1; the game's 5x5 window is
  nearly square. With it the cells were 2:1 and the symbols about 45% of a cell. The frame is now
  a drawn panel: black reels, a thin glowing gold-orange line, dividers, square cells
  (`frame.kind "panel"`, style neon). Symbols fill 0.92 of their cells, as in the reference.
- **Cash fireballs** now fill a cell and their values can be read ($2, $4).
- **Spins.** Three clubs on the middle row with a fireball in view ($1.00, the clip's own win);
  then five BARs on the middle row with reel 4 all BARs, as the game's still shows that reel, and
  three fireballs. The big win is $60 (30x the clip's 2.00 bet) instead of $2,760 for one line.
- **Jackpots** have the game's amounts and colours: GRAND 10,000 (red), MAJOR 1,000 (magenta),
  MINOR 100 (purple), MINI 30 (green), a little larger.
- **Win.** The blue plate with the amount sits right under the title, over the reels (the game
  shows its win on a blue plate inside the window); it was far below on bare lava.
- **Logo** 1.7 times larger and no longer behind a frame edge.

## The final sheet

9:16 at 1 to 12 s: the slot now takes 30 to 80% of the height against 26 to 55%, symbols are
about twice the size, jackpots readable on top, title and amount together over the reels. 16:9
(3, 7, 12 s): reels right of centre as in the game, nothing cut or overlapping.

## Still different

- **The Cashingo card** (engine): the 5x5 card of lava balls beside the reels, blue cash balls
  flying to it, lines on it leading to jackpots. No second board exists in the engine, so
  `special-blue-cash-ball.png` and `special-lava-ball.png` stay unused. This is the game's
  mechanic and the main thing missing.
- **The fire meter with its three badges over the reels** (art): it only exists inside the
  squashed frame.png, so it went with the frame. A frame re-cut at the real proportions
  (about 1.07:1 window) would bring it back; then `frame.kind` goes back to "asset".
- **Cash values** are small on the fireballs and written "$4", the game writes a bold "4.00"
  across the ball (engine: the size of a coin's value).
- **Jackpot plates** are drawn pills; the package has the game's four plates
  (`slot/effects/jackpot-*.png`) but the hud takes one art for all plates (engine).
- **Big win**: the only clip has no big-win screen, so BIG WIN, its lettering and tiers remain
  an assumption. Pay lines are not known either (no paytable); a straight middle row is used.
- Random cells can show a 4-high BAR stack or cash balls anywhere; reel strips are unknown.

Render times worth a look: 3, 7, 9, 12.
