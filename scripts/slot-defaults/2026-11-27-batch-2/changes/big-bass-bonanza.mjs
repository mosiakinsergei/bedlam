// Big Bass Bonanza (Pragmatic Play / Reel Kingdom). The real game: 5x3 of
// near-square cells inside the screen with bubble columns between the reels,
// money fish with cash values that the fisherman wild reels in (he only exists
// in free spins), a wooden trail of 12 slots across the top where every 4th
// fisherman lights "+10 FREE SPINS", and an orange western EPIC WIN! with a
// big white amount and no fisherman on it.
export const why =
	"The reels were wider than the screen, the fisherman trail was a row of tiny boxes that lit without a fisherman, the win amount (1,875.50) was not what the fish added up to (55) and the fisherman covered it; now the reels fit, the trail is wide with three fishermen lit and the fourth lighting when he lands, the EPIC WIN! amount is the sum of the fish he collects, and nothing covers it.";

const BET = 10;
// the collected fish, as multiples of the bet (the game's 2x to 50x fish)
const FISH = [2, 25, 20, 25, 50, 50, 10].map((x) => x * BET);
// what the fisherman reels in with seed 1 (read off the render): four fish of 250 and two of 500,
// 200 x the bet, the size of the recorded EPIC WIN!
const TOTAL = 2000;

export function change(s, hud) {
	// the whole 5x3 inside the picture, lower in the tall formats
	s.look.layout.portrait = { ...s.look.layout.portrait, reels: 0.9, top: 0.3 };
	// the fisherman wild only exists in free spins: he lands where the collect puts him
	// and a money fish always carries a value, so the only fish are the ones the collect lands
	s.symbols.pool = s.symbols.pool.filter((p) => p.id !== "wild.png" && !p.id.startsWith("special-money-fish"));

	const [a, b] = s.spins;
	// a spin of the round without a fisherman: nothing is collected, the trail stays
	a.land = [];
	a.win = "none";
	a.amount = null;
	a.hold = 0.7;
	// the fisherman lands on the last reel and reels in six money fish
	b.land = [
		{ type: "collect", wild: "wild.png", money: "special-money-fish-1.png", count: 6, values: FISH, win: true, reel: null },
	];
	b.hold = 3;
	s.win = { ...s.win, title: "EPIC WIN!", amount: TOTAL };

	// EPIC WIN! in tall pointed western letters, arched and tilted; a big amount
	s.look.title = { ...s.look.title, font: "rye", arc: 0.12, tilt: -5 };
	// white bubbly digits with a thick black outline
	s.look.plaque = { ...s.look.plaque, amount: { ...s.look.plaque.amount, font: "lilita" } };
	s.place = {
		...(s.place ?? {}),
		plaque: { dx: 0, dy: 0.01, scale: 1.2, formats: {} },
	};
	// no fisherman on the win screen; the coins fly under the title and the amount
	s.characters = [];
	s.effects = s.effects.map((e) => (e.type === "toward" ? { ...e, layer: "over", origin: "screen" } : e));

	// the trail across the top: three fishermen already collected, the fourth lights when he lands
	return (hud ?? []).map((e) =>
		e.id === "fisherman-trail" ? { ...e, scale: 2, segments: 12, start: 3, advance: "win" } : e,
	);
}
