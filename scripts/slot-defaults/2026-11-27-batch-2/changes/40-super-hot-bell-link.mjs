// 40 Super Hot Bell Link (EGT Digital). No stills, clips or game document
// exist, so this follows the facts only: a classic 5x4, 40-line EGT fruit slot
// (red 7 on top, star scatter, stacked fruit) that counts its win up without a
// title screen, with the Bell Link badge from the pack's key art.
export const why =
	"The logo was tiny, the win ribbon was cut by both edges, an invented BIG WIN title covered the reels and nothing said Bell Link. Now the logo is readable with the Bell Link badge beside it, the 7 is stacked like the fruit, and the win counts up as a plain gold amount, as EGT fruit slots do.";

const BADGE = "slot/effects/bell-link-badge.png";

export function change(spec, hud, { catalog }) {
	// the 7 (stored as wild.png) is the game's top symbol, stacked like the fruit, not a rare wild
	for (const p of spec.symbols.pool) if (p.id === "wild.png") p.weight = 2;

	// a readable logo, and the slot lower so the frame is not empty under it
	spec.look.layout.portrait = { ...spec.look.layout.portrait, top: 0.27, title: 0.5, amount: 0.52 };
	spec.place = {
		...(spec.place ?? {}),
		logo: {
			dx: 0,
			dy: 0,
			scale: 1.9,
			formats: { "9:16": { dx: -0.16, dy: -0.03 }, "4:5": { dx: -0.16 }, "16:9": { scale: 1 } },
		},
	};

	// no title screen: the amount alone, counted up over the reels
	spec.win = { ...spec.win, title: null, amount: 1250, duration: 3.6 };
	spec.look.plaque = { ...spec.look.plaque, shape: "none", size: 0.55 };
	spec.look.backdrop = { ...spec.look.backdrop, style: "dim", rays: 0, dim: 0.55 };

	// the Bell Link badge of the key art, beside the logo. The hud has no plain image
	// element, so it is a one-plate jackpots element drawn with the badge art and a blank label
	const list = (hud ?? []).filter((e) => e.id !== "bell-link");
	if ((catalog.effects ?? []).some((e) => (e.id ?? e) === BADGE))
		list.push({
			kind: "jackpots",
			id: "bell-link",
			on: true,
			at: "top-right",
			dx: 0,
			dy: 0,
			scale: 1.2,
			formats: {},
			items: [{ label: " ", value: null, color: "#7a2bd6" }],
			layout: "row",
			art: BADGE,
		});
	return list;
}
