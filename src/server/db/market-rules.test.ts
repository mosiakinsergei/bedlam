import { beforeEach, describe, expect, it } from "vitest";
import { createTestD1 } from "../../../test/d1";
import { createMarket } from "./catalog.server";
import {
	getMarketRules,
	listMarketRules,
	saveMarketRules,
} from "./market-rules.server";

const editor = "admin@example.com";
let db: D1Database;
let marketId: string;

beforeEach(async () => {
	db = createTestD1();
	const m = await createMarket(db, { code: "ca-on", name: "Ontario" }, editor);
	marketId = m.ok ? m.value.id : "";
});

describe("saving market rules", () => {
	it("creates, updates with the revision seen and refuses a stale one", async () => {
		expect(await getMarketRules(db, marketId)).toEqual({
			rules: [],
			notes: "",
		});
		expect(
			(
				await saveMarketRules(
					db,
					{ marketId, revision: 0, rules: ["no_welcome_offer"], notes: "x" },
					editor,
				)
			).ok,
		).toBe(true);
		// A second "first save" is a conflict, not a duplicate.
		expect(
			(
				await saveMarketRules(
					db,
					{ marketId, revision: 0, rules: [], notes: "" },
					editor,
				)
			).ok,
		).toBe(false);
		const [view] = await listMarketRules(db);
		expect(view).toMatchObject({ rules: ["no_welcome_offer"], revision: 1 });
		expect(
			(
				await saveMarketRules(
					db,
					{
						marketId,
						revision: 1,
						rules: ["no_big_wins", "no_big_wins"],
						notes: "y",
					},
					editor,
				)
			).ok,
		).toBe(true);
		expect(await getMarketRules(db, marketId)).toEqual({
			rules: ["no_big_wins"],
			notes: "y",
		});
		expect(
			(
				await saveMarketRules(
					db,
					{ marketId, revision: 1, rules: [], notes: "" },
					editor,
				)
			).ok,
		).toBe(false);
	});
});
