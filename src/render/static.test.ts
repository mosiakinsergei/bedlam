import { describe, expect, it } from "vitest";
import { spinsWords, splitTwo } from "./offer";
import { artFeather, blobGradient } from "./StaticAd";
import {
	artPlacement,
	artWindow,
	expansionFor,
	leavesGaps,
	PANEL,
	panelGeometry,
	panelWidthOf,
	staticLayoutFor,
	staticLayoutOf,
	staticTweaksOf,
} from "./static";
import type { RenderFormat } from "./types";

const reels: RenderFormat = {
	id: "reels",
	width: 1080,
	height: 1920,
	safe: [
		[60, 150, 960, 869],
		[170, 1019, 740, 398],
	],
	disclaimer: [170, 1417, 740, 135],
	offer: null,
};
const stories: RenderFormat = {
	id: "stories",
	width: 1080,
	height: 1920,
	safe: [[65, 145, 951, 1725]],
	disclaimer: null,
	offer: null,
};

const inside = ([x, y, w, h]: number[], [sx, sy, sw, sh]: number[]) =>
	x >= sx && y >= sy && x + w <= sx + sw && y + h <= sy + sh;

describe("static layout", () => {
	it("keeps the logo and copy inside the safe zones by default", () => {
		const layout = staticLayoutFor(reels);
		expect(inside(layout.logo, reels.safe[0])).toBe(true);
		expect(inside(layout.copy, reels.safe[1])).toBe(true);
		expect(layout.disclaimer).toEqual(reels.disclaimer);
	});

	it("puts the Stories disclaimer at the bottom of the safe area", () => {
		const box = staticLayoutFor(stories).disclaimer;
		expect(box[1] + box[3]).toBe(145 + 1725);
		expect(
			staticLayoutFor(stories).copy[1] + staticLayoutFor(stories).copy[3],
		).toBeLessThanOrEqual(box[1]);
	});

	it("moves and scales blocks by the tweaks", () => {
		const base = staticLayoutFor(reels);
		const moved = staticLayoutOf({
			format: reels,
			tweaks: { logoX: 0.1, logoY: -0.05, textSize: 1.2 },
		});
		expect(moved.logo[0]).toBeCloseTo(base.logo[0] + 108);
		expect(moved.logo[1]).toBeCloseTo(base.logo[1] - 96);
		expect(moved.copy[2]).toBeCloseTo(base.copy[2] * 1.2);
		// Scaling keeps the centre.
		expect(moved.copy[0] + moved.copy[2] / 2).toBeCloseTo(
			base.copy[0] + base.copy[2] / 2,
		);
	});

	it("keeps the game logo just above the copy as both move and resize", () => {
		const base = staticLayoutFor(reels);
		expect(base.gameLogo[1] + base.gameLogo[3]).toBeLessThanOrEqual(
			base.copy[1],
		);
		const moved = staticLayoutOf({
			format: reels,
			tweaks: { textY: 0.05, textSize: 0.8, gameLogoSize: 1.5 },
		});
		const gap = base.copy[1] - (base.gameLogo[1] + base.gameLogo[3]);
		expect(moved.copy[1] - (moved.gameLogo[1] + moved.gameLogo[3])).toBeCloseTo(
			gap,
		);
		expect(moved.gameLogo[2]).toBeCloseTo(base.gameLogo[2] * 1.5);
	});

	it("moves the game logo on its own, and with the copy", () => {
		const base = staticLayoutFor(reels);
		const own = staticLayoutOf({
			format: reels,
			tweaks: { gameLogoX: 0.2, gameLogoY: -0.3 },
		});
		expect(own.gameLogo[0]).toBeCloseTo(base.gameLogo[0] + 0.2 * 1080);
		expect(own.gameLogo[1]).toBeCloseTo(base.gameLogo[1] - 0.3 * 1920);
		expect(own.copy).toEqual(base.copy);
		const both = staticLayoutOf({
			format: reels,
			tweaks: { gameLogoX: 0.2, gameLogoY: -0.3, textX: 0.1, textY: 0.05 },
		});
		expect(both.gameLogo[0]).toBeCloseTo(own.gameLogo[0] + 0.1 * 1080);
		expect(both.gameLogo[1]).toBeCloseTo(own.gameLogo[1] + 0.05 * 1920);
	});

	it("clamps tweaks to their ranges", () => {
		const t = staticTweaksOf({ logoSize: 9, artScale: 0.1, textX: Number.NaN });
		expect(t.logoSize).toBe(1.8);
		expect(t.artScale).toBe(0.3);
		expect(t.textX).toBe(0);
	});
});

