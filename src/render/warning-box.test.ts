import { describe, expect, it } from "vitest";
import { layoutFor, zoneBand } from "./layout";
import { panelGeometry, staticLayoutFor } from "./static";
import type { Rect, RenderFormat } from "./types";
import {
	boxedFormat,
	fitWarning,
	warningAt,
	warningTextOf,
	withWarningBox,
} from "./warning-box";

/** The owner's zones (docs/safe-zones.md). */
const FORMATS: Record<string, RenderFormat> = {
	osmmReels: {
		id: "reels",
		width: 1080,
		height: 1920,
		safe: [
			[60, 222, 960, 806],
			[170, 1028, 740, 507],
		],
		disclaimer: [170, 1535, 740, 135],
		offer: null,
	},
	psmmReels: {
		id: "reels",
		width: 1080,
		height: 1920,
		safe: [
			[60, 119, 960, 888],
			[170, 1007, 740, 355],
		],
		disclaimer: [170, 1362, 740, 118],
		offer: null,
	},
	osmmStories: {
		id: "stories",
		width: 1080,
		height: 1920,
		safe: [[65, 145, 950, 1725]],
		disclaimer: null,
		offer: null,
		brandLogo: false,
	},
	psmmStories: {
		id: "stories",
		width: 1080,
		height: 1920,
		safe: [[65, 145, 950, 1432]],
		disclaimer: [65, 1741, 950, 141],
		offer: null,
	},
	square: {
		id: "square",
		width: 1080,
		height: 1080,
		safe: [[33, 33, 1014, 1014]],
		disclaimer: null,
		offer: null,
	},
	portrait: {
		id: "portrait",
		width: 1080,
		height: 1350,
		safe: [[33, 33, 1014, 1284]],
		disclaimer: null,
		offer: null,
	},
	youtube: {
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
	},
};

const bottom = (r: Rect) => r[1] + r[3];

describe("the warning box's place", () => {
	// Rows measured on the owner's examples of 2026-11-16 (outer box).
	it.each([
		["osmmStories", 1582, 1870],
		["psmmStories", 1289, 1577],
		["osmmReels", 1382, 1670],
		["psmmReels", 1192, 1480],
		["square", 918, 1080],
		["portrait", 1147, 1350],
		["youtube", 696, 858],
	])("%s: the full width, rows %d to %d", (name, top, foot) => {
		const format = withWarningBox(FORMATS[name]);
		if (!format.warning) throw new Error("no box");
		const { box, text } = format.warning;
		expect([box[0], box[2]]).toEqual([0, format.width]);
		// The examples are within a pixel or two of 15% of the height.
		expect(Math.abs(box[1] - top)).toBeLessThanOrEqual(3);
		expect(bottom(box)).toBe(foot);
		expect(box[3]).toBe(Math.round(format.height * 0.15));
		// The text stays inside the border and the safe column.
		const column = [...FORMATS[name].safe].sort(
			(a, b) => bottom(b) - bottom(a),
		)[0];
		expect(text[0]).toBeGreaterThanOrEqual(Math.max(column[0], 18));
		expect(text[0] + text[2]).toBeLessThanOrEqual(
			Math.min(column[0] + column[2], format.width - 18),
		);
		expect(text[1]).toBeGreaterThanOrEqual(box[1] + 18);
		expect(bottom(text)).toBeLessThanOrEqual(bottom(box) - 18);
	});

	it("keeps the Reels text in the narrow column and the Stories text in the wide one", () => {
		expect(withWarningBox(FORMATS.osmmReels).warning?.text.slice(0, 3)).toEqual(
			[170, 1410, 740],
		);
		const stories = withWarningBox(FORMATS.osmmStories).warning?.text;
		expect([stories?.[0], stories?.[2]]).toEqual([65, 950]);
	});

	it("moves the disclaimer line to just above the box, and is applied once", () => {
		for (const base of Object.values(FORMATS)) {
			const format = withWarningBox(base);
			const box = format.warning?.box as Rect;
			const line = format.disclaimer as Rect;
			expect(bottom(line)).toBeLessThan(box[1]);
			expect(box[1] - bottom(line)).toBeLessThanOrEqual(12);
			expect(line[3]).toBeGreaterThanOrEqual(64);
			expect(withWarningBox(format)).toBe(format);
			// What the platform covers is unchanged.
			expect(format.safe).toEqual(base.safe);
		}
	});

	it("leaves other markets' formats alone", () => {
		const plain = boxedFormat(FORMATS.square, []);
		expect(plain.format).toBe(FORMATS.square);
		expect(plain.disclaimer).toEqual({});
		const boxed = boxedFormat(
			FORMATS.square,
			[
				{ message: "a", footer: "" },
				{ message: "b", footer: "" },
			],
			3,
		);
		expect(boxed.format.warning).toBeDefined();
		expect(boxed.disclaimer.warningIndex).toBe(1);
	});
});

