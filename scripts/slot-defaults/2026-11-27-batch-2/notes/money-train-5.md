# Money Train 5

## What changed and why

- **The car fits.** `MONEY TRAIN 5` is part of the frame art (the spec shows no logo), and at `frame.scale` 1.1 it was cut by both edges in 9:16. Now 0.94, with `place.slot` 1.17 for 16:9 so the wide format keeps the size it had.
- **Counters on the car.** `SPINS LEFT` (was RESPINS) and TOTAL WIN sit on the car's body under the window, with the station track just below them, instead of floating in the sky above the lettering. Their edge is the game's cyan.
- **A real Money Cart round.** Three bonus coins start it (the game needs 3+, each 1x to 10x). Values are written on the game's value coin (`special-bonus-coin-reveal.png`, the teal one) instead of over the word BONUS, and on its own SNIPER, COLLECTOR and ARMS DEALER value plates (the `-closed` tiles) instead of on character tiles. The bet multiples follow the reference still (x2, x1, x5, x2, SNIPER x1, COLLECTOR x13, x2, ARMS DEALER x1 at a 5.00 stake). Three spins without a new symbol end the round, so SPINS LEFT reaches 0 before the total. The values add up to the BIG WIN of 135 (27x; the reference BIG WIN is 27.58x).
- **Station track.** No label, and it stays at station 0: no ticket lands in this round, and it used to fill one square per spin from the first base spin.
- **No character on the win.** The game's win screen has none, and the Collector covered the amount's left edge.
- Kept: the owner's Orbitron title and amount, colours, backdrop and layout (2026-10-26).

## The final sheet

9:16 at 2.5, 8, 15.5, 19 s and 16:9 at 8, 15.5 s. The whole car and its lettering are on screen; plates and coins read as the reference still; counters sit on the car and do not overlap the track.

## Still different

- Values read `$10`, not `x2`: every coin value goes through the campaign's money. Engine (multiplier format for coin values).
- The specials do nothing (no collecting, paying, sniping, persistent re-firing, tickets, stations): engine. They are shown as landed values only.
- Empty cells are dark boxes, not round steel hatches: the package has no hatch tile (`respin.blank` stays null). Art.
- The base spin's small WIN amount is gone: it shares its placement with the counters, and moving those onto the car would have pushed it into the window. Engine (separate placement) if it is wanted back.
- The cyan glass plates beside the window, the numbered station icons, the skull emblem between title and amount, and BIG to MEGA to EPIC: engine.
- 16:9: the counter and the track sit under the train, not on it.

## Times worth looking at

9:16: 2.5 (line win), 5 (three coins), 8 and 11 (round), 15.5 (collect), 19 (BIG WIN). 16:9: 8, 15.5.
