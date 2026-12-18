import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gridOf, snapTargets } from "../snap";
import { checkSpec, type SlotCatalog } from "./index";
import {
	dragPlacement,
	hitOrder,
	placementOf,
	resetPlacement,
	snapDragPlacement,
	withPlacement,
} from "./placement";

const { catalog, spec: raw } = JSON.parse(
	readFileSync(
		join(import.meta.dirname, "fixtures", "sweet-bonanza-1000.json"),
		"utf8",
	),
) as { catalog: SlotCatalog; spec: unknown };
const base = checkSpec(raw, catalog).spec;
const mps = { x: 1080, y: 1920 };
const frame = { w: 1080, h: 1920 };
const canvas = { w: 540, h: 960 };

describe("placing the built slot's elements on the preview", () => {
	it("moves the win title in the viewed format only", () => {
		const start = placementOf(base, "title", "9:16", []);
		const next = dragPlacement({
			key: "title",
			spec: base,
			start,
			box: { x0: 0.3, y0: 0.2, x1: 0.7, y1: 0.3 },
			from: { x: 0.5, y: 0.25 },
			to: { x: 0.6, y: 0.15 },
			corner: null,
			mps,
			frame,
			canvas,
		});
		expect(next).toMatchObject({
			dx: expect.closeTo(0.1, 3),
			dy: expect.closeTo(-0.1, 3),
			scale: 1,
		});
		const s = withPlacement(base, "title", next, "9:16");
		expect(s.place.title.formats["9:16"]).toEqual({
			dx: 0.1,
			dy: -0.1,
			scale: 1,
		});
		expect(s.place.title.formats["16:9"]).toBeUndefined();
		expect(checkSpec(s, catalog).errors).toEqual([]);
		expect(
			resetPlacement(s, "title", "9:16").place.title.formats["9:16"],
		).toBeUndefined();
	});

	it("resizes from a corner about the opposite one, keeping a character's feet planted", () => {
		// Le Bandit has character art.
		const bandit = JSON.parse(
			readFileSync(
				join(import.meta.dirname, "fixtures", "le-bandit.json"),
				"utf8",
			),
		) as { catalog: SlotCatalog; spec: unknown };
		const s = checkSpec(bandit.spec, bandit.catalog).spec;
		s.characters = [
			{
				id: bandit.catalog.characters[0].id,
				at: "win",
				side: "right",
				x: 0.8,
				y: 0.9,
				anchor: "bottom",
				height: 0.6,
				layer: "over-reels",
				flip: false,
				enter: "slide",
				exit: "none",
				until: null,
				formats: {},
			},
		];
		const next = dragPlacement({
			key: "char:0",
			spec: s,
			start: { x: 0.8, y: 0.9, height: 0.6 },
			box: { x0: 0.7, y0: 0.5, x1: 0.9, y1: 0.9 },
			// the bottom-right corner pulled out to twice the size
			from: { x: 0.9, y: 0.9 },
			to: { x: 1.1, y: 1.3 },
			corner: 2,
			mps,
			frame,
			canvas,
		});
		expect(next).toMatchObject({ height: expect.closeTo(1.2, 3) });
		const placed = withPlacement(s, "char:0", next, "4:5");
		expect(placed.characters[0].formats["4:5"]).toMatchObject({ height: 1.2 });
		expect(checkSpec(placed, bandit.catalog).errors).toEqual([]);
	});

	it("keeps values in the spec's ranges and lists elements topmost first", () => {
		const far = dragPlacement({
			key: "logo",
			spec: base,
			start: { dx: 0.9, dy: 0, scale: 2.9 },
			box: { x0: 0.4, y0: 0, x1: 0.6, y1: 0.1 },
			from: { x: 0.5, y: 0.05 },
			to: { x: 3, y: 0.05 },
			corner: null,
			mps,
			frame,
			canvas,
		});
		expect(far).toMatchObject({ dx: 1, scale: 2.9 });
		expect(hitOrder(base).slice(0, 2)).toEqual(["title", "plaque"]);
		expect(hitOrder(base).at(-1)).toBe("slot");
	});
});

describe("snapping drags in the slot builder", () => {
	const drag = {
		key: "title" as const,
		spec: base,
		start: placementOf(base, "title", "9:16", []),
		box: { x0: 0.3, y0: 0.2, x1: 0.7, y1: 0.3 },
		from: { x: 0.5, y: 0.25 },
		mps,
		frame,
		canvas,
	};
	const snap = {
		targets: snapTargets({ others: [{ x0: 0.1, y0: 0.6, x1: 0.9, y1: 0.8 }] }),
		grid: gridOf(8, 1080, 1920),
		near: { x: 6 / canvas.w, y: 6 / canvas.h },
	};

	it("moves the title's centre onto the centre line, with a guide", () => {
		const { placement, guides } = snapDragPlacement({
			...drag,
			to: { x: 0.503, y: 0.25 },
			corner: null,
			snap,
		});
		expect(placement).toMatchObject({ dx: expect.closeTo(0, 4) });
		expect(guides).toContainEqual({ axis: "x", at: 0.5 });
	});

	it("puts the title's bottom on the box below it", () => {
		const { placement, guides } = snapDragPlacement({
			...drag,
			to: { x: 0.5, y: 0.548 },
			corner: null,
			snap,
		});
		// The bottom (0.3) moves to 0.6: down 0.3 of the frame.
		expect(placement).toMatchObject({ dy: expect.closeTo(0.3, 4) });
		expect(guides).toContainEqual({ axis: "y", at: 0.6 });
	});

	it("resizes from a corner onto a line, and drags freely without rules", () => {
		const { placement, guides } = snapDragPlacement({
			...drag,
			to: { x: 0.896, y: 0.349 },
			corner: 2,
			snap,
		});
		// The bottom-right corner reaches the other box's right edge (0.9): 1.5 times.
		expect(placement).toMatchObject({ scale: expect.closeTo(1.5, 3) });
		expect(guides).toContainEqual({ axis: "x", at: 0.9 });
		const free = snapDragPlacement({
			...drag,
			to: { x: 0.503, y: 0.25 },
			corner: null,
			snap: null,
		});
		expect(free.guides).toEqual([]);
		expect(free.placement).toMatchObject({ dx: expect.closeTo(0.003, 4) });
	});
});

describe("the slot itself", () => {
	it("comes last in the hit order (Slot Lab only)", () => {
		const order = hitOrder(base);
		expect(order.at(-1)).toBe("slot");
		expect(order.filter((k) => k === "slot")).toHaveLength(1);
	});
});
