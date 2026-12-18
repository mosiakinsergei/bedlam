// Legacy of Dead (Play'n GO). The real game: 5x3 on dark red-brown wooden reel
// strips edged in gold and lapis, symbols that nearly fill their cells, no
// Big Win card, wins counted in COINS. Its signature spin is the one in the
// recordings: two golden altars stop on reels 1 and 2, the rest spin on, and
// five altars fill the top row (line 25,000 + scatter pay, 35,200 coins at a
// 50-coin bet).
export const why =
	"The pay line ran through two Anubis and three expanded Tutankhamun reels (not a win of this game) on a flat tan panel with small symbols; now the recorded signature spin plays: five golden altars on the top row for 35,200 coins, on dark wooden reels with symbols that fill their cells.";

const spin = (over) => ({
	grid: null,
	land: [],
	win: "auto",
	amount: null,
	hold: null,
	spinTime: null,
	burst: null,
	reelRows: null,
	activeRows: null,
	respin: false,
	cascade: false,
	multiply: false,
	top: null,
	...over,
});

export function change(s, hud) {
	// dark wooden strips, gold edge with the lapis of the striped columns
	s.frame.panel = {
		...s.frame.panel,
		style: "gold",
		fill: "#3a1c14",
		fillAlpha: 1,
		edge: "#d9a93a",
		edge2: "#2f4fb0",
		radius: 0.012,
		dividers: true,
	};
	s.symbols.fill = 1;
	// the temple walls and torches show either side; the slot sits lower
	s.look.layout.portrait = { ...s.look.layout.portrait, reels: 0.84, top: 0.34 };

	s.money = { ...s.money, text: "COINS", position: "after", space: true, decimals: 0 };
	s.reels.stagger = 0.3;
	s.spins = [
		// three aces on the top line: 5 x 5 coins a line
		spin({
			land: [{ type: "row", row: 0, symbol: "low-a.png", from: 0, count: 3, win: true }],
			amount: 25,
		}),
		// five altars on the top line: 5000 x 5 coins on the line, 200 x bet as scatters
		spin({
			grid: [
				["scatter.png", "low-k.png", "low-q.png"],
				["scatter.png", "low-a.png", "high-horus.png"],
				["scatter.png", "low-j.png", "high-tutankhamun.png"],
				["scatter.png", "low-j.png", "low-k.png"],
				["scatter.png", "high-horus.png", "low-a.png"],
			],
			land: [{ type: "row", row: 0, symbol: "scatter.png", from: 0, count: 5, win: true }],
			amount: 35200,
			hold: 3.6,
			spinTime: 2.4,
		}),
	];
	s.highlight = {
		...s.highlight,
		style: "glow",
		color: "#ffd95b",
		color2: "#fff3c0",
		dimOthers: 0.25,
		payline: true,
		lineColor: "#3976d8",
	};
	// the gold counter is large and sits on the bottom edge of the reels
	s.place = {
		...(s.place ?? {}),
		counter: { dx: 0, dy: -0.02, scale: 1.7, formats: {} },
	};
	// coins burst from the winning altars, as in the recording
	s.effects = [
		{
			...s.effects[0],
			type: "fountain",
			count: 70,
			size: [30, 62],
			start: "land:1+0.3",
			end: "land:1+3.2",
			origin: "winCells",
		},
	];
	return hud;
}
