import { describe, expect, it } from "vitest";
import type { TextBlock } from "./schemas";
import {
	addBlockAt,
	applyBlockPlace,
	blockLabel,
	blocksOf,
	blockTweaks,
	FIRST_BLOCK,
	withBlockPlace,
	wordsOf,
} from "./text-blocks";

const block = (id: string, from: number, to: number | null): TextBlock => ({
	id,
	style: "copy",
	in: from,
	out: to,
	inAnim: "pop",
	outAnim: "fade",
});

describe("text blocks", () => {
	it("read a layout from before blocks as one block with the old words", () => {
		const blocks = blocksOf(
			{ copyTiming: { in: 2, out: null, inAnim: "wipe", outAnim: "fade" } },
			"psmm",
			true,
			12,
		);
		expect(blocks).toEqual([
			{
				id: FIRST_BLOCK,
				style: "offer",
				in: 2,
				out: null,
				inAnim: "wipe",
				outAnim: "fade",
			},
		]);
		expect(blocksOf({}, "psmm", false, 12)[0].style).toBe("copy");
		expect(blocksOf({}, "osmm", true, 12)[0].style).toBe("copy");
		const copy = { lines: ["a", "b"] as [string, string], offer: null };
		expect(wordsOf(copy, FIRST_BLOCK).lines).toEqual(["a", "b"]);
		expect(wordsOf(copy, "other")).toEqual({ lines: null, offer: null });
	});

	it("add text scene by scene, ending the open block where the new one starts", () => {
		const one = [block("a", 0, null)];
		const two = addBlockAt(one, 4, "offer", "b");
		expect(two.map((b) => [b.id, b.in, b.out, b.style])).toEqual([
			["a", 0, 4, "copy"],
			["b", 4, null, "offer"],
		]);
		expect(blockLabel(two, "a")).toBe("Text 1 (0.0–4.0 s)");
		expect(blockLabel(two, "b")).toBe("Text 2 (from 4.0 s)");
	});

	it("move and size the selected block without touching the format's own copy place", () => {
		const blocks = [block("a", 0, 4), block("b", 4, null)];
		const layout = { square: { textY: 0.2, logoX: 0.1 }, textBlocks: blocks };
		const seen = withBlockPlace(layout, blocks[1], "square");
		expect(seen.square).toEqual({
			textY: 0,
			logoX: 0.1,
			textX: 0,
			textSize: 1,
		});
		const moved = applyBlockPlace(
			layout,
			{
				...seen,
				square: { ...seen.square, textX: 0.05, textY: -0.3, textSize: 1.4 },
			},
			"b",
			"square",
			blocks,
		);
		expect(moved.square).toEqual({ textY: 0.2, logoX: 0.1 });
		expect(blockTweaks(moved.textBlocks?.[1] as TextBlock, "square")).toEqual({
			textX: 0.05,
			textY: -0.3,
			textSize: 1.4,
		});
		expect(blockTweaks(moved.textBlocks?.[1] as TextBlock, "reels")).toEqual({
			textX: 0,
			textY: 0,
			textSize: 1,
		});
		expect(moved.textBlocks?.[0].place).toBeUndefined();
	});
});
