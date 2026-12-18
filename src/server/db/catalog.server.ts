import type {
	BrandInput,
	BrandUpdate,
	GameInput,
	GameUpdate,
	MarketInput,
	MarketUpdate,
	ProviderInput,
	ProviderUpdate,
	RankingInput,
} from "#/features/admin/schemas";
import type { GameCategory } from "#/features/games/categories";
import {
	iconUrlFor,
	type LibraryGame,
	type LibrarySnapshot,
} from "#/features/games/types";
import { normalizeName, slugify } from "#/lib/normalize";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import {
	cleanAliases,
	clearGuards,
	guard,
	isForeignKeyFailure,
	isGuardFailure,
	isUniqueFailure,
	newId,
	nowIso,
	parseAliases,
	unlessMissing,
} from "./util.server";

// ---------------------------------------------------------------------------
// Library snapshot (index, sidebar, availability indicators)

interface GameRow {
	id: string;
	slug: string;
	name: string;
	aliases: string;
	icon_key: string | null;
	provider_id: string;
	provider_slug: string;
	provider_name: string;
	category: GameCategory;
	assets: number;
	raw: number;
	edited: number;
	projects: number;
}

export async function getLibrarySnapshot(
	db: D1Database,
): Promise<LibrarySnapshot> {
	const [markets, providers, games, ranks] = await db.batch([
		db.prepare(
			"SELECT id, code, name FROM markets ORDER BY name COLLATE NOCASE, id",
		),
		db.prepare(
			"SELECT id, slug, name FROM providers ORDER BY name COLLATE NOCASE, id",
		),
		db.prepare(
			`SELECT g.id, g.slug, g.name, g.aliases, g.icon_key, g.provider_id, g.category,
				p.slug AS provider_slug, p.name AS provider_name,
				(SELECT COUNT(*) FROM assets a WHERE a.game_id = g.id) AS assets,
				(SELECT COUNT(*) FROM screencast_links s WHERE s.game_id = g.id AND s.kind = 'raw')
					+ (SELECT COUNT(*) FROM motion_files mf WHERE mf.game_id = g.id AND mf.kind = 'raw') AS raw,
				(SELECT COUNT(*) FROM screencast_links s WHERE s.game_id = g.id AND s.kind = 'edited')
					+ (SELECT COUNT(*) FROM motion_files mf WHERE mf.game_id = g.id AND mf.kind = 'edited') AS edited,
				(SELECT COUNT(*) FROM projects pr WHERE pr.game_id = g.id) AS projects
			FROM games g JOIN providers p ON p.id = g.provider_id
			WHERE g.archived_at IS NULL
			ORDER BY g.name COLLATE NOCASE, g.id`,
		),
		db.prepare(
			`SELECT mg.game_id, m.code, mg.rank FROM market_games mg
			JOIN markets m ON m.id = mg.market_id
			JOIN games g ON g.id = mg.game_id AND g.archived_at IS NULL`,
		),
	]);
	const rankMap = new Map<string, Record<string, number>>();
	for (const r of ranks.results as {
		game_id: string;
		code: string;
		rank: number;
	}[]) {
		const entry = rankMap.get(r.game_id) ?? {};
		entry[r.code] = r.rank;
		rankMap.set(r.game_id, entry);
	}
	return {
		markets: markets.results as LibrarySnapshot["markets"],
		providers: providers.results as LibrarySnapshot["providers"],
		games: (games.results as GameRow[]).map(
			(g): LibraryGame => ({
				id: g.id,
				slug: g.slug,
				name: g.name,
				aliases: parseAliases(g.aliases),
				providerId: g.provider_id,
				providerSlug: g.provider_slug,
				providerName: g.provider_name,
				iconUrl: iconUrlFor(g.id, g.icon_key),
				ranks: rankMap.get(g.id) ?? {},
				category: g.category,
				counts: {
					assets: g.assets,
					raw: g.raw,
					edited: g.edited,
					projects: g.projects,
				},
			}),
		),
	};
}

