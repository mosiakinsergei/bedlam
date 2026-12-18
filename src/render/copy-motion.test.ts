import { describe, expect, it } from "vitest";
import { copyStyleAt } from "./copy-motion";
import { copyTimingOf, DEFAULT_COPY_TIMING } from "./copy-timing";
import type { Rect } from "./types";

const rect: Rect = [100, 1000, 800, 300];
const at = (frame: number, timing = DEFAULT_COPY_TIMING) =>
	copyStyleAt(frame, 30, timing, rect, 1080);

describe("copy timing", () => {
	it("keeps the timing inside the video and the out after the in", () => {
		expect(copyTimingOf(undefined, 12)).toEqual(DEFAULT_COPY_TIMING);
		expect(
			copyTimingOf({ in: 20, out: 3, inAnim: "wipe", outAnim: "fade" }, 12),
		).toEqual({ in: 12, out: 12, inAnim: "wipe", outAnim: "fade" });
		expect(
			copyTimingOf(
				{ in: -1, inAnim: "spin" as never, outAnim: "fade", out: null },
				12,
			),
		).toEqual({ ...DEFAULT_COPY_TIMING, in: 0 });
	});

	it("hides the copy before it comes in and after it has gone out", () => {
		const timing = {
			in: 2,
			out: 5,
			inAnim: "fade-up",
			outAnim: "fade",
		} as const;
		expect(at(59, timing).opacity).toBe(0);
		expect(at(60, timing).opacity).toBe(0);
		expect(at(80, timing).opacity).toBe(1);
		expect(at(80, timing).transform).toBe("translateY(0px)");
		expect(at(150, timing).opacity).toBe(1);
		expect(at(156, timing).opacity).toBeLessThan(1);
		expect(at(170, timing).opacity).toBe(0);
	});

	it("stays to the end without an out, and cuts without animation", () => {
		const cut = { in: 1, out: null, inAnim: "none", outAnim: "none" } as const;
		expect(at(29, cut).opacity).toBe(0);
		expect(at(30, cut)).toMatchObject({ opacity: 1, transform: "none" });
		expect(at(10_000, cut).opacity).toBe(1);
		const cutOut = { ...cut, out: 2 };
		expect(at(59, cutOut).opacity).toBe(1);
		expect(at(60, cutOut).opacity).toBe(0);
	});

	it("pops from the copy's centre and wipes across its own box", () => {
		const pop = at(3);
		expect(pop.transformOrigin).toBe("500px 1150px");
		expect(pop.transform).toMatch(/^scale\(0\.\d+/);
		const wipe = { ...DEFAULT_COPY_TIMING, inAnim: "wipe" } as const;
		expect(at(0, wipe).clipPath).toBe("inset(0 980px 0 0)");
		expect(at(30, wipe).clipPath).toBe("inset(0 180px 0 0)");
		const left = { ...DEFAULT_COPY_TIMING, inAnim: "slide-left" } as const;
		expect(at(0, left).transform).toBe("translateX(-900px)");
	});
});
