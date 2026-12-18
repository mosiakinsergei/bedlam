import { describe, expect, it } from "vitest";
import { stableJson } from "./stable-json";

describe("stableJson", () => {
	it("compares values whatever their key order", () => {
		expect(stableJson({ b: 1, a: { d: [2, { y: 1, x: 0 }], c: 3 } })).toBe(
			stableJson({ a: { c: 3, d: [2, { x: 0, y: 1 }] }, b: 1 }),
		);
	});

	it("keeps arrays in order", () => {
		expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]));
	});
});