// ---------------------------------------------------------------------------
// Providers

export async function listProviders(db: D1Database) {
	const { results } = await db
		.prepare(
			`SELECT p.id, p.slug, p.name, p.aliases, p.revision, p.updated_at, p.updated_by,
				(SELECT COUNT(*) FROM games g WHERE g.provider_id = p.id) AS game_count
			FROM providers p ORDER BY p.name COLLATE NOCASE, p.id`,
		)
		.all<{
			id: string;
			slug: string;
			name: string;
			aliases: string;
			revision: number;
			updated_at: string;
			updated_by: string;
			game_count: number;
		}>();
	return results.map((r) => ({
		id: r.id,
		slug: r.slug,
		name: r.name,
		aliases: parseAliases(r.aliases),
		revision: r.revision,
		updatedAt: r.updated_at,
		updatedBy: r.updated_by,
		gameCount: r.game_count,
	}));
}

export async function createProvider(
	db: D1Database,
	input: ProviderInput,
	editor: string,
): Promise<Result<{ id: string }>> {
	const id = newId();
	const now = nowIso();
	const slug = await uniqueSlug(
		db,
		"providers",
		slugify(input.name) || "provider",
	);
	try {
		await db
			.prepare(
				`INSERT INTO providers (id, slug, name, normalized_name, aliases, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				slug,
				input.name.trim(),
				normalizeName(input.name),
				cleanAliases(input.aliases ?? []),
				now,
				now,
				editor,
			)
			.run();
	} catch (error) {
		if (isUniqueFailure(error))
			return fail("duplicate", "A provider with this name already exists.");
		throw error;
	}
	return ok({ id });
}

export async function updateProvider(
	db: D1Database,
	input: ProviderUpdate,
	editor: string,
): Promise<Result> {
	try {
		const res = await db
			.prepare(
				`UPDATE providers SET name = ?, normalized_name = ?, aliases = ?, revision = revision + 1,
					updated_at = ?, updated_by = ?
				WHERE id = ? AND revision = ?`,
			)
			.bind(
				input.name.trim(),
				normalizeName(input.name),
				cleanAliases(input.aliases ?? []),
				nowIso(),
				editor,
				input.id,
				input.revision,
			)
			.run();
		if (res.meta.changes === 0) return fail("conflict", CONFLICT_MESSAGE);
	} catch (error) {
		if (isUniqueFailure(error))
			return fail("duplicate", "A provider with this name already exists.");
		throw error;
	}
	return ok();
}

export async function deleteProvider(
	db: D1Database,
	id: string,
): Promise<Result> {
	const { results } = await db
		.prepare(
			"SELECT name FROM games WHERE provider_id = ? ORDER BY name COLLATE NOCASE",
		)
		.bind(id)
		.all<{ name: string }>();
	if (results.length > 0) {
		return fail(
			"in_use",
			"This provider is used by games. Reassign or archive them first.",
			results.map((r) => r.name),
		);
	}
	await db.prepare("DELETE FROM providers WHERE id = ?").bind(id).run();
	return ok();
}

// ---------------------------------------------------------------------------
// Markets

export async function listMarkets(db: D1Database) {
	const { results } = await db
		.prepare(
			`SELECT m.id, m.code, m.name, m.revision, m.ranking_revision,
				(SELECT COUNT(*) FROM market_games mg WHERE mg.market_id = m.id) AS ranked_count,
				(SELECT COUNT(*) FROM project_markets pm WHERE pm.market_id = m.id) AS project_count
			FROM markets m ORDER BY m.name COLLATE NOCASE, m.id`,
		)
		.all<{
			id: string;
			code: string;
			name: string;
			revision: number;
			ranking_revision: number;
			ranked_count: number;
			project_count: number;
		}>();
	return results.map((r) => ({
		id: r.id,
		code: r.code,
		name: r.name,
		revision: r.revision,
		rankingRevision: r.ranking_revision,
		rankedCount: r.ranked_count,
		projectCount: r.project_count,
	}));
}

export async function createMarket(
	db: D1Database,
	input: MarketInput,
	editor: string,
): Promise<Result<{ id: string }>> {
	const id = newId();
	const now = nowIso();
	try {
		await db
			.prepare(
				`INSERT INTO markets (id, code, name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)`,
			)
			.bind(id, input.code, input.name.trim(), now, now, editor)
			.run();
	} catch (error) {
		if (isUniqueFailure(error))
			return fail("duplicate", "A market with this code already exists.");
		throw error;
	}
	return ok({ id });
}

export async function updateMarket(
	db: D1Database,
	input: MarketUpdate,
	editor: string,
): Promise<Result> {
	try {
		const res = await db
			.prepare(
				`UPDATE markets SET code = ?, name = ?, revision = revision + 1, updated_at = ?, updated_by = ?
				WHERE id = ? AND revision = ?`,
			)
			.bind(
				input.code,
				input.name.trim(),
				nowIso(),
				editor,
				input.id,
				input.revision,
			)
			.run();
		if (res.meta.changes === 0) return fail("conflict", CONFLICT_MESSAGE);
	} catch (error) {
		if (isUniqueFailure(error))
			return fail("duplicate", "A market with this code already exists.");
		throw error;
	}
	return ok();
}

export async function deleteMarket(
	db: D1Database,
	id: string,
): Promise<Result> {
	const [ranked, projects, compliance] = await db.batch([
		db
			.prepare(
				`SELECT g.name FROM market_games mg JOIN games g ON g.id = mg.game_id
				WHERE mg.market_id = ? ORDER BY mg.rank`,
			)
			.bind(id),
		db
			.prepare(
				`SELECT g.name AS game, b.name AS brand FROM project_markets pm
				JOIN projects p ON p.id = pm.project_id
				JOIN games g ON g.id = p.game_id JOIN brands b ON b.id = p.brand_id
				WHERE pm.market_id = ?`,
			)
			.bind(id),
		db
			.prepare(
				`SELECT 'Disclaimer: ' || upper(channel) || ' v' || version AS item FROM disclaimers WHERE market_id = ?1
				UNION ALL SELECT 'Licence badge: ' || display_label FROM compliance_files WHERE market_id = ?1
				UNION ALL SELECT 'Ad campaign: ' || g.name FROM campaigns c JOIN games g ON g.id = c.game_id WHERE c.market_id = ?1`,
			)
			.bind(id),
	]);
	// PGM's own disclaimers (0046), when that table exists.
	const pgm = await unlessMissing(
		async () =>
			(
				await db
					.prepare(
						"SELECT 'Disclaimer: PGM v' || version AS item FROM pgm_disclaimers WHERE market_id = ?",
					)
					.bind(id)
					.all<{ item: string }>()
			).results,
	);
	// Offers and brands' own disclaimers (0057), when those tables exist.
	const offers = await unlessMissing(
		async () =>
			(
				await db
					.prepare(
						`SELECT 'Welcome offer: ' || o.product || coalesce(' · ' || b.name, '') AS item
						FROM market_offers o LEFT JOIN brands b ON b.id = o.brand_id WHERE o.market_id = ?1
						UNION ALL SELECT 'Brand disclaimer: ' || b.name || ' ' || upper(d.channel)
						FROM brand_disclaimers d JOIN brands b ON b.id = d.brand_id WHERE d.market_id = ?1`,
					)
					.bind(id)
					.all<{ item: string }>()
			).results,
	);
	const details = [
		...(ranked.results as { name: string }[]).map((r) => `Ranked: ${r.name}`),
		...(projects.results as { game: string; brand: string }[]).map(
			(r) => `Project: ${r.game} · ${r.brand}`,
		),
		...(compliance.results as { item: string }[]).map((r) => r.item),
		...pgm.map((r) => r.item),
		...offers.map((r) => r.item),
	];
	if (details.length > 0) {
		return fail(
			"in_use",
			"This market has ranked games, projects or compliance records. Clear its top list and reassign those first.",
			details,
		);
	}
	await db.prepare("DELETE FROM markets WHERE id = ?").bind(id).run();
	return ok();
}

// ---------------------------------------------------------------------------
// Brands

export async function listBrands(db: D1Database) {
	const { results } = await db
		.prepare(
			`SELECT b.id, b.name, b.archived_at, b.revision,
				(SELECT COUNT(*) FROM projects p WHERE p.brand_id = b.id) AS project_count,
				(SELECT json_group_array(bm.market_id) FROM brand_markets bm WHERE bm.brand_id = b.id) AS market_ids
			FROM brands b ORDER BY b.name COLLATE NOCASE, b.id`,
		)
		.all<{
			id: string;
			name: string;
			archived_at: string | null;
			revision: number;
			project_count: number;
			market_ids: string | null;
		}>();
	return results.map((r) => ({
		id: r.id,
		name: r.name,
		archived: r.archived_at !== null,
		revision: r.revision,
		projectCount: r.project_count,
		/** The markets the brand runs in. */
		marketIds: JSON.parse(r.market_ids ?? "[]") as string[],
	}));
}

export async function createBrand(
	db: D1Database,
	input: BrandInput,
	editor: string,
): Promise<Result<{ id: string }>> {
	const id = newId();
	const now = nowIso();
	try {
		await db.batch([
			db
				.prepare(
					`INSERT INTO brands (id, name, normalized_name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					id,
					input.name.trim(),
					normalizeName(input.name),
					now,
					now,
					editor,
				),
			...brandMarketWrites(db, id, input.marketIds),
		]);
	} catch (error) {
		if (isUniqueFailure(error))
			return fail("duplicate", "A brand with this name already exists.");
		throw error;
	}
	return ok({ id });
}

