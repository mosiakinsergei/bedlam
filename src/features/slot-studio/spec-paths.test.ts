import { describe, expect, it } from "vitest";
import { rangeOf } from "./spec-paths";

describe("rangeOf", () => {
	it("reads the schema's ranges, through nullables and arrays", () => {
		expect(rangeOf("reels.spinTime")).toEqual({ min: 0.3, max: 6 });
		expect(rangeOf("win.amount")).toEqual({ min: 0, max: 1e9 });
		expect(rangeOf("symbols.pool.weight")).toEqual({ min: 0, max: 100 });
		expect(rangeOf("seed")).toEqual({ min: 1, max: 999999 });
		expect(rangeOf("money.decimals")).toEqual({ min: 0, max: 2 });
	});
});
