import { describableAssetSql } from "#/features/assets/package-files";
import {
	type AssetDescription,
	assetDescription,
	type BackfillGame,
	categoryFor,
	type DescriptionSource,
	type DescriptionView,
	describeIssues,
	descriptionProblems,
	gameProfile,
	type ProfileView,
} from "#/features/manifest/describe";
import type { GameFacts } from "#/features/manifest/game-facts";
import {
	type ManifestBody,
	type ManifestMotion,
	manifestBody,
	manifestMotion,
	manifestProblems,
} from "#/features/manifest/schema";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import {
	clearGuards,
	guard,
	isGuardFailure,
	isUniqueFailure,
	newId,
	nowIso,
} from "./util.server";

/**
 * Asset descriptions and game profiles: the manifest, kept per asset. The
 * approved game manifest that campaigns read is assembled from them (plus
 * the motion timings and gaps the previous approved version holds) and
 * written as a new approved version whenever it changes, so scripts keep
 * pointing at the exact version they were written against.
 */

export interface DescriptionRow {
	asset_id: string;
	body: string;
	source: DescriptionSource;
	model: string | null;
	revision: number;
	updated_at: string;
	updated_by: string;
}

function parseDescription(body: string | null): AssetDescription | null {
	if (!body) return null;
	const parsed = assetDescription.safeParse(JSON.parse(body));
	return parsed.success ? parsed.data : null;
}

export function toDescriptionView(r: {
	description_body: string | null;
	description_source: DescriptionSource | null;
	description_revision: number | null;
	description_updated_at: string | null;
	description_updated_by: string | null;
}): DescriptionView | null {
	const description = parseDescription(r.description_body);
	if (!description || !r.description_source) return null;
	return {
		description,
		source: r.description_source,
		revision: r.description_revision ?? 1,
		updatedAt: r.description_updated_at ?? "",
		updatedBy: r.description_updated_by ?? "",
	};
}

/** Columns to join onto an assets query as `d` for `toDescriptionView`. */
export const DESCRIPTION_COLUMNS = `d.body AS description_body, d.source AS description_source,
	d.revision AS description_revision, d.updated_at AS description_updated_at,
	d.updated_by AS description_updated_by`;

export async function getProfile(
	db: D1Database,
	gameId: string,
): Promise<ProfileView | null> {
	const row = await db
		.prepare("SELECT * FROM game_profiles WHERE game_id = ?")
		.bind(gameId)
		.first<{
			body: string;
			source: DescriptionSource;
			revision: number;
			updated_at: string;
			updated_by: string;
		}>();
	if (!row) return null;
	const parsed = gameProfile.safeParse(JSON.parse(row.body));
	if (!parsed.success) return null;
	return {
		profile: parsed.data,
		source: row.source,
		revision: row.revision,
		updatedAt: row.updated_at,
		updatedBy: row.updated_by,
	};
}

interface GameRow {
	id: string;
	slug: string;
	name: string;
	provider: string;
}

export async function getDescribeGame(db: D1Database, gameId: string) {
	return db
		.prepare(
			"SELECT g.id, g.slug, g.name, p.name AS provider FROM games g JOIN providers p ON p.id = g.provider_id WHERE g.id = ?",
		)
		.bind(gameId)
		.first<GameRow>();
}

/** One asset with what the describer needs to fetch and name it. */
export async function getDescribeAsset(db: D1Database, assetId: string) {
	return db
		.prepare(
			`SELECT a.id, a.game_id, a.object_key, a.mime_type, a.preview_key, a.preview_mime_type,
				a.original_filename, a.width, a.height, d.asset_id IS NOT NULL AS described
			FROM assets a LEFT JOIN asset_descriptions d ON d.asset_id = a.id WHERE a.id = ?`,
		)
		.bind(assetId)
		.first<{
			id: string;
			game_id: string;
			object_key: string;
			mime_type: string;
			preview_key: string | null;
			preview_mime_type: string | null;
			original_filename: string;
			width: number | null;
			height: number | null;
			described: number;
		}>();
}