export async function updateBrand(
	db: D1Database,
	input: BrandUpdate,
	editor: string,
): Promise<Result> {
	const now = nowIso();
	try {
		// All or nothing: the brand still at the revision the person saw.
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM brands WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE brands SET name = ?, normalized_name = ?,
					archived_at = CASE WHEN ? THEN COALESCE(archived_at, ?) ELSE NULL END,
					revision = revision + 1, updated_at = ?, updated_by = ?
				WHERE id = ?`,
				)
				.bind(
					input.name.trim(),
					normalizeName(input.name),
					input.archived ? 1 : 0,
					now,
					now,
					editor,
					input.id,
				),
			// Only when the save carried them.
			...brandMarketWrites(db, input.id, input.marketIds),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		if (isUniqueFailure(error))
			return fail("duplicate", "A brand with this name already exists.");
		throw error;
	}
	return ok();
}

/** Replaces a brand's markets with these (markets that exist only). */
function brandMarketWrites(
	db: D1Database,
	brandId: string,
	marketIds: string[] | undefined,
) {
	if (!marketIds) return [];
	return [
		db.prepare("DELETE FROM brand_markets WHERE brand_id = ?").bind(brandId),
		...[...new Set(marketIds)].map((marketId) =>
			db
				.prepare(
					"INSERT INTO brand_markets (brand_id, market_id) SELECT ?, id FROM markets WHERE id = ?",
				)
				.bind(brandId, marketId),
		),
	];
}

export async function deleteBrand(db: D1Database, id: string): Promise<Result> {
	const [projects, kit] = await db.batch([
		db
			.prepare(
				`SELECT g.name AS game FROM projects p JOIN games g ON g.id = p.game_id WHERE p.brand_id = ?`,
			)
			.bind(id),
		db
			.prepare(
				`SELECT (SELECT COUNT(*) FROM brand_files WHERE brand_id = ?1)
					+ (SELECT COUNT(*) FROM text_styles WHERE brand_id = ?1)
					+ (SELECT COUNT(*) FROM campaigns WHERE brand_id = ?1) AS n`,
			)
			.bind(id),
	]);
	const details = (projects.results as { game: string }[]).map(
		(r) => `Project: ${r.game}`,
	);
	const [own] = await unlessMissing(
		async () =>
			(
				await db
					.prepare(
						`SELECT (SELECT COUNT(*) FROM market_offers WHERE brand_id = ?1)
							+ (SELECT COUNT(*) FROM brand_disclaimers WHERE brand_id = ?1) AS n`,
					)
					.bind(id)
					.all<{ n: number }>()
			).results,
	);
	if (own?.n) details.push(`Offers and disclaimers of its own: ${own.n}`);
	const kitItems = (kit.results as { n: number }[])[0]?.n ?? 0;
	if (kitItems > 0)
		details.push(`Brand kit and ad campaigns: ${kitItems} items`);
	if (details.length > 0) {
		return fail(
			"in_use",
			"This brand is used by projects or has a brand kit. Archive it instead, or remove those first.",
			details,
		);
	}
	await db.prepare("DELETE FROM brands WHERE id = ?").bind(id).run();
	return ok();
}

// ---------------------------------------------------------------------------
// Games

async function uniqueSlug(
	db: D1Database,
	table: "games" | "providers",
	base: string,
	excludeId?: string,
): Promise<string> {
	const { results } = await db
		.prepare(
			`SELECT slug FROM ${table} WHERE (slug = ? OR slug LIKE ?) AND id IS NOT ?`,
		)
		.bind(base, `${base}-%`, excludeId ?? null)
		.all<{ slug: string }>();
	const taken = new Set(results.map((r) => r.slug));
	if (!taken.has(base)) return base;
	for (let i = 2; ; i++) {
		const candidate = `${base}-${i}`;
		if (!taken.has(candidate)) return candidate;
	}
}

export async function createGame(
	db: D1Database,
	input: GameInput,
	editor: string,
): Promise<Result<{ id: string; slug: string }>> {
	const id = newId();
	const now = nowIso();
	const slug =
		input.slug ||
		(await uniqueSlug(db, "games", slugify(input.name) || "game"));
	try {
		await db
			.prepare(
				`INSERT INTO games (id, slug, name, provider_id, category, aliases, provider_url, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				slug,
				input.name.trim(),
				input.providerId,
				input.category ?? "slot",
				cleanAliases(input.aliases ?? []),
				input.providerUrl || null,
				now,
				now,
				editor,
			)
			.run();
	} catch (error) {
		if (isUniqueFailure(error))
			return fail("duplicate", "Another game already uses this URL slug.");
		if (isForeignKeyFailure(error))
			return fail("validation", "Choose an existing provider.");
		throw error;
	}
	return ok({ id, slug });
}

