import { describe, expect, it } from "vitest";
import {
	campaignsSearchSchema,
	filterCampaigns,
	groupCampaigns,
	type ListCampaign,
	resolveFilter,
} from "./list-filter";

const game = (name: string) => ({
	id: `g-${name}`,
	name,
	slug: name.toLowerCase().replace(/\s+/g, "-"),
});
const brand = (name: string) => ({ id: `b-${name}`, name });
const DK = { id: "m-dk", code: "dk", name: "Denmark" };
const ON = { id: "m-on", code: "ca-on", name: "Ontario" };

const campaigns: ListCampaign[] = [
	{
		id: "1",
		game: game("Sugar Rush"),
		brand: brand("TopBet"),
		market: DK,
		channel: "osmm",
		channelChosen: true,
		kind: "static",
		updatedAt: "2026-10-20T10:00:00Z",
	},
	{
		id: "2",
		game: game("Sugar Rush"),
		brand: brand("Betinia"),
		market: ON,
		channel: "psmm",
		channelChosen: true,
		kind: "motion",
		updatedAt: "2026-10-21T10:00:00Z",
	},
	{
		id: "3",
		game: game("Big Bass Splash"),
		brand: brand("TopBet"),
		market: DK,
		channel: "osmm",
		channelChosen: false,
		kind: "motion",
		updatedAt: "2026-10-19T10:00:00Z",
	},
	{
		id: "4",
		game: game("Sugar Rush"),
		brand: brand("TopBet"),
		market: ON,
		channel: "psmm",
		channelChosen: true,
		kind: "motion",
		updatedAt: "2026-10-22T10:00:00Z",
	},
];

const all = (search: Record<string, unknown>) =>
	filterCampaigns(
		campaigns,
		resolveFilter(campaignsSearchSchema.parse(search), campaigns),
	).map((c) => c.id);

describe("campaign list search params", () => {
	it("fall back to defaults when invalid", () => {
		expect(
			campaignsSearchSchema.parse({
				type: "video",
				channel: "both",
				marketCode: "DK!",
				search: "  ",
				game: 5,
			}),
		).toEqual({});
	});
	it("ignore games, brands and markets no campaign has", () => {
		expect(
			all({ game: "starburst", brand: "nobody", marketCode: "se" }),
		).toEqual(["1", "2", "3", "4"]);
	});
});

describe("filterCampaigns", () => {
	it("filters by game, brand, market and type", () => {
		expect(all({ game: "sugar-rush" })).toEqual(["1", "2", "4"]);
		expect(all({ brand: "topbet", marketCode: "dk" })).toEqual(["1", "3"]);
		expect(all({ type: "static" })).toEqual(["1"]);
	});
	it("tells chosen channels from ones left for later", () => {
		expect(all({ channel: "osmm" })).toEqual(["1"]);
		expect(all({ channel: "later" })).toEqual(["3"]);
	});
	it("searches every word across game, brand and market", () => {
		expect(all({ search: "sugar ontario" })).toEqual(["2", "4"]);
		expect(all({ search: "topbet DK" })).toEqual(["1", "3"]);
		expect(all({ search: "bass psmm" })).toEqual([]);
	});
});

describe("groupCampaigns", () => {
	it("groups by game, then brand A–Z, latest change first", () => {
		const groups = groupCampaigns(campaigns);
		expect(groups.map((g) => g.game.name)).toEqual([
			"Sugar Rush",
			"Big Bass Splash",
		]);
		expect(groups[0].count).toBe(3);
		expect(
			groups[0].brands.map((b) => [b.brand.name, b.campaigns.map((c) => c.id)]),
		).toEqual([
			["Betinia", ["2"]],
			["TopBet", ["4", "1"]],
		]);
	});

	it("counts what is ready per game and brand, and filters by it", () => {
		const list = campaigns.map((c) => ({
			...c,
			progress: { next: c.id === "4" || c.id === "2" ? null : {} },
		}));
		const groups = groupCampaigns(list);
		expect(groups[0].ready).toBe(2);
		expect(groups[0].brands.map((b) => [b.brand.name, b.ready])).toEqual([
			["Betinia", 1],
			["TopBet", 1],
		]);
		const ids = (status: "ready" | "working") =>
			filterCampaigns(list, resolveFilter({ status }, list))
				.map((c) => c.id)
				.sort();
		expect(ids("ready")).toEqual(["2", "4"]);
		expect(ids("working")).toEqual(["1", "3"]);
	});
});