/** The game's described assets, for the model's context and the profile. */
export async function describedAssets(db: D1Database, gameId: string) {
	const { results } = await db
		.prepare(
			`SELECT a.id, a.original_filename, a.mime_type, a.object_key, a.preview_key, a.preview_mime_type,
				a.byte_size, d.body
			FROM asset_descriptions d JOIN assets a ON a.id = d.asset_id
			WHERE d.game_id = ? ORDER BY a.category, a.display_order, a.id`,
		)
		.bind(gameId)
		.all<{
			id: string;
			original_filename: string;
			mime_type: string;
			object_key: string;
			preview_key: string | null;
			preview_mime_type: string | null;
			byte_size: number;
			body: string;
		}>();
	return results.flatMap((r) => {
		const description = parseDescription(r.body);
		return description ? [{ ...r, description }] : [];
	});
}

export interface DescriptionInput {
	assetId: string;
	label?: string;
	description: unknown;
	source: DescriptionSource;
	model?: string | null;
	revision?: number | null;
}

/**
 * Saves descriptions for assets of one game in one batch, keeping each
 * asset's label and old upload category in step. An item with a revision
 * must still be at that revision.
 */
export async function saveDescriptions(
	db: D1Database,
	gameId: string,
	items: DescriptionInput[],
	editor: string,
): Promise<Result<{ saved: number }>> {
	const ids = items.map((i) => i.assetId);
	if (new Set(ids).size !== ids.length)
		return fail("validation", "An asset appears twice.");
	const { results: owned } = await db
		.prepare(
			"SELECT id FROM assets WHERE game_id = ? AND id IN (SELECT value FROM json_each(?))",
		)
		.bind(gameId, JSON.stringify(ids))
		.all<{ id: string }>();
	if (owned.length !== ids.length)
		return fail("not_found", "Some of these files are no longer in this game.");
	const clean: (DescriptionInput & { body: AssetDescription })[] = [];
	for (const item of items) {
		const parsed = assetDescription.safeParse(item.description);
		if (!parsed.success)
			return fail(
				"validation",
				`Check the description of ${item.label ?? "a file"}.`,
				describeIssues(parsed.error),
			);
		const problems = descriptionProblems(parsed.data);
		if (problems.length > 0)
			return fail("validation", `${item.label ?? "A file"}: ${problems[0]}`);
		clean.push({ ...item, body: parsed.data });
	}
	const now = nowIso();
	const statements: D1PreparedStatement[] = [];
	for (const item of clean) {
		if (item.revision)
			statements.push(
				guard(
					db,
					"EXISTS (SELECT 1 FROM asset_descriptions WHERE asset_id = ? AND revision = ?)",
					item.assetId,
					item.revision,
				),
			);
		statements.push(
			db
				.prepare(
					`INSERT INTO asset_descriptions (asset_id, game_id, body, source, model, created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (asset_id) DO UPDATE SET body = excluded.body, source = excluded.source,
						model = excluded.model, revision = revision + 1, updated_at = excluded.updated_at,
						updated_by = excluded.updated_by`,
				)
				.bind(
					item.assetId,
					gameId,
					JSON.stringify(item.body),
					item.source,
					item.model ?? null,
					now,
					now,
					editor,
				),
			db
				.prepare(
					`UPDATE assets SET display_label = COALESCE(?, display_label), category = ?,
						revision = revision + 1, updated_at = ?, updated_by = ?
					WHERE id = ? AND (category <> ? OR display_label <> COALESCE(?, display_label))`,
				)
				.bind(
					item.label?.trim() || null,
					categoryFor(item.body.role),
					now,
					editor,
					item.assetId,
					categoryFor(item.body.role),
					item.label?.trim() || null,
				),
		);
	}
	try {
		await db.batch([...statements, clearGuards(db)]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok({ saved: clean.length });
}

export async function saveProfile(
	db: D1Database,
	input: {
		gameId: string;
		revision: number | null;
		profile: unknown;
		source: DescriptionSource;
		model?: string | null;
	},
	editor: string,
): Promise<Result> {
	const parsed = gameProfile.safeParse(input.profile);
	if (!parsed.success)
		return fail(
			"validation",
			"Check the game profile.",
			describeIssues(parsed.error),
		);
	const now = nowIso();
	try {
		await db.batch([
			input.revision === null
				? guard(
						db,
						"NOT EXISTS (SELECT 1 FROM game_profiles WHERE game_id = ?)",
						input.gameId,
					)
				: guard(
						db,
						"EXISTS (SELECT 1 FROM game_profiles WHERE game_id = ? AND revision = ?)",
						input.gameId,
						input.revision,
					),
			db
				.prepare(
					`INSERT INTO game_profiles (game_id, body, source, model, created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (game_id) DO UPDATE SET body = excluded.body, source = excluded.source,
						model = excluded.model, revision = revision + 1, updated_at = excluded.updated_at,
						updated_by = excluded.updated_by`,
				)
				.bind(
					input.gameId,
					JSON.stringify(parsed.data),
					input.source,
					input.model ?? null,
					now,
					now,
					editor,
				),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

// Assembly --------------------------------------------------------------------

async function approvedRow(db: D1Database, gameId: string) {
	const row = await db
		.prepare(
			"SELECT id, body FROM game_manifests WHERE game_id = ? AND status = 'approved'",
		)
		.bind(gameId)
		.first<{ id: string; body: string }>();
	if (!row) return null;
	const parsed = manifestBody.safeParse(JSON.parse(row.body));
	return {
		id: row.id,
		raw: row.body,
		body: parsed.success ? parsed.data : null,
	};
}

/**
 * The game's manifest built from its profile and asset descriptions. Motion
 * timings and gaps carry over from the approved version. Null without a
 * profile, since the manifest needs its game section.
 */
export async function assembleManifest(
	db: D1Database,
	gameId: string,
): Promise<ManifestBody | null> {
	const game = await db
		.prepare("SELECT slug FROM games WHERE id = ?")
		.bind(gameId)
		.first<{ slug: string }>();
	if (!game) return null;
	const profile = await getProfile(db, gameId);
	if (!profile) return null;
	const [described, motionFiles, motionDescribed] = await db.batch([
		db
			.prepare(
				`SELECT a.id, a.original_filename, d.body FROM asset_descriptions d
				JOIN assets a ON a.id = d.asset_id
				WHERE a.game_id = ? ORDER BY a.category, a.display_order, a.created_at, a.id`,
			)
			.bind(gameId),
		db.prepare("SELECT id FROM motion_files WHERE game_id = ?").bind(gameId),
		db
			.prepare(
				`SELECT d.motion_file_id, d.body FROM motion_descriptions d
				JOIN motion_files f ON f.id = d.motion_file_id
				WHERE d.game_id = ? ORDER BY f.kind, f.display_order, f.created_at, f.id`,
			)
			.bind(gameId),
	]);
	const previous = (await approvedRow(db, gameId))?.body ?? null;
	const order = new Map(previous?.assets.map((a, i) => [a.assetId, i]) ?? []);
	const assets = (
		described.results as {
			id: string;
			original_filename: string;
			body: string;
		}[]
	)
		.flatMap((r) => {
			const d = parseDescription(r.body);
			return d ? [{ assetId: r.id, file: r.original_filename, ...d }] : [];
		})
		.map((a, i) => ({ a, key: order.get(a.assetId) ?? order.size + i }))
		.sort((x, y) => x.key - y.key)
		.map(({ a }) => a);
	const motionIds = new Set(
		(motionFiles.results as { id: string }[]).map((m) => m.id),
	);
	// Each video's own entry; the previous manifest's for any without one.
	const own = new Map<string, ManifestMotion>();
	for (const r of motionDescribed.results as {
		motion_file_id: string;
		body: string;
	}[]) {
		const parsed = manifestMotion.safeParse(JSON.parse(r.body));
		if (parsed.success && motionIds.has(r.motion_file_id))
			own.set(r.motion_file_id, parsed.data);
	}
	// The previous manifest's order first (its entry where a video has no
	// own one), then newly described videos.
	const motion: ManifestMotion[] = [];
	for (const m of previous?.motion ?? []) {
		if (!motionIds.has(m.motionFileId)) continue;
		const mine = own.get(m.motionFileId);
		// A crop set on the manifest page stays when the video's own
		// description has none.
		motion.push(
			mine ? (mine.crop || !m.crop ? mine : { ...mine, crop: m.crop }) : m,
		);
		own.delete(m.motionFileId);
	}
	motion.push(...own.values());
	return {
		schema: 1,
		game: { slug: game.slug, ...profile.profile },
		assets,
		motion,
		gaps: previous?.gaps ?? [],
	};
}

/**
 * Writes the assembled manifest as the new approved version when it differs
 * from the current one, retiring the old. Returns the new version number, or
 * null when nothing changed or the game has no profile yet.
 */
export async function materializeManifest(
	db: D1Database,
	gameId: string,
	editor: string,
): Promise<Result<{ version: number | null }>> {
	for (let attempt = 0; attempt < 3; attempt++) {
		const assembled = await assembleManifest(db, gameId);
		if (!assembled) return ok({ version: null });
		const parsed = manifestBody.safeParse(assembled);
		if (!parsed.success)
			return fail(
				"validation",
				"The assembled manifest doesn't match the schema.",
				describeIssues(parsed.error),
			);
		const current = await approvedRow(db, gameId);
		const body = JSON.stringify(parsed.data);
		if (current && current.raw === body) return ok({ version: null });
		if (current?.body && JSON.stringify(current.body) === body)
			return ok({ version: null });
		const files = await db.batch<{ id: string; original_filename: string }>([
			db
				.prepare("SELECT id, original_filename FROM assets WHERE game_id = ?")
				.bind(gameId),
			db
				.prepare(
					"SELECT id, original_filename FROM motion_files WHERE game_id = ?",
				)
				.bind(gameId),
		]);
		const toMap = (rows: { id: string; original_filename: string }[]) =>
			new Map(rows.map((r) => [r.id, { filename: r.original_filename }]));
		const problems = manifestProblems(parsed.data, {
			slug: parsed.data.game.slug,
			assets: toMap(files[0].results),
			motion: toMap(files[1].results),
		});
		if (problems.length > 0)
			return fail(
				"validation",
				"The assembled manifest doesn't match this game's files.",
				problems.slice(0, 10),
			);
		const id = newId();
		const now = nowIso();
		try {
			await db.batch([
				// Nobody approved another version since we read it.
				current
					? guard(
							db,
							"EXISTS (SELECT 1 FROM game_manifests WHERE id = ? AND status = 'approved')",
							current.id,
						)
					: guard(
							db,
							"NOT EXISTS (SELECT 1 FROM game_manifests WHERE game_id = ? AND status = 'approved')",
							gameId,
						),
				db
					.prepare(
						`UPDATE game_manifests SET status = 'retired', revision = revision + 1, updated_at = ?, updated_by = ?
						WHERE game_id = ? AND status = 'approved'`,
					)
					.bind(now, editor, gameId),
				db
					.prepare(
						`INSERT INTO game_manifests (id, game_id, version, status, body, source, approved_by, approved_at,
							created_at, updated_at, updated_by)
						VALUES (?, ?, (SELECT COALESCE(MAX(version), 0) + 1 FROM game_manifests WHERE game_id = ?),
							'approved', ?, 'assets', ?, ?, ?, ?, ?)`,
					)
					.bind(id, gameId, gameId, body, editor, now, now, now, editor),
				clearGuards(db),
			]);
		} catch (error) {
			if (isGuardFailure(error) || isUniqueFailure(error)) continue;
			throw error;
		}
		const version = await db
			.prepare("SELECT version FROM game_manifests WHERE id = ?")
			.bind(id)
			.first<number>("version");
		return ok({ version });
	}
	return fail("conflict", CONFLICT_MESSAGE);
}

/**
 * Rebuilds the manifests that no longer match their game's files, a few
 * games per run: one that names a file that is gone, is older than a
 * description or the profile, or is missing although the game has a profile
 * and described files. The app rebuilds as it writes; this catches writes
 * made outside it (scripts/import-game-package.mjs). A rebuild that changes
 * nothing marks the manifest as checked, so it isn't picked again.
 */
export async function rebuildStaleManifests(
	db: D1Database,
	limit = 10,
): Promise<{ gameId: string; ok: boolean; message?: string }[]> {
	const { results } = await db
		.prepare(
			`SELECT gm.game_id FROM game_manifests gm
			WHERE gm.status = 'approved' AND (
				EXISTS (SELECT 1 FROM asset_descriptions d WHERE d.game_id = gm.game_id AND d.updated_at > gm.updated_at)
				OR EXISTS (SELECT 1 FROM game_profiles p WHERE p.game_id = gm.game_id AND p.updated_at > gm.updated_at)
				OR EXISTS (SELECT 1 FROM json_each(gm.body, '$.assets') j
					WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.id = json_extract(j.value, '$.assetId')))
				OR EXISTS (SELECT 1 FROM json_each(gm.body, '$.motion') m
					WHERE NOT EXISTS (SELECT 1 FROM motion_files f WHERE f.id = json_extract(m.value, '$.motionFileId')))
			)
			UNION
			SELECT p.game_id FROM game_profiles p
			WHERE NOT EXISTS (SELECT 1 FROM game_manifests gm WHERE gm.game_id = p.game_id AND gm.status = 'approved')
				AND EXISTS (SELECT 1 FROM asset_descriptions d WHERE d.game_id = p.game_id)
			LIMIT ?`,
		)
		.bind(limit)
		.all<{ game_id: string }>();
	const outcomes: { gameId: string; ok: boolean; message?: string }[] = [];
	for (const { game_id: gameId } of results) {
		const built = await materializeManifest(db, gameId, "automatic");
		if (built.ok && built.value.version === null)
			await db
				.prepare(
					"UPDATE game_manifests SET updated_at = ? WHERE game_id = ? AND status = 'approved'",
				)
				.bind(nowIso(), gameId)
				.run();
		outcomes.push(
			built.ok
				? { gameId, ok: true }
				: { gameId, ok: false, message: built.message },
		);
	}
	return outcomes;
}

/**
 * Copies a hand-approved manifest's game section and asset entries into the
 * profile and descriptions, so edits made on the manifest page show on the
 * asset cards and survive the next assembly.
 */
export async function syncFromManifest(
	db: D1Database,
	gameId: string,
	body: ManifestBody,
	editor: string,
): Promise<void> {
	const { slug: _slug, ...profile } = body.game;
	const now = nowIso();
	await db.batch([
		db
			.prepare(
				`INSERT INTO game_profiles (game_id, body, source, created_at, updated_at, updated_by)
				VALUES (?, ?, 'manifest', ?, ?, ?)
				ON CONFLICT (game_id) DO UPDATE SET body = excluded.body, source = 'manifest',
					model = NULL, revision = revision + 1, updated_at = excluded.updated_at,
					updated_by = excluded.updated_by
				WHERE game_profiles.body <> excluded.body`,
			)
			.bind(gameId, JSON.stringify(profile), now, now, editor),
		...body.assets.map(({ assetId, file: _file, ...d }) =>
			db
				.prepare(
					`INSERT INTO asset_descriptions (asset_id, game_id, body, source, created_at, updated_at, updated_by)
					SELECT ?, ?, ?, 'manifest', ?, ?, ? WHERE EXISTS (SELECT 1 FROM assets WHERE id = ? AND game_id = ?)
					ON CONFLICT (asset_id) DO UPDATE SET body = excluded.body, source = 'manifest',
						model = NULL, revision = revision + 1, updated_at = excluded.updated_at,
						updated_by = excluded.updated_by
					WHERE asset_descriptions.body <> excluded.body`,
				)
				.bind(
					assetId,
					gameId,
					JSON.stringify(d),
					now,
					now,
					editor,
					assetId,
					gameId,
				),
		),
		...body.motion.map((m) =>
			db
				.prepare(
					`INSERT INTO motion_descriptions (motion_file_id, game_id, body, source, created_at, updated_at, updated_by)
					SELECT ?, ?, ?, 'manifest', ?, ?, ? WHERE EXISTS (SELECT 1 FROM motion_files WHERE id = ? AND game_id = ?)
					ON CONFLICT (motion_file_id) DO UPDATE SET body = excluded.body, source = 'manifest',
						model = NULL, revision = revision + 1, updated_at = excluded.updated_at,
						updated_by = excluded.updated_by
					WHERE motion_descriptions.body <> excluded.body`,
				)
				.bind(
					m.motionFileId,
					gameId,
					JSON.stringify(m),
					now,
					now,
					editor,
					m.motionFileId,
					gameId,
				),
		),
	]);
}

// Motion ------------------------------------------------------------------------

/** Saves a video's manifest entry, checked against the schema and its file. */
export async function saveMotionDescription(
	db: D1Database,
	input: {
		motionFileId: string;
		body: ManifestMotion;
		source: DescriptionSource;
		model: string | null;
	},
	editor: string,
): Promise<Result> {
	const parsed = manifestMotion.safeParse(input.body);
	if (!parsed.success)
		return fail(
			"validation",
			"The video's description doesn't fit the manifest.",
			describeIssues(parsed.error),
		);
	if (parsed.data.motionFileId !== input.motionFileId)
		return fail("validation", "The description is for another file.");
	const file = await db
		.prepare("SELECT game_id FROM motion_files WHERE id = ?")
		.bind(input.motionFileId)
		.first<{ game_id: string }>();
	if (!file) return fail("not_found", "The video is gone.");
	const now = nowIso();
	await db
		.prepare(
			`INSERT INTO motion_descriptions (motion_file_id, game_id, body, source, model, created_at, updated_at, updated_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (motion_file_id) DO UPDATE SET body = excluded.body, source = excluded.source,
				model = excluded.model, revision = revision + 1, updated_at = excluded.updated_at,
				updated_by = excluded.updated_by`,
		)
		.bind(
			input.motionFileId,
			file.game_id,
			JSON.stringify(parsed.data),
			input.source,
			input.model,
			now,
			now,
			editor,
		)
		.run();
	return ok();
}

/**
 * What a game still lacks: images and videos without a description (only
 * those `canModify` allows, for members), and whether it has a profile.
 */
export async function describeGaps(
	db: D1Database,
	gameId: string,
	canModify: (createdBy: string | null) => boolean,
) {
	const [assets, motion, profile] = await db.batch([
		db
			.prepare(
				`SELECT a.id, a.created_by FROM assets a LEFT JOIN asset_descriptions d ON d.asset_id = a.id
				WHERE a.game_id = ? AND d.asset_id IS NULL AND ${describableAssetSql("a")}
				ORDER BY a.created_at, a.id`,
			)
			.bind(gameId),
		db
			.prepare(
				`SELECT f.id, f.created_by, f.mime_type FROM motion_files f
				LEFT JOIN motion_descriptions d ON d.motion_file_id = f.id
				WHERE f.game_id = ? AND d.motion_file_id IS NULL AND f.kind IN ('raw', 'edited')
					AND f.download_only = 0
					AND f.mime_type IN ('video/mp4', 'video/webm')
				ORDER BY f.created_at, f.id`,
			)
			.bind(gameId),
		db
			.prepare("SELECT 1 AS ok FROM game_profiles WHERE game_id = ?")
			.bind(gameId),
	]);
	const mine = (rows: unknown[]) =>
		(rows as { id: string; created_by: string | null }[])
			.filter((r) => canModify(r.created_by))
			.map((r) => r.id);
	return {
		assetIds: mine(assets.results),
		motionFileIds: mine(motion.results),
		hasProfile: profile.results.length > 0,
	};
}

// Backfill --------------------------------------------------------------------

/** Every game with static assets, and what is left to describe. */
export async function backfillStatus(db: D1Database): Promise<BackfillGame[]> {
	const [games, pending] = await db.batch([
		db.prepare(
			`SELECT g.id, g.slug, g.name, COUNT(a.id) AS assets, COUNT(d.asset_id) AS described,
				EXISTS (SELECT 1 FROM game_profiles p WHERE p.game_id = g.id) AS has_profile
			FROM games g JOIN assets a ON a.game_id = g.id AND ${describableAssetSql("a")}
			LEFT JOIN asset_descriptions d ON d.asset_id = a.id
			WHERE g.archived_at IS NULL
			GROUP BY g.id ORDER BY g.name COLLATE NOCASE`,
		),
		db.prepare(
			`SELECT a.id, a.game_id FROM assets a
			LEFT JOIN asset_descriptions d ON d.asset_id = a.id
			WHERE d.asset_id IS NULL AND ${describableAssetSql("a")} ORDER BY a.game_id, a.category, a.display_order, a.id`,
		),
	]);
	const byGame = new Map<string, string[]>();
	for (const r of pending.results as { id: string; game_id: string }[]) {
		const list = byGame.get(r.game_id) ?? [];
		list.push(r.id);
		byGame.set(r.game_id, list);
	}
	return (
		games.results as {
			id: string;
			slug: string;
			name: string;
			assets: number;
			described: number;
			has_profile: number;
		}[]
	).map((g) => ({
		id: g.id,
		slug: g.slug,
		name: g.name,
		assets: g.assets,
		described: g.described,
		pending: byGame.get(g.id) ?? [],
		hasProfile: g.has_profile === 1,
	}));
}

// Package facts ---------------------------------------------------------------

/** The game's package facts (game.txt), or none. */
export async function getGameFacts(
	db: D1Database,
	gameId: string,
): Promise<GameFacts> {
	const row = await db
		.prepare("SELECT body FROM game_facts WHERE game_id = ?")
		.bind(gameId)
		.first<{ body: string }>();
	if (!row) return {};
	const body: unknown = JSON.parse(row.body);
	if (!body || typeof body !== "object") return {};
	return Object.fromEntries(
		Object.entries(body).filter(
			(e): e is [string, string] => typeof e[1] === "string",
		),
	);
}

/** Imported games (with package facts) whose images are described but that have no profile. */
export async function gamesMissingProfile(
	db: D1Database,
	limit: number,
): Promise<string[]> {
	const { results } = await db
		.prepare(
			`SELECT f.game_id FROM game_facts f JOIN games g ON g.id = f.game_id
			WHERE g.archived_at IS NULL
				AND NOT EXISTS (SELECT 1 FROM game_profiles p WHERE p.game_id = f.game_id)
				AND EXISTS (SELECT 1 FROM asset_descriptions d WHERE d.game_id = f.game_id)
			ORDER BY f.created_at, f.game_id LIMIT ?`,
		)
		.bind(limit)
		.all<{ game_id: string }>();
	return results.map((r) => r.game_id);
}
