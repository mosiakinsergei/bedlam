import { describe, expect, it } from "vitest";
import { layoutFor, layoutOf } from "./layout";
import { slotShown, slotStage } from "./SlotAd";
import type { RenderProps } from "./types";

const format = {
	id: "portrait",
	width: 1080,
	height: 1350,
	safe: [[0, 0, 1080, 1350]],
	disclaimer: null,
	offer: null,
} as RenderProps["format"];

const props = (tweaks: RenderProps["tweaks"] = {}) =>
	({
		format,
		footage: {
			crop: [0, 0, 1920, 1080],
			clip: { url: "x", width: 1600, height: 900, seconds: 4 },
		},
		tweaks,
	}) as unknown as RenderProps;

describe("the slot box", () => {
	it("is the stage until the person moves or sizes it", () => {
		expect(layoutOf(props()).slot).toEqual(layoutFor(format).stage);
	});

	it("moves and grows with the slot tweaks, and keeps the take's shape", () => {
		const [x, y, w, h] = slotStage(props());
		const [mx, my, mw, mh] = slotStage(
			props({ slotSize: 1.5, slotX: 0.1, slotY: -0.05 }),
		);
		expect(mw / mh).toBeCloseTo(1600 / 900);
		expect(mw).toBeGreaterThan(w);
		expect(mx + mw / 2).toBeCloseTo(x + w / 2 + 108);
		expect(my + mh / 2).toBeCloseTo(y + h / 2 - 67.5);
	});

	it("trims hide the top and bottom of the take", () => {
		const [, y, , h] = slotStage(props());
		const [, ty, , th] = slotShown(
			props({ slotTrimTop: 0.1, slotTrimBottom: 0.2 }),
		);
		expect(ty).toBeCloseTo(y + h * 0.1);
		expect(th).toBeCloseTo(h * 0.7);
	});
});
