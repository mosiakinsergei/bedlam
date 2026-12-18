import { describe, expect, it } from "vitest";
import { layoutFor, layoutOf } from "./layout";
import { copyLineStyles, lookStyle, styleFor } from "./parts";
import { textLayerFrom, textLayerSet } from "./text-layers";
import {
	closingCopyOf,
	type RenderProps,
	sectionAt,
	type TextLayer,
	TWEAKS,
} from "./types";

const props = (more: Partial<RenderProps> = {}) =>
	({
		format: {
			id: "reels",
			width: 1080,
			height: 1920,
			safe: [[0, 0, 1080, 1920]],
			disclaimer: null,
			offer: null,
		},
		brand: { styles: {} },
		// A 4 s clip at the hook's rate, a 6 s take, the default closing.
		hook: { clip: { seconds: 4.8 } },
		footage: { clip: { seconds: 6 } },
		...more,
	}) as unknown as RenderProps;

const layer = (more: Partial<TextLayer> = {}): TextLayer => ({
	id: "t1",
	text: "PLAY NOW",
	role: "cta",
	x: 0.5,
	y: 0.25,
	size: 1,
	rotate: 0,
	show: { hook: true, slot: true, closing: true },
	...more,
});
/** Every character half an em wide. */
const measure = (style: { fontSize: number }, text: string, scale: number) =>
	text.length * style.fontSize * scale * 0.5;

describe("the closing copy's own place", () => {
	it("follows the opening copy until it is set", () => {
		const moved = props({ tweaks: { textX: 0.1, textY: -0.2, textSize: 1.5 } });
		expect(closingCopyOf(moved)).toEqual({
			x: 0.1,
			y: -0.2,
			size: 1.5,
			rotate: 0,
		});
		const base = layoutFor(moved.format);
		const l = layoutOf(moved);
		expect(l.packHeadline[2]).toBeCloseTo(base.packHeadline[2] * 1.5);
		expect(l.packHeadline[0] + l.packHeadline[2] / 2).toBeCloseTo(
			base.packHeadline[0] + base.packHeadline[2] / 2 + 108,
		);
	});

	it("keeps its own place once set, whatever the opening copy does", () => {
		const own = props({
			tweaks: { textX: 0.3, textSize: 2, packTextX: 0, packTextSize: 1 },
		});
		expect(closingCopyOf(own)).toMatchObject({ x: 0, size: 1 });
		// Neither moved sideways nor resized with the opening copy.
		expect(layoutOf(own).packHeadline).toEqual(
			layoutFor(own.format).packHeadline,
		);
	});

	it("lets elements leave the old ±30% and 70–130% limits", () => {
		expect(TWEAKS.textX.min).toBe(-1);
		expect(TWEAKS.textSize.max).toBeGreaterThanOrEqual(4);
		expect(TWEAKS.logoY.max).toBe(1);
	});
});

describe("copy typography", () => {
	it("draws each line in the template's style unless a person picked one", () => {
		const p = props();
		expect(copyLineStyles(p).map((l) => l.role)).toEqual([
			"subline",
			"headline",
		]);
		const picked = copyLineStyles(p, { lines: [{ role: "cta" }, {}] });
		expect(picked.map((l) => l.role)).toEqual(["cta", "headline"]);
	});

	it("sizes, tracks and cases a style without touching the brand's", () => {
		const base = styleFor(props(), "headline");
		expect(lookStyle(base)).toBe(base);
		const changed = lookStyle(base, {
			size: 1.5,
			tracking: 0.1,
			letterCase: "typed",
		});
		expect(changed.fontSize).toBeCloseTo(base.fontSize * 1.5);
		expect(changed.letterSpacing).toBeCloseTo(base.letterSpacing + 0.1);
		expect(changed.letterCase).toBe("none");
		expect(lookStyle(base, { size: 99 }).fontSize).toBe(base.fontSize * 4);
	});
});

describe("added texts", () => {
	it("sets the lines at the size asked, centred on the place", () => {
		const p = props();
		const style = styleFor(p, "cta");
		const set = textLayerSet(
			p,
			layer({ text: "PLAY\nNOW!!", size: 2 }),
			measure,
		);
		expect(set.lines).toEqual(["PLAY", "NOW!!"]);
		const width = 5 * style.fontSize * 2 * 0.5;
		const lineHeight = style.fontSize * style.lineHeight * 2;
		expect(set.rect[2]).toBeCloseTo(width);
		expect(set.rect[3]).toBeCloseTo(lineHeight * 2);
		expect(set.rect[0] + set.rect[2] / 2).toBeCloseTo(540);
		expect(set.rect[1] + set.rect[3] / 2).toBeCloseTo(480);
		// Centred lines share the block's middle; left-aligned ones don't.
		expect(set.centres).toEqual([540, 540]);
		const left = textLayerSet(
			p,
			layer({ text: "PLAY\nNOW!!", size: 2, align: "left" }),
			measure,
		);
		expect(left.centres[0]).toBeLessThan(left.centres[1]);
	});

	it("scales with the canvas, so 1920x1080 reads like 1080 wide", () => {
		const wide = props({
			format: {
				id: "youtube",
				width: 1920,
				height: 1080,
				safe: [[0, 0, 1920, 1080]],
				disclaimer: null,
				offer: null,
			},
		});
		expect(textLayerSet(wide, layer(), measure).scale).toBe(1);
	});

	it("comes in when its sections begin and hides in the others", () => {
		const p = props();
		// 4 s hook, 6 s slot.
		expect(sectionAt(p, 0)).toEqual({ id: "hook", from: 0 });
		expect(sectionAt(p, 150)).toEqual({ id: "slot", from: 120 });
		expect(sectionAt(p, 300)).toEqual({ id: "closing", from: 300 });
		const closingOnly = layer({
			show: { hook: false, slot: false, closing: true },
		});
		expect(textLayerFrom(p, closingOnly, 150)).toBeNull();
		expect(textLayerFrom(p, closingOnly, 310)).toBe(300);
		// Shown through the slot and the closing: on since the slot began.
		const late = layer({ show: { hook: false, slot: true, closing: true } });
		expect(textLayerFrom(p, late, 310)).toBe(120);
		expect(textLayerFrom(p, layer(), 310)).toBe(0);
	});
});