describe("layouts above the warning box", () => {
	it.each(Object.keys(FORMATS))(
		"%s: logos, copy and the slot keep clear of the disclaimer line and the box",
		(name) => {
			const format = withWarningBox(FORMATS[name]);
			const line = format.disclaimer as Rect;
			const [top, foot] = zoneBand(format);
			expect(foot).toBe(line[1]);
			const video = layoutFor(format);
			for (const r of [
				video.logo,
				video.headline,
				video.packLogo,
				video.packHeadline,
			]) {
				expect(r[1]).toBeGreaterThanOrEqual(top - 0.5);
				expect(bottom(r)).toBeLessThanOrEqual(line[1] + 0.5);
			}
			for (const offer of [false, true]) {
				const still = staticLayoutFor(format, offer);
				for (const r of [still.logo, still.gameLogo, still.copy])
					expect(bottom(r)).toBeLessThanOrEqual(line[1] + 0.5);
				// The game logo still sits above the copy.
				expect(bottom(still.gameLogo)).toBeLessThanOrEqual(still.copy[1] + 0.5);
			}
			// The portrait formats' slot ends above the copy, as before.
			if (format.height > format.width)
				expect(bottom(video.slot)).toBeLessThanOrEqual(video.headline[1] + 0.5);
		},
	);

	it("keeps a format without a box exactly as it was", () => {
		const base = FORMATS.osmmReels;
		expect(layoutFor(base).headline).toEqual([170, 1025, 740, 385]);
		expect(layoutFor(base).slot).toEqual([20, 300, 1040, 715]);
		expect(staticLayoutFor(base).copy).toEqual([170, 1025, 740, 300]);
	});

	it("ends the Resizer's YouTube panel column above the box", () => {
		const format = withWarningBox(FORMATS.youtube);
		const { column } = panelGeometry(format, { side: "left", width: 0.4 });
		expect(bottom(column)).toBeLessThanOrEqual(696);
	});
});

describe("the warning's text", () => {
	it("reads the message from the first line and the small line from the rest", () => {
		expect(
			warningTextOf(
				"La ludopatía es un riesgo del juego\nSolo para mayores de 18 años · www.juegoseguro.es",
			),
		).toEqual({
			message: "La ludopatía es un riesgo del juego",
			footer: "Solo para mayores de 18 años · www.juegoseguro.es",
		});
		expect(warningTextOf("One\r\n two \n three")).toEqual({
			message: "One",
			footer: "two · three",
		});
		expect(warningTextOf("Only the message")).toEqual({
			message: "Only the message",
			footer: "",
		});
	});

	// Arimo Bold averages about half its size per character.
	const measure = (t: string, size: number) => t.length * size * 0.5;
	const text = {
		message:
			"Las pérdidas del total de jugadores superan en 4 veces sus ganancias",
		footer: "Solo para mayores de 18 años · www.juegoseguro.es",
	};

	it("fits the longest warning inside every format's text area", () => {
		for (const base of Object.values(FORMATS)) {
			const format = withWarningBox(base);
			const area = format.warning?.text as Rect;
			const fit = fitWarning(text, area, format.width, measure);
			const height =
				fit.lines * fit.size * 1.1 + fit.footer.length * fit.size * 0.6 * 1.2;
			expect(height).toBeLessThanOrEqual(area[3]);
			expect(fit.size).toBeGreaterThanOrEqual(24);
			for (const part of fit.footer)
				expect(measure(part, fit.size * 0.6)).toBeLessThanOrEqual(area[2]);
		}
	});

	it("sizes the short warning as the examples do: two lines in Stories, one in the posts", () => {
		const short = { ...text, message: "La ludopatía es un riesgo del juego" };
		const stories = withWarningBox(FORMATS.osmmStories);
		const fit = fitWarning(short, stories.warning?.text as Rect, 1080, measure);
		expect(fit.lines).toBe(2);
		expect(fit.size).toBe(58);
		expect(fit.footer).toHaveLength(1);
		const square = withWarningBox(FORMATS.square);
		expect(
			fitWarning(short, square.warning?.text as Rect, 1080, measure).lines,
		).toBe(1);
	});

	it("splits the small line at its dot where the column is too narrow", () => {
		const fit = fitWarning(
			text,
			[170, 1410, 740, 232],
			1080,
			(t, size) => t.length * size * 0.7,
		);
		expect(fit.footer).toEqual([
			"Solo para mayores de 18 años",
			"www.juegoseguro.es",
		]);
	});
});

describe("rotation in a video", () => {
	it("changes the warning every three seconds and comes round again", () => {
		expect(
			[0, 2.9, 3, 5.99, 6, 8.9, 9, 12].map((s) => warningAt(3, s)),
		).toEqual([0, 0, 1, 1, 2, 2, 0, 1]);
		expect(warningAt(3, 0, 2)).toBe(2);
		expect(warningAt(3, 3, 2)).toBe(0);
		expect(warningAt(0, 10)).toBe(0);
	});
});