export async function updateGame(
	db: D1Database,
	input: GameUpdate,
	editor: string,
): Promise<Result<{ slug: string }>> {
	try {
		const res = await db
			.prepare(
				`UPDATE games SET name = ?, slug = ?, provider_id = ?, category = ?, aliases = ?, provider_url = ?, revision = revision + 1,
					updated_at = ?, updated_by = ?
				WHERE id = ? AND revision = ?`,
			)
			.bind(
				input.name.trim(),
				input.slug,
				input.providerId,
				input.category,
				cleanAliases(input.aliases ?? []),
				input.providerUrl || null,
				nowIso(),
				editor,
				input.id,
				input.revision,
			)
			.run();
		if (res.meta.changes === 0) return fail("conflict", CONFLICT_MESSAGE);
	} catch (error) {
		if (isUniqueFailure(error))
			return fail("duplicate", "Another game already uses this URL slug.");
		if (isForeignKeyFailure(error))
			return fail("validation", "Choose an existing provider.");
		throw error;
	}
	return ok({ slug: input.slug });
}

export async function listGamesForAdmin(db: D1Database) {
	const { results } = await db
		.prepare(
			`SELECT g.id, g.slug, g.name, g.icon_key, g.archived_at, g.updated_at, g.updated_by, g.category,
				p.name AS provider_name,
				(SELECT COUNT(*) FROM assets a WHERE a.game_id = g.id) AS assets,
				(SELECT COUNT(*) FROM screencast_links s WHERE s.game_id = g.id AND s.kind = 'raw')
					+ (SELECT COUNT(*) FROM motion_files mf WHERE mf.game_id = g.id AND mf.kind = 'raw') AS raw,
				(SELECT COUNT(*) FROM screencast_links s WHERE s.game_id = g.id AND s.kind = 'edited')
					+ (SELECT COUNT(*) FROM motion_files mf WHERE mf.game_id = g.id AND mf.kind = 'edited') AS edited,
				(SELECT COUNT(*) FROM projects pr WHERE pr.game_id = g.id) AS projects
			FROM games g JOIN providers p ON p.id = g.provider_id
			ORDER BY g.archived_at IS NOT NULL, g.name COLLATE NOCASE, g.id`,
		)
		.all<{
			id: string;
			slug: string;
			name: string;
			icon_key: string | null;
			archived_at: string | null;
			category: GameCategory;
			updated_at: string;
			updated_by: string;
			provider_name: string;
			assets: number;
			raw: number;
			edited: number;
			projects: number;
		}>();
	return results.map((r) => ({
		id: r.id,
		slug: r.slug,
		name: r.name,
		iconUrl: iconUrlFor(r.id, r.icon_key),
		archived: r.archived_at !== null,
		category: r.category,
		updatedAt: r.updated_at,
		updatedBy: r.updated_by,
		providerName: r.provider_name,
		counts: {
			assets: r.assets,
			raw: r.raw,
			edited: r.edited,
			projects: r.projects,
		},
	}));
}

