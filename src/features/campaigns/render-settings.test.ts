import { describe, expect, it } from "vitest";
import {
	DEFAULT_TEXT_PLACE,
	parseRenderSettings,
	renderSettings,
	textsFor,
	textWords,
} from "./render-settings";
import { createHistory } from "./use-undo";

const text = {
	id: "abcd1234",
	text: "PLAY NOW\n18+",
	role: "cta" as const,
	show: { hook: false, slot: true, closing: true },
	place: { reels: { x: 0.5, y: 0.8, size: 1.4, rotate: -6 } },
};

describe("render settings: typography and added texts", () => {
	it("still reads settings saved before them", () => {
		const old = {
			copy: { headline: ["A", "B"] },
			all: { textSize: 1.2, logoX: 0.3 },
			reels: { slotY: -0.4 },
			showGameLogo: false,
		};
		expect(parseRenderSettings(JSON.stringify(old))).toEqual(old);
	});

	it("takes places and sizes past the old limits", () => {
		const s = parseRenderSettings(
			JSON.stringify({ reels: { textX: -0.8, textSize: 3, logoSize: 0.3 } }),
		);
		expect(s.reels).toEqual({ textX: -0.8, textSize: 3, logoSize: 0.3 });
	});

	it("keeps each copy line's style, size and spacing", () => {
		const copyLook = {
			headline: {
				lines: [{ role: "cta", size: 0.6 }, { tracking: 0.05 }],
				align: "left",
				lineGap: 1.2,
			},
		};
		expect(parseRenderSettings(JSON.stringify({ copyLook })).copyLook).toEqual(
			copyLook,
		);
		// Never the disclaimer's style, and nothing out of range.
		expect(
			renderSettings.safeParse({
				copyLook: { headline: { lines: [{ role: "disclaimer" }, {}] } },
			}).success,
		).toBe(false);
		expect(
			renderSettings.safeParse({
				copyLook: { headline: { lines: [{ size: 9 }, {}] } },
			}).success,
		).toBe(false);
	});

	it("places an added text per format, falling back to where it was set", () => {
		const s = parseRenderSettings(JSON.stringify({ texts: [text] }));
		expect(s.texts).toHaveLength(1);
		expect(textsFor(s, "reels")[0]).toMatchObject({
			id: "abcd1234",
			x: 0.5,
			y: 0.8,
			size: 1.4,
			rotate: -6,
			role: "cta",
		});
		// Stories was never placed: the same shares of the frame.
		expect(textsFor(s, "stories")[0]).toMatchObject({ y: 0.8, size: 1.4 });
		expect(
			textsFor({ texts: [{ ...text, place: {} }] }, "square")[0],
		).toMatchObject(DEFAULT_TEXT_PLACE);
		expect(textsFor(s, "reels")[0]).not.toHaveProperty("place");
	});

	it("gives the added texts' lines to the copy checks", () => {
		expect(textWords({ texts: [text] })).toEqual(["PLAY NOW", "18+"]);
		expect(textWords({})).toEqual([]);
	});

	it("refuses more lines or texts than the editor offers", () => {
		expect(
			renderSettings.safeParse({
				texts: [{ ...text, text: "a\nb\nc\nd\ne" }],
			}).success,
		).toBe(false);
		expect(
			renderSettings.safeParse({
				texts: Array.from({ length: 9 }, (_, i) => ({
					...text,
					id: `text${i}`,
				})),
			}).success,
		).toBe(false);
	});
});

describe("undo history", () => {
	it("goes back a step and forward again", () => {
		let now = 0;
		const h = createHistory<number>(() => now);
		h.record(1);
		now += 1000;
		h.record(2);
		expect(h.canUndo).toBe(true);
		expect(h.undo(3)).toBe(2);
		expect(h.undo(2)).toBe(1);
		expect(h.undo(1)).toBeNull();
		expect(h.redo(1)).toBe(2);
		expect(h.redo(2)).toBe(3);
		expect(h.canRedo).toBe(false);
	});

	it("counts a drag's many changes as one step", () => {
		let now = 0;
		const h = createHistory<number>(() => now);
		for (let v = 0; v < 20; v++) {
			h.record(v);
			now += 16;
		}
		expect(h.undo(20)).toBe(0);
		expect(h.canUndo).toBe(false);
	});

	it("drops the redo steps once something new changes", () => {
		let now = 0;
		const h = createHistory<string>(() => now);
		h.record("a");
		expect(h.undo("b")).toBe("a");
		now += 1000;
		h.record("a");
		expect(h.canRedo).toBe(false);
	});
});