describe("art placement", () => {
	const art = { width: 1024, height: 1536 };
	const covers = (r: number[], W: number, H: number) =>
		r[0] <= 0 &&
		r[1] <= 0 &&
		r[0] + r[2] >= W - 0.01 &&
		r[1] + r[3] >= H - 0.01;

	it("covers the canvas, centred", () => {
		const r = artPlacement(art, reels, undefined);
		expect(covers(r, 1080, 1920)).toBe(true);
		// 2:3 art on 9:16 fills the height and overflows the width evenly.
		expect(r[3]).toBeCloseTo(1920);
		expect(r[0]).toBeCloseTo(-(r[2] - 1080) / 2);
	});

	it("moves within its slack and never uncovers an edge", () => {
		const right = artPlacement(art, reels, { artX: 0.5 });
		expect(right[0]).toBeCloseTo(0);
		const far = artPlacement(art, reels, { artX: -0.5, artScale: 2 });
		expect(covers(far, 1080, 1920)).toBe(true);
		expect(far[0] + far[2]).toBeCloseTo(1080);
	});

	it("zooms past cover", () => {
		const r = artPlacement(art, reels, { artScale: 1.5 });
		expect(r[3]).toBeCloseTo(1920 * 1.5);
		expect(covers(r, 1080, 1920)).toBe(true);
	});

	it("shrinks below cover to show the whole picture, kept inside", () => {
		const landscape = { width: 1200, height: 628 };
		const whole = artPlacement(art, landscape, { artScale: 0.3 });
		expect(whole[3]).toBeLessThanOrEqual(628);
		expect(whole[0]).toBeGreaterThanOrEqual(0);
		expect(whole[0] + whole[2]).toBeLessThanOrEqual(1200);
		expect(leavesGaps(whole, landscape)).toBe(true);
		// Moving uses the free space: all the way left or right.
		expect(
			artPlacement(art, landscape, { artScale: 0.3, artX: -0.5 })[0],
		).toBeCloseTo(0);
		const right = artPlacement(art, landscape, { artScale: 0.3, artX: 0.5 });
		expect(right[0] + right[2]).toBeCloseTo(1200);
		expect(leavesGaps(artPlacement(art, landscape, undefined), landscape)).toBe(
			false,
		);
	});
});

describe("offer", () => {
	it("splits the connector into two balanced lines", () => {
		expect(splitTwo("upp till")).toEqual(["upp", "till"]);
		expect(splitTwo("Välkomstbonus upp till")).toEqual([
			"Välkomstbonus",
			"upp till",
		]);
		expect(splitTwo("op")).toEqual(["op", ""]);
	});

	it("sets the free spins line's numbers in gold", () => {
		expect(spinsWords(" Hasta 50  tiradas gratis ")).toEqual([
			{ word: "Hasta", number: false },
			{ word: "50", number: true },
			{ word: "tiradas", number: false },
			{ word: "gratis", number: false },
		]);
		expect(spinsWords("")).toEqual([]);
	});

	it("gets a taller block with the game logo above it", () => {
		const plain = staticLayoutFor(reels);
		const offer = staticLayoutFor(reels, true);
		expect(offer.copy[3]).toBeGreaterThan(plain.copy[3]);
		expect(offer.gameLogo[1] + offer.gameLogo[3]).toBeLessThanOrEqual(
			offer.copy[1],
		);
		// Reels: the copy and offer zones together, ending at the disclaimer.
		expect(offer.copy[1] + offer.copy[3]).toBe(1417);
	});
});

describe("expansionFor", () => {
	const square = { width: 1080, height: 1080 };
	it("puts the painted-out picture back exactly over the canvas", () => {
		// Tall art shrunk in Square: gaps at the sides, overhanging top and bottom.
		const art = artPlacement({ width: 1024, height: 1536 }, square, {
			artScale: 0.7,
			artY: 0.2,
		});
		const e = expansionFor(art, square);
		expect(e.canvas[0]).toBe(1080);
		expect(e.canvas[1]).toBeCloseTo(art[3]);
		expect(e.art[0]).toBeCloseTo(art[0]);
		expect(e.art[1]).toBe(0);
		// The new picture, placed with the tweaks, covers what the canvas showed.
		const placed = artPlacement(
			{ width: e.canvas[0] * 2, height: e.canvas[1] * 2 },
			square,
			e.tweaks,
		);
		expect(placed[0]).toBeCloseTo(0);
		expect(placed[1]).toBeCloseTo(art[1]);
		expect(placed[2]).toBeCloseTo(e.canvas[0]);
		expect(placed[3]).toBeCloseTo(e.canvas[1]);
	});
	it("fills the canvas exactly when the art sits inside it", () => {
		const e = expansionFor([200, 300, 400, 500], square);
		expect(e.canvas).toEqual([1080, 1080]);
		expect(e.tweaks).toEqual({ artScale: 1, artX: 0, artY: 0 });
	});
});

