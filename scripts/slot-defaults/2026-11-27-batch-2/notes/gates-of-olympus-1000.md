# Gates of Olympus 1000

## What changed and why

- **Symbols at their real size** (fill 0.58 to 0.86). At 1.0 the crowns and chalices overlapped the row above, because the frame's cells are wider than tall; 0.86 fills the cell height without touching.
- **The tumble is a valid, adding sequence** at a 20 bet, and the amount under the reels is the running tumble win: 11 green gems (0.9x) = 18.00; 11 rings (5x) take it to 118.00; 9 chalices (1.5x) to 148.00; then the three orbs 100x + 10x + 2x fly in and multiply it by 112 = 16,576.00, the amount SENSATIONAL! counts to (829x bet, under the 15,000x cap). Before: 4.80 / 6.20 / 24.80 did not match the paytable, and 2,480 was x100 while 112x of orbs was asked for.
- **The orbs now actually land.** In the old spec the last tumble asked for 10 chalices and three orbs but only 8 cells were refilled (a tumble's rules only fill the cells that popped), so the orbs were dropped. Each win now pops 11 cells and the orb rules come before the chalice rule.
- **No stray orbs or 1000x**: the orbs are out of the random pool, so the only multipliers on the board are the three that are summed.
- **Zeus stands by the reels for the whole video** (the animated idle Zeus), instead of a small header figure: above the right corner of the frame in tall formats (the logo moves a little left for him), at the right of the reels in 16:9 with the logo above him. The second Zeus that slid over the win plate is gone.
- **Win screen**: rounded title (lilita) in icy blue with a white edge, pink rim and red slab, arched; coins fly from the screen edges under the title and plate instead of over them. Tier wording SENSATIONAL! is one of the game's four.
- **Bigger board in tall formats** (77% to 90% of the width), lower in the frame; the first drop is quicker (1.15 to 0.85 s, intro 0.4 to 0.2 s) so the board is not empty for long.

## What the final sheets show

9:16 (2, 4, 5.6, 6.4, 7.2, 8, 12 s): full board with large gems; green gems, then rings, then chalices win with lightning; the 10x, 2x and 100x orbs sit on the board, "x2" and "x10" fly to the WIN text and it climbs 148.00 to 16,576.00; SENSATIONAL! over a red plate reading $16,576.00 with nothing on it. 16:9 (6, 7.5, 12 s): Zeus full height at the right of the frame, logo top right, same sequence.

## Still different

- **Engine**: the winged emblem between title and plate (and its art, `slot/win-screens/emblem.png`, is not in the package); the "TUMBLE WIN" plate above the reels with the running win and summed multiplier (no hud kind); Zeus raising his arm and striking the orb with lightning; free spins and the total multiplier.
- **Art**: the orb PNGs have wide transparent padding, so the orbs are smaller than a cell although the gems now fill theirs (re-trim `multiplier-*.png`); the scatter is cell-sized, in the game it is larger than a cell with a big SCATTER label.
- The first second still shows the board dropping in (as the game does); at 0.8 s it is half full.
- In 9:16 Zeus's cape overlaps the frame's top right corner slightly; in 16:9 the logo is small in the top right corner.

Render times worth looking at: 2 and 4 (tumbles), 5.6 to 8 (orbs and multiply), 12 (win screen).