/**
 * Archive keeps all related content but removes the game from browsing,
 * search and every market top list. Affected lists are recompacted in the
 * same transaction, guarded by each list's revision.
 */
export async function archiveGame(
	db: D1Database,
	gameId: string,
	editor: string,
): Promise<Result> {
	const { results } = await db
		.prepare(
			`SELECT m.id AS market_id, m.ranking_revision, mg.game_id FROM markets m
			JOIN market_games mg ON mg.market_id = m.id
			WHERE m.id IN (SELECT market_id FROM market_games WHERE game_id = ?)
			ORDER BY m.id, mg.rank`,
		)
		.bind(gameId)
		.all<{ market_id: string; ranking_revision: number; game_id: string }>();
	const lists = new Map<string, { revision: number; gameIds: string[] }>();
	for (const r of results) {
		const list = lists.get(r.market_id) ?? {
			revision: r.ranking_revision,
			gameIds: [],
		};
		if (r.game_id !== gameId) list.gameIds.push(r.game_id);
		lists.set(r.market_id, list);
	}
	const now = nowIso();
	const statements: D1PreparedStatement[] = [];
	for (const [marketId, list] of lists) {
		statements.push(
			guard(
				db,
				"EXISTS (SELECT 1 FROM markets WHERE id = ? AND ranking_revision = ?)",
				marketId,
				list.revision,
			),
			...rankingWrites(db, marketId, list.gameIds, now, editor),
		);
	}
	statements.push(
		db
			.prepare(
				`UPDATE games SET archived_at = COALESCE(archived_at, ?), revision = revision + 1,
					updated_at = ?, updated_by = ? WHERE id = ?`,
			)
			.bind(now, now, editor, gameId),
		clearGuards(db),
	);
	try {
		await db.batch(statements);
	} catch (error) {
		if (isGuardFailure(error))
			return fail(
				"conflict",
				"A market list changed while archiving. Try again.",
			);
		throw error;
	}
	return ok();
}