// YouTube in-stream (PGM), as measured in docs/safe-zones.md.
const youtube: RenderFormat = {
	id: "youtube",
	width: 1920,
	height: 1080,
	safe: [
		[644, 0, 1073, 133],
		[644, 133, 1276, 50],
		[0, 183, 1920, 675],
	],
	disclaimer: [705, 858, 871, 222],
	offer: null,
};

describe("the side panel (Resizer YouTube)", () => {
	const upload = { width: 1080, height: 1920 };

	it("keeps its width between a third and a half", () => {
		expect(panelWidthOf(undefined)).toBe(PANEL.value);
		expect(panelWidthOf(0.1)).toBe(PANEL.min);
		expect(panelWidthOf(0.9)).toBe(PANEL.max);
		expect(panelWidthOf(0.45)).toBe(0.45);
	});

	it("leaves the art a window of about 1:1 to 5:4, never 16:9", () => {
		for (const width of [PANEL.min, PANEL.value, PANEL.max]) {
			const [, , w, h] = artWindow(youtube, { side: "left", width });
			expect(h).toBe(1080);
			expect(w / h).toBeGreaterThanOrEqual(1);
			expect(w / h).toBeLessThanOrEqual(4 / 3 + 0.01);
		}
		const usual = artWindow(youtube, { side: "left", width: PANEL.value });
		expect(usual[2] / usual[3]).toBeCloseTo(1.2, 1);
		// No panel: the whole canvas.
		expect(artWindow(youtube, null)).toEqual([0, 0, 1920, 1080]);
	});

	it("starts the art's window half a fade before the panel's edge, mirrored on the right", () => {
		const left = panelGeometry(youtube, { side: "left", width: 0.4 });
		const edge = 0.4 * 1920;
		const fade = PANEL.fade * 1920;
		expect(left.window[0]).toBeCloseTo(edge - fade / 2);
		expect(left.window[0] + left.window[2]).toBe(1920);
		expect(left.picture[0]).toBeCloseTo(edge + fade / 2);
		const right = panelGeometry(youtube, { side: "right", width: 0.4 });
		expect(right.window[0]).toBe(0);
		expect(right.window[2]).toBeCloseTo(left.window[2]);
		expect(right.column[0] + right.column[2]).toBeCloseTo(
			1920 - left.column[0],
		);
	});

	it("shades the panel with soft blobs, not a rectangle", () => {
		for (const width of [PANEL.min, PANEL.value, PANEL.max]) {
			const left = panelGeometry(youtube, { side: "left", width });
			const [main, ...rest] = left.blobs;
			const g = left.column;
			// The main blob is at full strength (its inner 35%) across most of
			// the text column, and never opaque.
			expect(main.alpha).toBeLessThan(0.85);
			expect(main.cx + main.rx * 0.35).toBeGreaterThan(g[0] + g[2] * 0.7);
			// It thins out past the panel's edge but leaves the far side clear.
			expect(main.cx + main.rx).toBeGreaterThan(width * 1920);
			expect(main.cx + main.rx).toBeLessThan(1920 * 0.85);
			// It doesn't reach the canvas's top and bottom: no straight edge.
			expect(main.ry).toBeLessThan(1080);
			expect(rest.length).toBeGreaterThan(0);
			for (const b of rest) expect(b.alpha).toBeLessThan(main.alpha);
			const right = panelGeometry(youtube, { side: "right", width });
			expect(right.blobs.map((b) => b.cx)).toEqual(
				left.blobs.map((b) => 1920 - b.cx),
			);
		}
	});

	it("puts the logo, copy and disclaimer on the panel, between the player's chips", () => {
		for (const side of ["left", "right"] as const)
			for (const width of [PANEL.min, PANEL.value, PANEL.max]) {
				const panel = { side, width };
				const g = panelGeometry(youtube, panel);
				const layout = staticLayoutFor(youtube, false, panel);
				for (const rect of [layout.logo, layout.copy, layout.disclaimer]) {
					// Inside the full-width safe box, and on the panel's column.
					expect(inside(rect, youtube.safe[2])).toBe(true);
					expect(inside(rect, g.column)).toBe(true);
				}
				// Stacked without overlap: logo, copy, disclaimer.
				expect(layout.logo[1] + layout.logo[3]).toBeLessThan(layout.copy[1]);
				expect(layout.copy[1] + layout.copy[3]).toBeLessThan(
					layout.disclaimer[1],
				);
				expect(layout.copy[3]).toBeGreaterThan(250);
				// The column stays on the panel's solid part or the fade's start.
				const columnEdge =
					side === "left" ? g.column[0] + g.column[2] : 1920 - g.column[0];
				expect(columnEdge).toBeLessThan(width * 1920);
				// The game logo is over the picture, clear of the panel.
				expect(inside(layout.gameLogo, g.picture)).toBe(true);
				expect(inside(layout.gameLogo, youtube.safe[2])).toBe(true);
			}
	});

	it("moves the game logo on its own beside a panel", () => {
		const panel = { side: "left" as const, width: 0.4 };
		const base = staticLayoutOf({ format: youtube, panel });
		const moved = staticLayoutOf({
			format: youtube,
			panel,
			tweaks: { textX: 0.1, textY: 0.1, gameLogoX: 0.05 },
		});
		expect(moved.copy[0]).toBeCloseTo(base.copy[0] + 192);
		expect(moved.gameLogo[0]).toBeCloseTo(base.gameLogo[0] + 96);
		expect(moved.gameLogo[1]).toBeCloseTo(base.gameLogo[1]);
	});

	it("covers the window with a 9:16 upload, cropped, and moves it inside", () => {
		const window = artWindow(youtube, { side: "left", width: 0.4 });
		const placed = artPlacement(upload, youtube, {}, window);
		expect(placed[0]).toBeCloseTo(window[0]);
		expect(placed[2]).toBeCloseTo(window[2]);
		expect(placed[3]).toBeCloseTo((window[2] * 1920) / 1080);
		expect(leavesGaps(placed, youtube, window)).toBe(false);
		// The same art leaves most of the 16:9 canvas empty.
		expect(leavesGaps(placed, youtube)).toBe(true);
		// Dragged down as far as it goes: its top edge on the window's.
		const top = artPlacement(upload, youtube, { artY: 0.5 }, window);
		expect(top[1]).toBeCloseTo(0);
		// Fitted whole: inside the window, with gaps at its sides only.
		const k = Math.min(window[2] / 1080, 1080 / 1920) / (window[2] / 1080);
		const whole = artPlacement(upload, youtube, { artScale: k }, window);
		expect(whole[3]).toBeCloseTo(1080);
		expect(whole[0]).toBeGreaterThan(window[0]);
		expect(whole[0] + whole[2]).toBeLessThan(1920);
		expect(leavesGaps(whole, youtube, window)).toBe(true);
	});

	it("paints out only the window, and puts the new picture back over it", () => {
		const window = artWindow(youtube, { side: "right", width: 0.5 });
		const k = Math.min(window[2] / 1080, 1080 / 1920) / (window[2] / 1080);
		const whole = artPlacement(upload, youtube, { artScale: k }, window);
		const plan = expansionFor(whole, youtube, window);
		expect(plan.canvas[0]).toBeCloseTo(window[2]);
		expect(plan.canvas[1]).toBeCloseTo(1080);
		// About 1:1 at the widest panel, not 16:9.
		expect(plan.canvas[0] / plan.canvas[1]).toBeLessThan(1.1);
		expect(plan.art[0]).toBeCloseTo(whole[0] - window[0]);
		const back = artPlacement(
			{ width: plan.canvas[0], height: plan.canvas[1] },
			youtube,
			plan.tweaks,
			window,
		);
		expect(back[0]).toBeCloseTo(window[0]);
		expect(back[1]).toBeCloseTo(0);
		expect(back[2]).toBeCloseTo(window[2]);
		expect(back[3]).toBeCloseTo(1080);
	});

	it("draws a blob in the brand's colour, easing out to nothing at its rim", () => {
		const css = blobGradient(
			{ cx: 300, cy: 540, rx: 900, ry: 800, alpha: 0.8 },
			"#06102B",
		);
		expect(
			css.startsWith("radial-gradient(ellipse 900px 800px at 300px 540px"),
		).toBe(true);
		expect(css).toContain("rgba(6,16,43,0.800) 35.0%");
		expect(css).toContain("rgba(6,16,43,0.000) 100.0%");
		// Not a colour: the neutral near-black.
		expect(
			blobGradient({ cx: 0, cy: 0, rx: 1, ry: 1, alpha: 1 }, "x"),
		).toContain("rgba(11,12,16,");
	});

	it("fades the art's edge on the panel's side", () => {
		expect(artFeather("left")).toBe(
			"linear-gradient(to left, black 0%, black 78%, transparent 100%)",
		);
		expect(artFeather("right")).toContain("to right");
	});
});
