# Le Viking

## What changed and why

- **Lettering.** The win title, the coin values, the LIVES counter and TOTAL WIN were all `#321714` on a dark board and could not be read. The title is now the game's cream with a dark green edge (Cinzel kept); the amounts (coin values, counters, the big-win counter) are cream with the same green edge in a bold round font (`lilita`), because Cinzel's thin numerals were still hard to read on a coin.
- **Smokey.** He stands under the reels at the right from the first frame (`smokey.png`), and the berserk, red-eyed one takes his place when Raid Spins start, as in the reference stills. Before, he only slid in on the win.
- **Raid Spins.** Empty cells show the dead skull (`special-dead-1.png`) on the reel's own dark brown instead of blue-black boxes. Coins now pay inside their own range at a 5.00 stake (bronze 0.2x to 4x, silver 5x to 20x, gold 25x to 100x): the old spec had a bronze at 50 and a gold at 2. Six coins start the round, four more land, then three dead spins in a row take the three lives, so the counter reads 0 before the total. The values add up to the BIG WIN of 265 (53x).
- **Base spin.** Helmets on the first four reels (a ways win from the leftmost reel) in the game's mint-green highlight, instead of three reels of aces in yellow.
- **Prize board.** A row of four plates above the reels (BRONZE, SILVER, GOLD, DIAMOND with each coin's top prize) stands in for the wooden prize board.
- **Placement.** The LIVES counter and the total sit at the lower left, clear of Smokey (9:16); in 16:9 they are lifted above him. Symbols fill 1.05 (they overlap their cells in the game). The frame's edge is the planks' red-brown.

## The final sheet

9:16 at 3, 8, 12.5, 14, 19 s and 16:9 at 9, 17 s. Readable everywhere the old row was not; skulls and coins read as the Raid Spins still; Smokey is where the game has him. No overlaps or cut texts.

## Still different

- The prize board shows one amount per coin (its top prize), not a range with the coin's icon: needs an engine hud kind (icon + range rows). If the owner would rather have nothing than this stand-in, drop the `prizes` hud element.
- One skull variant in every empty cell (the game has three): `respin.blank` takes one id. Engine.
- Empty cells keep a faint outline in the highlight colour and the counter and total are dark pills, not the wooden LIV sign: engine (counter styling).
- Coin values are small on the coin (the engine caps them at a third of the cell); the game's are about half the coin. Engine.
- The plank frame with rope and posts: the package has no `frame.png`. Art.
- Clovers, diamonds, the Magic Cauldron and free spins are not played (no engine feature); nothing fakes them.
- The big-win counter is now in the round font while the title stays Cinzel; in the game both are the same serif. A separate font for coin values would fix it (engine).

## Times worth looking at

9:16: 3 (ways win), 8 (round under way), 13 to 15.5 (collect), 19 (BIG WIN). 16:9: 9, 17.
