import { describe, expect, it } from "vitest";
import {
	normalizeEmail,
	normalizeJiraKey,
	normalizeName,
	parseList,
	slugify,
} from "./normalize";

describe("normalizeJiraKey", () => {
	it.each([
		["add14590", "ADD-14590"],
		["ADD-14590", "ADD-14590"],
		[" add 14590 ", "ADD-14590"],
		["Add_14590", "ADD-14590"],
		["ab2-7", "AB2-7"],
	])("%s → %s", (input, expected) => {
		expect(normalizeJiraKey(input)).toBe(expected);
	});

	it.each(["", "14590", "ADD-", "gates of olympus", "ADD-12x"])(
		"rejects %s",
		(input) => {
			expect(normalizeJiraKey(input)).toBeNull();
		},
	);
});

describe("normalizeName", () => {
	it("trims, collapses whitespace and lowercases", () => {
		expect(normalizeName("  Pragmatic   Play ")).toBe("pragmatic play");
	});
});

describe("slugify", () => {
	it("produces url-safe slugs", () => {
		expect(slugify("Gates of Olympus 1000!")).toBe("gates-of-olympus-1000");
		expect(slugify("Sweet Bonanza — Xmas")).toBe("sweet-bonanza-xmas");
	});
});

describe("normalizeEmail / parseList", () => {
	it("normalizes emails for exact comparison", () => {
		expect(normalizeEmail("  Ana@Example.COM ")).toBe("ana@example.com");
	});
	it("parses comma/newline lists and drops empties", () => {
		expect(parseList("a@x.com, B@x.com\n\n,")).toEqual(["a@x.com", "B@x.com"]);
	});
});
