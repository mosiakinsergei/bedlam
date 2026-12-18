// 40 Burning Hot Bell Link (EGT Digital). The package's stills and clips are
// plain Burning Hot's; from them and the facts: 5x4, 40 lines, clover wild
// that expands, Dollar and Star scatters, four Jackpot Cards plates (spade,
// heart, diamond, club) along the top, no title screens.
export const why =
	"The four jackpot plates were black pills with a small suit and no amounts, the star scatter was missing from the reels and nothing said Bell Link. Now the Jackpot Cards plates read spade, heart, diamond, club with amounts and red suits, the star is on the reels, the reels sit in a plain dark window instead of a riveted gold cabinet, and the Bell Link badge sits over the logo.";

const BADGE = "slot/effects/bell-link-badge.png";

export function change(spec, hud, { catalog }) {
	const has = (id) => (catalog.symbols ?? []).some((s) => s.id === id);
	if (has("special-star.png") && !spec.symbols.pool.some((p) => p.id === "special-star.png"))
		spec.symbols.pool.push({ id: "special-star.png", weight: 0.4 });

	// a plain dark-green window with a thin gold line, not a riveted gold cabinet
	spec.frame.panel = { ...spec.frame.panel, style: "glass", edge: "#0c2a14", edge2: "#d9be55", radius: 0.01 };

	// Jackpot Cards, biggest first as on the game's top bar; red hearts and diamonds
	const list = (hud ?? []).filter((e) => e.kind !== "jackpots");
	list.push({
		kind: "jackpots",
		id: "jackpots",
		on: true,
		at: "above",
		dx: 0,
		dy: 0,
		scale: 1.15,
		formats: {},
		items: [
			{ label: "♠", value: 25000, color: "#14181c" },
			{ label: "♥", value: 5000, color: "#c8102e" },
			{ label: "♦", value: 500, color: "#c8102e" },
			{ label: "♣", value: 100, color: "#14181c" },
		],
		layout: "row",
		art: null,
	});
	// the Bell Link badge of the key art, beside the logo. The hud has no plain image
	// element, so it is a one-plate jackpots element drawn with the badge art and a blank label
	if ((catalog.effects ?? []).some((e) => (e.id ?? e) === BADGE))
		list.push({
			kind: "jackpots",
			id: "bell-link",
			on: true,
			at: "top-right",
			dx: 0,
			dy: 0,
			scale: 1.5,
			formats: {},
			items: [{ label: " ", value: null, color: "#7a2bd6" }],
			layout: "row",
			art: BADGE,
		});
	return list;
}
