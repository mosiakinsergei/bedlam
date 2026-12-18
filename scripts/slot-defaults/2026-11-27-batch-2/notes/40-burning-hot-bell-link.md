# 40 Burning Hot Bell Link

Changed (`changes/40-burning-hot-bell-link.mjs`), lightly. The package's reference stills and
clips are of plain Burning Hot (5 lines, 5x3) and there is no game document, so the game was
judged from facts.json and videos.json; the stills only confirm the symbol art, the expanding
clover, the Jackpot Cards bar and that there is no title screen.

## What changed and why

- **Jackpot Cards plates.** They were four black pills with a tiny suit and no amount. Now
  spade, heart, diamond, club in the order of the game's top bar, hearts and diamonds on red,
  with amounts ($25,000, $5,000, $500, $100). The amounts are plausible placeholders: the stills
  show demo "FUN" millions, which mean nothing in a campaign's money.
- **Star scatter** (`special-star.png`) added to the pool; facts list Dollar and Star scatters
  and only the Dollar was there.
- **Reels** in a plain dark-green window with a thin gold line instead of the riveted gold
  cabinet (the game's reels are dark strips with a thin gold edge, no cabinet).
- **Bell Link badge** (`slot/effects/bell-link-badge.png`) at the top right over the logo, since
  the logo file reads only "40 BURNING HOT". Same construction as on 40 Super Hot: a one-plate
  `jackpots` element (id `bell-link`) drawn with the badge art and a blank label, because the
  engine has no plain image element and refuses an effect file as a character.
- **Left as it was:** the spins (three lemons; clovers expanding on reels 2 and 4 with 7s on
  reels 1, 3, 5 of the third row, $125) and no title screen. The audit's zigzag pay line is an
  engine matter and this branch already draws it straight through the expanded reels.

## The final sheet

9:16 at 1, 5, 9, 12 s: badge, readable plates, logo, the straight line through 7 - clover - 7 -
clover - 7 and the WIN amount under the reels. Better than the old row (empty plates, zigzag
line, nothing of Bell Link), but a modest change. 16:9: the plates stack at the right of the
reels and the badge sits alone at the left; the logo is clipped by the top edge there, as before
this change (layout, not touched).

## Still different

- **Bell Link round** (art): the only bell in the package (`high-bell.png`) is Burning Hot's
  ordinary paying bell. The Bell Link symbol, a golden bell with a cash value on it, is not
  there, and writing values on the ordinary bell would pass one symbol off as another, so no
  hold-and-win round was built. With the art it is data (`respin`, a `coins` trigger of 6+,
  respins, the four link jackpots).
- **Bell Link jackpot levels** (data, once known): names and values are in no source.
- **Logo** (art): a "40 Burning Hot Bell Link" logo would replace the wordmark plus badge.
- **Reel strips** (art): the game's separate gold-edged strips need a frame cut from real stills
  of this game; `gameplay/reference/*` should be replaced with this game's own (they are
  Burning Hot's).
- **BAR symbol** named in the facts is not in the package.
- Jackpot values are small on four plates across a tall frame (engine: plate text size).

Render times worth a look: 5, 9.
