import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gameUpdate } from "#/features/admin/schemas";
// @ts-expect-error -- plain ESM script module without type declarations.
import { buildImport } from "../../../scripts/lib/games-csv.mjs";
import { parseProviderUrl } from "./provider-links";

describe("parseProviderUrl", () => {
	it("accepts https links on provider sites, with or without www", () => {
		expect(parseProviderUrl("https://spribe.co/games/aviator")).toBe(
			"https://spribe.co/games/aviator",
		);
		expect(
			parseProviderUrl("https://www.elk-studios.com/games/pirots-5/"),
		).not.toBeNull();
		expect(
			parseProviderUrl("https://elk-studios.com/games/pirots-5/"),
		).not.toBeNull();
	});
	it.each([
		"http://spribe.co/games/aviator",
		"https://spribe.co.evil.com/games/aviator",
		"https://example.com/?u=https://spribe.co",
		"javascript:alert(1)",
	])("rejects %s", (url) => {
		expect(parseProviderUrl(url)).toBeNull();
	});
	it("accepts every provider page in the master list", () => {
		const csv = readFileSync(
			join(
				import.meta.dirname,
				"../../../games-lists/master-games-by-market.csv",
			),
			"utf8",
		);
		const urls = buildImport(csv)
			.games.map((g: { providerUrl: string | null }) => g.providerUrl)
			.filter(Boolean);
		expect(urls.length).toBeGreaterThan(100);
		for (const url of urls) expect(parseProviderUrl(url), url).not.toBeNull();
	});

	it("is required on game updates, where an empty value clears it", () => {
		const base = {
			id: "g",
			revision: 1,
			name: "Aviator",
			slug: "aviator",
			providerId: "p",
			category: "slot",
		};
		expect(gameUpdate.safeParse(base).success).toBe(false);
		expect(
			gameUpdate.parse({ ...base, providerUrl: " " }).providerUrl,
		).toBeNull();
		expect(
			gameUpdate.safeParse({ ...base, providerUrl: "https://example.com/x" })
				.success,
		).toBe(false);
	});
});
