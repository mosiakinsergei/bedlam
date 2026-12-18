import { describe, expect, it } from "vitest";
import { searchLibrary } from "./rank";
import type { SearchIndex } from "./types";

const index: SearchIndex = {
	games: [
		{
			id: "g1",
			slug: "gates-of-olympus",
			name: "Gates of Olympus",
			aliases: ["GoO"],
			providerName: "Pragmatic Play",
			category: "slot",
			iconUrl: null,
		},
		{
			id: "g2",
			slug: "sweet-bonanza",
			name: "Sweet Bonanza",
			aliases: [],
			providerName: "Pragmatic Play",
			category: "slot",
			iconUrl: null,
		},
		{
			id: "g3",
			slug: "sweet-bonanza-xmas",
			name: "Sweet Bonanza Xmas",
			aliases: [],
			providerName: "Pragmatic Play",
			category: "slot",
			iconUrl: null,
		},
		{
			id: "g4",
			slug: "book-of-dead",
			name: "Book of Dead",
			aliases: [],
			providerName: "Play'n GO",
			category: "slot",
			iconUrl: null,
		},
		{
			id: "g5",
			slug: "add-14590-club",
			name: "Add 14590 Club",
			aliases: [],
			providerName: "Indie",
			category: "slot",
			iconUrl: null,
		},
	],
	providers: [
		{
			id: "p1",
			slug: "pragmatic-play",
			name: "Pragmatic Play",
			aliases: ["PP"],
		},
		{ id: "p2", slug: "playn-go", name: "Play'n GO", aliases: [] },
	],
	projects: [
		{
			id: "pr1",
			gameSlug: "gates-of-olympus",
			gameName: "Gates of Olympus",
			brandName: "Acme Casino",
			marketCodes: ["uk"],
			jiraKeys: ["ADD-14590"],
		},
		{
			id: "pr2",
			gameSlug: "book-of-dead",
			gameName: "Book of Dead",
			brandName: "Bet Co",
			marketCodes: ["de"],
			jiraKeys: ["ADD-145", "MKT-7"],
		},
	],
};

const first = (q: string) => {
	const groups = searchLibrary(index, q);
	return { group: groups[0]?.key, hit: groups[0]?.hits[0] };
};

describe("searchLibrary", () => {
	it.each(["add14590", "ADD-14590", " add 14590 ", "Add_14590"])(
		"exact Jira %s ranks the project first",
		(q) => {
			const { group, hit } = first(q);
			expect(group).toBe("projects");
			expect(hit?.item).toMatchObject({ id: "pr1" });
		},
	);

	it("exact name outranks prefix matches", () => {
		const games = searchLibrary(index, "sweet bonanza").find(
			(g) => g.key === "games",
		)!;
		expect(games.hits.map((h) => (h.item as { id: string }).id)).toEqual([
			"g2",
			"g3",
		]);
	});

	it.each([
		["gates of olympsu", "games", "g1"],
		["gtes olympus", "games", "g1"],
		["book of daed", "games", "g4"],
		["pragmatik", "providers", "p1"],
	])("typo %s finds the expected %s", (q, group, id) => {
		const g = searchLibrary(index, q).find((x) => x.key === group);
		expect(g?.hits[0]?.item).toMatchObject({ id });
	});

	it("matches aliases and brands", () => {
		expect(first("goo").hit?.item).toMatchObject({ id: "g1" });
		expect(
			searchLibrary(index, "bet co").find((g) => g.key === "projects")?.hits[0]
				.item,
		).toMatchObject({ id: "pr2" });
	});

	it("Jira prefix finds projects by partial key", () => {
		const projects = searchLibrary(index, "add-145").find(
			(g) => g.key === "projects",
		)!;
		expect(projects.hits[0].item).toMatchObject({ id: "pr2" });
	});

	it("lists eight games of a big family and counts the rest for See all", () => {
		const family = [
			"Bonanza",
			"Bonanza 1000",
			"Halloween 2",
			"Halloween 3",
			"Splash",
			"Splash 1000",
			"Vegas Double Down Deluxe",
			"Amazon Xtreme",
			"Day at the Races",
			"Floats My Boat",
		].map((suffix, i) => ({
			id: `b${i}`,
			slug: `big-bass-${i}`,
			name: `Big Bass ${suffix}`,
			aliases: [],
			providerName: "Pragmatic Play",
			category: "slot" as const,
			iconUrl: null,
		}));
		const games = searchLibrary(
			{ ...index, games: [...index.games, ...family] },
			"big bass",
		).find((g) => g.key === "games");
		expect(games?.hits).toHaveLength(8);
		expect(games?.total).toBe(10);
	});

	it("returns nothing for an empty query", () => {
		expect(searchLibrary(index, "   ")).toEqual([]);
	});
});
