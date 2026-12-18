import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM script module without type declarations.
import { buildImport, importSql, MARKETS, parseCsv } from "../scripts/lib/games-csv.mjs";
import { createTestD1 } from "./d1";

const csv = readFileSync(join(import.meta.dirname, "..", "games-lists", "master-games-by-market.csv"), "utf8");

describe("parseCsv", () => {
	it("handles BOM, quoted commas and escaped quotes", () => {
		const rows = parseCsv('﻿a,b\n"x, y","say ""hi"""\n');
		expect(rows).toEqual([{ a: "x, y", b: 'say "hi"' }]);
	});
});

describe("buildImport", () => {
	const plan = buildImport(csv);

	it("imports every game once with a single provider", () => {
		expect(plan.games).toHaveLength(151);
		for (const g of plan.games) expect(g.provider).not.toMatch(/[|/,]/);
	});

	it("produces unique contiguous ranks per market, ordered by source position", () => {
		for (const m of MARKETS) {
			const list = plan.rankings[m.code];
			expect(list.length).toBeGreaterThan(0);
			expect(new Set(list).size).toBe(list.length);
		}
		// Chile #1 is shared by two split variants; both keep source order at the top.
		expect(plan.rankings.cl.slice(0, 4)).toEqual(["Gates of Olympus", "Gates of Olympus 1000", "Sweet Bonanza", "Sweet Bonanza 1000"]);
		// Ontario has 22 entries (two shared positions, one gap) → ranks 1..22.
		expect(plan.rankings["ca-on"]).toHaveLength(22);
	});

	it("maps the source Category column to slot / live", () => {
		const by = Object.fromEntries(
			plan.games.map((g: { name: string; category: string }) => [g.name, g.category]),
		);
		expect(by["Gates of Olympus"]).toBe("slot");
		expect(by["Crazy Time"]).toBe("live");
		const counts = plan.games.reduce(
			(acc: Record<string, number>, g: { category: string }) => {
				acc[g.category] = (acc[g.category] ?? 0) + 1;
				return acc;
			},
			{},
		);
		expect(counts).toEqual({ slot: 116, live: 35 });
	});

	it("resolves multi-valued providers through explicit overrides", () => {
		const by = Object.fromEntries(plan.games.map((g: { name: string; provider: string }) => [g.name, g.provider]));
		expect(by["Sweet Bonanza 1000"]).toBe("Pragmatic Play");
		expect(by["40 Super Hot"]).toBe("Amusnet");
		expect(by["Fire Stampede"]).toBe("Wild Streak Gaming");
		expect(by["Wild streak gaming"]).toBeUndefined();
	});
});

describe("importSql", () => {
	it("applies to the real schema and is idempotent", async () => {
		const db = createTestD1();
		const sql = importSql(buildImport(csv), { editor: "test" });
		for (let run = 0; run < 2; run++) await db.batch(sql.map((s: string) => db.prepare(s)));
		const count = async (q: string) => (await db.prepare(q).first<number>("n")) ?? 0;
		expect(await count("SELECT COUNT(*) AS n FROM games")).toBe(151);
		expect(await count("SELECT COUNT(*) AS n FROM markets")).toBe(9);
		const total = Object.values(buildImport(csv).rankings).reduce((n: number, l) => n + (l as string[]).length, 0);
		expect(await count("SELECT COUNT(*) AS n FROM market_games")).toBe(total);
		// Same game, different rank per market.
		const { results } = await db
			.prepare("SELECT m.code, mg.rank FROM market_games mg JOIN markets m ON m.id = mg.market_id JOIN games g ON g.id = mg.game_id WHERE g.name = 'Gates of Olympus' ORDER BY m.code")
			.all<{ code: string; rank: number }>();
		expect(results.length).toBeGreaterThan(1);
		expect(await count("SELECT COUNT(*) AS n FROM games WHERE category = 'live'")).toBe(35);
	});

	it("backfills category on untouched imported games but keeps admin edits", async () => {
		const db = createTestD1();
		const plan = buildImport(csv);
		const run = (p: typeof plan) => db.batch(importSql(p, { editor: "csv-import" }).map((s: string) => db.prepare(s)));
		// Simulate games imported before categories existed.
		const old = { ...plan, games: plan.games.map((g: object) => ({ ...g, category: "slot" })) };
		await run(old);
		await db.prepare("UPDATE games SET category = 'slot', updated_by = 'admin@example.com' WHERE name = 'Monopoly Live'").run();
		await run(plan);
		const cat = (name: string) => db.prepare("SELECT category FROM games WHERE name = ?").bind(name).first<string>("category");
		expect(await cat("Crazy Time")).toBe("live");
		expect(await cat("Monopoly Live")).toBe("slot");
	});
});
