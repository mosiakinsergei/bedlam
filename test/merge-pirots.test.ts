import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createTestD1 } from "./d1";

const MIGRATION = "0006_merge_pirots_typos.sql";
const dir = join(import.meta.dirname, "..", "migrations");
const applyFrom = async (db: D1Database, first: string) => {
	for (const f of readdirSync(dir).filter((f) => f >= first && f.endsWith(".sql")).sort())
		await db.exec(readFileSync(join(dir, f), "utf8"));
};

const meta = "'2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'csv-import'";

/** The production shape before the merge, plus content on the typo rows. */
async function seed(db: D1Database) {
	const sql = [
		`INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES
			('png', 'play-n-go', 'Play''n GO', 'play''n go', ${meta}),
			('alc', 'alchemy-gaming', 'Alchemy Gaming', 'alchemy gaming', ${meta}),
			('elk', 'elk-studios', 'ELK Studios', 'elk studios', ${meta})`,
		`INSERT INTO markets (id, code, name, created_at, updated_at, updated_by) VALUES
			('dk', 'dk', 'Denmark', ${meta}), ('es', 'es', 'Spain', ${meta})`,
		`INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by, icon_key, icon_content_type) VALUES
			('g4', 'pirot-4', 'Pirot 4', 'png', ${meta}, NULL, NULL),
			('g5', 'pirot-5', 'Pirot 5', 'alc', ${meta}, 'icons/old.webp', 'image/webp'),
			('s5', 'pirots-5', 'Pirots 5', 'elk', ${meta}, NULL, NULL),
			('x', 'other', 'Other', 'png', ${meta}, NULL, NULL)`,
		// Denmark: Other, Pirot 4, Pirot 5. Spain: Pirot 5, Other, Pirots 5.
		`INSERT INTO market_games (market_id, game_id, rank) VALUES
			('dk', 'x', 1), ('dk', 'g4', 2), ('dk', 'g5', 3),
			('es', 'g5', 1), ('es', 'x', 2), ('es', 's5', 3)`,
		`INSERT INTO screencast_links (id, game_id, kind, url, created_at, updated_at, updated_by) VALUES
			('sc', 'g5', 'raw', 'https://drive.google.com/x', ${meta})`,
	];
	for (const s of sql) await db.exec(s.replace(/\s+/g, " "));
}

describe(MIGRATION, () => {
	it("renames Pirot 4 and merges Pirot 5 into Pirots 5", async () => {
		const db = createTestD1({ before: MIGRATION });
		await seed(db);
		await applyFrom(db, MIGRATION);

		const games = await db
			.prepare("SELECT id, slug, name, provider_id, aliases, icon_key FROM games ORDER BY slug")
			.all<Record<string, string>>();
		expect(games.results.map((g) => g.slug)).toEqual(["other", "pirots-4", "pirots-5"]);
		const by = Object.fromEntries(games.results.map((g) => [g.slug, g]));
		expect(by["pirots-4"]).toMatchObject({ id: "g4", name: "Pirots 4", provider_id: "elk" });
		expect(JSON.parse(by["pirots-4"].aliases)).toEqual(["Pirot 4"]);
		expect(by["pirots-5"]).toMatchObject({ id: "s5", icon_key: "icons/old.webp" });
		expect(JSON.parse(by["pirots-5"].aliases)).toEqual(["Pirot 5"]);

		const ranks = await db
			.prepare("SELECT market_id, game_id, rank FROM market_games ORDER BY market_id, rank")
			.all<{ market_id: string; game_id: string; rank: number }>();
		expect(ranks.results).toEqual([
			{ market_id: "dk", game_id: "x", rank: 1 },
			{ market_id: "dk", game_id: "g4", rank: 2 },
			{ market_id: "dk", game_id: "s5", rank: 3 },
			// Both were ranked in Spain: the better position wins, list recompacted.
			{ market_id: "es", game_id: "s5", rank: 1 },
			{ market_id: "es", game_id: "x", rank: 2 },
		]);
		const revisions = await db
			.prepare("SELECT code, ranking_revision FROM markets ORDER BY code")
			.all<{ code: string; ranking_revision: number }>();
		expect(revisions.results).toEqual([
			{ code: "dk", ranking_revision: 1 },
			{ code: "es", ranking_revision: 2 },
		]);

		expect(
			await db.prepare("SELECT game_id FROM screencast_links WHERE id = 'sc'").first("game_id"),
		).toBe("s5");
		expect(
			await db.prepare("SELECT COUNT(*) AS n FROM providers WHERE id = 'alc'").first("n"),
		).toBe(0);
		expect(
			await db.prepare("SELECT COUNT(*) AS n FROM storage_orphans").first("n"),
		).toBe(0);
	});

	it("is a no-op on a database without the typo rows", async () => {
		const db = createTestD1({ before: MIGRATION });
		await applyFrom(db, MIGRATION);
		expect(await db.prepare("SELECT COUNT(*) AS n FROM providers").first("n")).toBe(0);
	});
});
