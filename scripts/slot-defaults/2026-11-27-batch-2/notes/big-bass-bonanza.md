# Big Bass Bonanza

## What changed and why

- **The reels fit the screen** in tall formats (reel window 100% to 90% of the width, lower in the frame); reels 1 and 5 are no longer cut.
- **The win adds up.** Before, the fisherman collected fish worth 55 and EPIC WIN! counted to 1,875.50. Now he reels in six fish at a 10 bet: four of 250 (25x) and two of 500 (50x) = 2,000.00, 200x the bet, the size of the recorded EPIC WIN! (20,000 at a 100 bet). The collected total on the fisherman and the win amount are the same number. The fish values are picked by the engine from the list with the spec's seed (1); the list is ordered so that this seed gives that total. If the seed changes, the total must be read again.
- **No valueless fish and no stray fisherman**: money fish and the wild are out of the random pool, so every fish on the board carries a value and the fisherman only lands where the collect puts him (he exists only in free spins).
- **Fisherman trail**: twice as wide (the full reel width), three fishermen already lit as in the reference, and the fourth lights when the fisherman lands instead of one box per spin. For that the first spin is a plain spin of the round with no win (0.7 s hold) rather than a line of aces.
- **Win screen**: title in the western face (rye), more arch and a 5 degree tilt; the amount 1.2 times larger in round white digits with the black outline (lilita); the fisherman who covered the amount is removed (the game shows none); coins fly from the edges under the title and the amount, so no digit is hidden.

## What the final sheet shows

9:16 (1, 3.2, 5.2, 7.4, 9, 12 s): the 5x3 inside the frame with bubble columns, the trail across the top with 3 then 4 lit, six orange fish tiles with $250 / $500, the fisherman on reel 5 showing $2,000 after the collect, then EPIC WIN! and $2,000.00 clear of everything. 16:9 (5.5, 7, 12 s): same, reels full height.

## Still different

- **Art**: the money fish are small in their tiles and the value has no ribbon (re-cut `special-money-fish-1..4.png` tight; the collect rule takes one fish id, so all six are fish 1); the trail is drawn boxes with a fisherman icon, not the wooden bar with portraits and the "+10 FREE SPINS x2 / x3 / x10" slots.
- **Engine**: in 16:9 the trail has no room above the reels and falls back to a thin upright strip at the right, too small to read (it needs a placement over the frame's top edge, or should hide in wide formats); the fish tiles stay as blank tiles after the collect; the free-spins round itself (counter, retrigger, level multiplier), the dynamite feature, and Big / Mega / Epic escalation (one title per video).
- The western face is thinner and more ornate than the game's heavy slab letters, and the title is not full width; the lower third of a 9:16 frame is open water.

Render times worth looking at: 3.2 (plain spin), 5.2 (fish landed, collect starting), 7.4 (collected total), 9 and 12 (win screen).