export async function restoreGame(
	db: D1Database,
	gameId: string,
	editor: string,
): Promise<Result> {
	const now = nowIso();
	await db
		.prepare(
			`UPDATE games SET archived_at = NULL, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
		)
		.bind(now, editor, gameId)
		.run();
	return ok();
}

// ---------------------------------------------------------------------------
// Market rankings

export async function getMarketRanking(db: D1Database, marketId: string) {
	const [market, entries] = await db.batch([
		db
			.prepare(
				"SELECT id, code, name, ranking_revision FROM markets WHERE id = ?",
			)
			.bind(marketId),
		db
			.prepare(
				`SELECT mg.game_id, mg.rank, g.name, g.icon_key, p.name AS provider_name
				FROM market_games mg JOIN games g ON g.id = mg.game_id
				JOIN providers p ON p.id = g.provider_id
				WHERE mg.market_id = ? ORDER BY mg.rank`,
			)
			.bind(marketId),
	]);
	const m = market.results[0] as
		| { id: string; code: string; name: string; ranking_revision: number }
		| undefined;
	if (!m) return null;
	return {
		market: { id: m.id, code: m.code, name: m.name },
		revision: m.ranking_revision,
		entries: (
			entries.results as {
				game_id: string;
				rank: number;
				name: string;
				icon_key: string | null;
				provider_name: string;
			}[]
		).map((e) => ({
			gameId: e.game_id,
			rank: e.rank,
			name: e.name,
			providerName: e.provider_name,
			iconUrl: iconUrlFor(e.game_id, e.icon_key),
		})),
	};
}

function rankingWrites(
	db: D1Database,
	marketId: string,
	gameIds: readonly string[],
	now: string,
	editor: string,
) {
	// Delete-then-insert inside one transaction cannot collide on the
	// (market_id, rank) unique index, and ranks are contiguous by construction.
	return [
		db.prepare("DELETE FROM market_games WHERE market_id = ?").bind(marketId),
		...gameIds.map((gameId, index) =>
			db
				.prepare(
					"INSERT INTO market_games (market_id, game_id, rank) VALUES (?, ?, ?)",
				)
				.bind(marketId, gameId, index + 1),
		),
		db
			.prepare(
				`UPDATE markets SET ranking_revision = ranking_revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
			)
			.bind(now, editor, marketId),
	];
}

