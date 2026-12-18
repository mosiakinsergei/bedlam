import { describe, expect, it } from "vitest";
import {
	type CoverageGame,
	coverageLevel,
	coverageRows,
	dashboardSearchSchema,
	summarizeCoverage,
} from "./coverage";

const none = { assets: 0, raw: 0, edited: 0, projects: 0 };
const game = (
	id: string,
	name: string,
	counts: Partial<typeof none> = {},
	extra: Partial<CoverageGame> = {},
): CoverageGame => ({
	id,
	name,
	iconUrl: null,
	archived: false,
	counts: { ...none, ...counts },
	...extra,
});

const full = game(
	"g1",
	"Gates of Olympus",
	{ assets: 4, raw: 1, edited: 2, projects: 1 },
	{ iconUrl: "/media/icons/g1" },
);
const partial = game("g2", "Sweet Bonanza", { assets: 2, raw: 1 });
const empty = game("g3", "Big Bass", {});
const archived = game("g4", "Old Game", { assets: 1 }, { archived: true });
const games = [full, partial, empty, archived];

describe("coverage", () => {
	it("counts the thumbnail and every content section", () => {
		expect(coverageLevel(full)).toBe(5);
		expect(coverageLevel(partial)).toBe(2);
		expect(coverageLevel(empty)).toBe(0);
	});

	it("summarizes active games only", () => {
		const s = summarizeCoverage(games);
		expect(s).toMatchObject({
			total: 3,
			archived: 1,
			complete: 1,
			partial: 1,
			empty: 1,
		});
		expect(s.byCheck).toEqual({
			thumbnail: 1,
			assets: 2,
			raw: 2,
			edited: 1,
			projects: 1,
		});
		expect(s.byLevel).toEqual([1, 0, 1, 0, 0, 1]);
		expect(s.filled).toBeCloseTo(7 / 15);
	});

	it("handles an empty library", () => {
		expect(summarizeCoverage([])).toMatchObject({ total: 0, filled: 0 });
	});

	it("filters, searches, and sorts least-filled first by default", () => {
		const ids = (search = {}) =>
			coverageRows(games, search).map((r) => r.game.id);
		expect(ids()).toEqual(["g3", "g2", "g1"]);
		expect(ids({ order: "name" })).toEqual(["g3", "g1", "g2"]);
		expect(ids({ show: "complete" })).toEqual(["g1"]);
		expect(ids({ show: "partial" })).toEqual(["g2"]);
		expect(ids({ show: "empty" })).toEqual(["g3"]);
		expect(ids({ find: " sweet " })).toEqual(["g2"]);
	});

	it("recovers invalid URL values to defaults", () => {
		expect(
			dashboardSearchSchema.parse({ show: "bogus", order: 5, find: "x" }),
		).toEqual({ show: undefined, order: undefined, find: "x" });
	});
});