export async function saveMarketRanking(
	db: D1Database,
	input: RankingInput,
	editor: string,
): Promise<Result<{ revision: number }>> {
	if (new Set(input.gameIds).size !== input.gameIds.length) {
		return fail("validation", "A game can appear only once in a market list.");
	}
	const statements: D1PreparedStatement[] = [
		guard(
			db,
			"EXISTS (SELECT 1 FROM markets WHERE id = ? AND ranking_revision = ?)",
			input.marketId,
			input.revision,
		),
	];
	statements.push(
		...rankingWrites(db, input.marketId, input.gameIds, nowIso(), editor),
		// Unknown games fail the foreign key; archived games fail this guard.
		guard(
			db,
			`NOT EXISTS (SELECT 1 FROM market_games mg JOIN games g ON g.id = mg.game_id
				WHERE mg.market_id = ? AND g.archived_at IS NOT NULL)`,
			input.marketId,
		),
		clearGuards(db),
	);

	// Distinguish stale revisions from invalid game lists for a clear message.
	const current = await db
		.prepare("SELECT ranking_revision FROM markets WHERE id = ?")
		.bind(input.marketId)
		.first<number>("ranking_revision");
	if (current === null) return fail("not_found", "Market not found.");
	try {
		await db.batch(statements);
	} catch (error) {
		if (isForeignKeyFailure(error)) {
			return fail(
				"validation",
				"The list contains a game that no longer exists. Reload and try again.",
			);
		}
		if (isGuardFailure(error)) {
			const latest = await db
				.prepare("SELECT ranking_revision FROM markets WHERE id = ?")
				.bind(input.marketId)
				.first<number>("ranking_revision");
			if (latest !== input.revision) return fail("conflict", CONFLICT_MESSAGE);
			return fail(
				"validation",
				"The list contains a missing or archived game. Reload and try again.",
			);
		}
		throw error;
	}
	return ok({ revision: input.revision + 1 });
}
