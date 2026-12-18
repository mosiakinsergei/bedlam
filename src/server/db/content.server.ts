import type { AssetCategory } from "#/features/assets/files";
import {
	assetFolder,
	assetIsDownloadOnly,
	assignZipPaths,
	type DownloadFile,
	motionFolder,
	motionIsDownloadOnly,
} from "#/features/assets/package-files";
import type { GameCategory } from "#/features/games/categories";
import type {
	GameDetail,
	MotionFileView,
	ProjectView,
} from "#/features/games/detail-types";
import { iconUrlFor, logoUrlFor } from "#/features/games/types";
import {
	type DescriptionSource,
	groupFor,
	toOrigin,
} from "#/features/manifest/describe";
import type { MotionKind, PreviewStatus } from "#/features/motion/files";
import type {
	ProjectData,
	ProjectUpdateData,
} from "#/features/projects/schemas";
import {
	KIND_LABELS,
	SCREENCAST_KINDS,
	type ScreencastKind,
	screencastLabel,
} from "#/features/screencasts/schemas";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import {
	DESCRIPTION_COLUMNS,
	getProfile,
	toDescriptionView,
} from "./asset-descriptions.server";
import {
	clearGuards,
	guard,
	isForeignKeyFailure,
	isGuardFailure,
	newId,
	nowIso,
	parseAliases,
} from "./util.server";

// ---------------------------------------------------------------------------
// Game detail

export async function getGameDetail(
	db: D1Database,
	slug: string,
	opts: { includeArchived?: boolean } = {},
): Promise<GameDetail | null> {
	const game = await db
		.prepare(
			`SELECT g.*, p.slug AS provider_slug, p.name AS provider_name
			FROM games g JOIN providers p ON p.id = g.provider_id WHERE g.slug = ?`,
		)
		.bind(slug)
		.first<{
			id: string;
			slug: string;
			name: string;
			aliases: string;
			icon_key: string | null;
			logo_key: string | null;
			provider_url: string | null;
			archived_at: string | null;
			revision: number;
			provider_id: string;
			provider_slug: string;
			provider_name: string;
			category: GameCategory;
			updated_at: string;
			updated_by: string;
		}>();
	if (!game || (game.archived_at && !opts.includeArchived)) return null;

	const [
		ranks,
		assets,
		screencasts,
		projects,
		projectMarkets,
		jiraKeys,
		motionFiles,
	] = await db.batch([
		db
			.prepare(
				`SELECT m.id, m.code, m.name, mg.rank FROM market_games mg
					JOIN markets m ON m.id = mg.market_id WHERE mg.game_id = ? ORDER BY m.name COLLATE NOCASE`,
			)
			.bind(game.id),
		db
			.prepare(
				`SELECT a.*, ${DESCRIPTION_COLUMNS} FROM assets a
					LEFT JOIN asset_descriptions d ON d.asset_id = a.id
					WHERE a.game_id = ? ORDER BY a.category, a.display_order, a.created_at, a.id`,
			)
			.bind(game.id),
		db
			.prepare(
				`SELECT id, kind, url, label, revision, created_by FROM screencast_links WHERE game_id = ?
					ORDER BY display_order, created_at, id`,
			)
			.bind(game.id),
		db
			.prepare(
				`SELECT p.id, p.revision, p.brand_id, b.name AS brand_name, p.air_url, p.drive_url, p.updated_at, p.created_by
					FROM projects p JOIN brands b ON b.id = p.brand_id
					WHERE p.game_id = ? ORDER BY p.created_at DESC, p.id`,
			)
			.bind(game.id),
		db
			.prepare(
				`SELECT pm.project_id, m.id, m.code, m.name FROM project_markets pm
					JOIN markets m ON m.id = pm.market_id JOIN projects p ON p.id = pm.project_id
					WHERE p.game_id = ? ORDER BY m.code`,
			)
			.bind(game.id),
		db
			.prepare(
				`SELECT k.project_id, k.jira_key FROM project_jira_keys k
					JOIN projects p ON p.id = k.project_id WHERE p.game_id = ? ORDER BY k.rowid`,
			)
			.bind(game.id),
		db
			.prepare(
				`SELECT id, kind, display_label, original_filename, mime_type, byte_size, inline_playback, revision, created_by,
					preview_status, preview_key, preview_byte_size, download_only
					FROM motion_files WHERE game_id = ? ORDER BY display_order, created_at, id`,
			)
			.bind(game.id),
	]);

	const projectViews: ProjectView[] = (
		projects.results as {
			id: string;
			revision: number;
			brand_id: string;
			brand_name: string;
			air_url: string;
			drive_url: string;
			updated_at: string;
			created_by: string | null;
		}[]
	).map((p) => ({
		id: p.id,
		revision: p.revision,
		brandId: p.brand_id,
		brandName: p.brand_name,
		markets: [],
		jiraKeys: [],
		airUrl: p.air_url,
		driveUrl: p.drive_url,
		updatedAt: p.updated_at,
		createdBy: p.created_by,
	}));
	const projectById = new Map(projectViews.map((p) => [p.id, p]));
	for (const m of projectMarkets.results as {
		project_id: string;
		id: string;
		code: string;
		name: string;
	}[]) {
		projectById
			.get(m.project_id)
			?.markets.push({ id: m.id, code: m.code, name: m.name });
	}
	for (const k of jiraKeys.results as {
		project_id: string;
		jira_key: string;
	}[]) {
		projectById.get(k.project_id)?.jiraKeys.push(k.jira_key);
	}

	const links = screencasts.results as {
		id: string;
		kind: ScreencastKind;
		url: string;
		label: string | null;
		revision: number;
		created_by: string | null;
	}[];
	const toLink = ({ created_by, ...l }: (typeof links)[number]) => ({
		...l,
		createdBy: created_by,
	});

	const assetViews = (assets.results as AssetRow[]).map(toAssetView);
	const motionViews = (motionFiles.results as MotionFileRow[]).map(
		toMotionFileView,
	);
	const everything = [...assetViews, ...motionViews];
	return {
		id: game.id,
		slug: game.slug,
		name: game.name,
		aliases: parseAliases(game.aliases),
		archived: game.archived_at !== null,
		category: game.category,
		revision: game.revision,
		iconUrl: iconUrlFor(game.id, game.icon_key),
		logoUrl:
			logoUrlFor(game.id, game.logo_key) ?? iconUrlFor(game.id, game.icon_key),
		provider: {
			id: game.provider_id,
			slug: game.provider_slug,
			name: game.provider_name,
		},
		providerUrl: game.provider_url,
		ranks: (
			ranks.results as {
				id: string;
				code: string;
				name: string;
				rank: number;
			}[]
		).map((r) => ({
			marketId: r.id,
			code: r.code,
			name: r.name,
			rank: r.rank,
		})),
		assets: assetViews,
		screencasts: {
			raw: links.filter((l) => l.kind === "raw").map(toLink),
			edited: links.filter((l) => l.kind === "edited").map(toLink),
		},
		projects: projectViews,
		motionFiles: motionViews,
		download: {
			files: everything.length,
			bytes: everything.reduce((sum, f) => sum + f.byteSize, 0),
			downloadOnly: everything.filter((f) => f.downloadOnly).length,
		},
		updatedAt: game.updated_at,
		updatedBy: game.updated_by,
		profile: await getProfile(db, game.id),
	};
}

export interface AssetRow {
	id: string;
	game_id: string;
	category: AssetCategory;
	display_label: string;
	object_key: string;
	original_filename: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
	inline_preview: number;
	preview_key: string | null;
	preview_mime_type: string | null;
	display_order: number;
	revision: number;
	created_by: string | null;
	/** Migration 0047; absent in rows read before it. */
	download_only?: number;
	package_path?: string | null;
	/** Migration 0048; absent in rows read before it. */
	origin?: string | null;
	description_body?: string | null;
	description_source?: DescriptionSource | null;
	description_revision?: number | null;
	description_updated_at?: string | null;
	description_updated_by?: string | null;
}

export function toAssetView(a: AssetRow) {
	const description = toDescriptionView({
		description_body: a.description_body ?? null,
		description_source: a.description_source ?? null,
		description_revision: a.description_revision ?? null,
		description_updated_at: a.description_updated_at ?? null,
		description_updated_by: a.description_updated_by ?? null,
	});
	const version = encodeURIComponent(`${a.revision}`);
	return {
		id: a.id,
		category: a.category,
		label: a.display_label,
		filename: a.original_filename,
		mimeType: a.mime_type,
		byteSize: a.byte_size,
		width: a.width,
		height: a.height,
		previewUrl:
			a.preview_key || a.inline_preview
				? `/media/${a.id}?variant=preview&v=${version}`
				: null,
		downloadUrl: `/media/${a.id}?variant=original&v=${version}`,
		hasPreviewDerivative: a.preview_key !== null,
		downloadOnly: assetIsDownloadOnly({
			mimeType: a.mime_type,
			downloadOnly: a.download_only === 1,
		}),
		revision: a.revision,
		displayOrder: a.display_order,
		createdBy: a.created_by,
		origin: toOrigin(a.origin),
		group: groupFor(
			description?.description ?? null,
			a.category,
			toOrigin(a.origin),
		),
		description,
	};
}

// ---------------------------------------------------------------------------
// Screencast links

export async function createScreencast(
	db: D1Database,
	input: {
		gameId: string;
		kind: ScreencastKind;
		url: string;
		label?: string | null;
	},
	editor: string,
): Promise<Result<{ id: string }>> {
	const id = newId();
	const now = nowIso();
	try {
		await db
			.prepare(
				`INSERT INTO screencast_links (id, game_id, kind, url, label, display_order, created_at, updated_at, updated_by, created_by)
				VALUES (?, ?, ?, ?, ?,
					(SELECT COALESCE(MAX(display_order), 0) + 1 FROM screencast_links WHERE game_id = ? AND kind = ?),
					?, ?, ?, ?)`,
			)
			.bind(
				id,
				input.gameId,
				input.kind,
				input.url,
				input.label ?? null,
				input.gameId,
				input.kind,
				now,
				now,
				editor,
				editor,
			)
			.run();
	} catch (error) {
		if (isForeignKeyFailure(error)) return fail("not_found", "Game not found.");
		throw error;
	}
	return ok({ id });
}

export async function updateScreencast(
	db: D1Database,
	input: { id: string; revision: number; url: string; label?: string | null },
	editor: string,
): Promise<Result> {
	const res = await db
		.prepare(
			`UPDATE screencast_links SET url = ?, label = ?, revision = revision + 1, updated_at = ?, updated_by = ?
			WHERE id = ? AND revision = ?`,
		)
		.bind(
			input.url,
			input.label ?? null,
			nowIso(),
			editor,
			input.id,
			input.revision,
		)
		.run();
	return res.meta.changes === 0 ? fail("conflict", CONFLICT_MESSAGE) : ok();
}

export async function deleteScreencast(
	db: D1Database,
	id: string,
): Promise<Result> {
	await db.prepare("DELETE FROM screencast_links WHERE id = ?").bind(id).run();
	return ok();
}

/** Persists a full order for one game's raw or edited links. */
export async function reorderScreencasts(
	db: D1Database,
	input: { gameId: string; kind: ScreencastKind; ids: string[] },
): Promise<Result> {
	await db.batch(
		input.ids.map((id, index) =>
			db
				.prepare(
					"UPDATE screencast_links SET display_order = ? WHERE id = ? AND game_id = ? AND kind = ?",
				)
				.bind(index + 1, id, input.gameId, input.kind),
		),
	);
	return ok();
}

// ---------------------------------------------------------------------------
// Projects

function associationWrites(
	db: D1Database,
	projectId: string,
	marketIds: string[],
	jiraKeys: string[],
) {
	return [
		db
			.prepare("DELETE FROM project_markets WHERE project_id = ?")
			.bind(projectId),
		db
			.prepare("DELETE FROM project_jira_keys WHERE project_id = ?")
			.bind(projectId),
		...[...new Set(marketIds)].map((marketId) =>
			db
				.prepare(
					"INSERT INTO project_markets (project_id, market_id) VALUES (?, ?)",
				)
				.bind(projectId, marketId),
		),
		...[...new Set(jiraKeys)].map((key) =>
			db
				.prepare(
					"INSERT INTO project_jira_keys (project_id, jira_key) VALUES (?, ?)",
				)
				.bind(projectId, key),
		),
	];
}

export async function createProject(
	db: D1Database,
	input: ProjectData,
	editor: string,
): Promise<Result<{ id: string }>> {
	const id = newId();
	const now = nowIso();
	try {
		await db.batch([
			db
				.prepare(
					`INSERT INTO projects (id, game_id, brand_id, air_url, drive_url, created_at, updated_at, updated_by, created_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					id,
					input.gameId,
					input.brandId,
					input.airUrl,
					input.driveUrl,
					now,
					now,
					editor,
					editor,
				),
			...associationWrites(db, id, input.marketIds, input.jiraKeys),
		]);
	} catch (error) {
		if (isForeignKeyFailure(error))
			return fail("validation", "Choose an existing game, brand, and markets.");
		throw error;
	}
	return ok({ id });
}

export async function updateProject(
	db: D1Database,
	input: ProjectUpdateData,
	editor: string,
): Promise<Result> {
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM projects WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE projects SET brand_id = ?, air_url = ?, drive_url = ?, revision = revision + 1,
						updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(
					input.brandId,
					input.airUrl,
					input.driveUrl,
					nowIso(),
					editor,
					input.id,
				),
			...associationWrites(db, input.id, input.marketIds, input.jiraKeys),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		if (isForeignKeyFailure(error))
			return fail("validation", "Choose an existing brand and markets.");
		throw error;
	}
	return ok();
}

export async function deleteProject(
	db: D1Database,
	id: string,
): Promise<Result> {
	await db.prepare("DELETE FROM projects WHERE id = ?").bind(id).run();
	return ok();
}

// ---------------------------------------------------------------------------
// Asset metadata (file operations live in storage/assets.server.ts)

export async function updateAssetMeta(
	db: D1Database,
	input: {
		id: string;
		revision: number;
		label: string;
		category: AssetCategory;
	},
	editor: string,
): Promise<Result> {
	const res = await db
		.prepare(
			`UPDATE assets SET display_label = ?, category = ?, revision = revision + 1, updated_at = ?, updated_by = ?
			WHERE id = ? AND revision = ?`,
		)
		.bind(
			input.label.trim(),
			input.category,
			nowIso(),
			editor,
			input.id,
			input.revision,
		)
		.run();
	return res.meta.changes === 0 ? fail("conflict", CONFLICT_MESSAGE) : ok();
}

export interface MotionFileRow {
	id: string;
	kind: MotionKind;
	display_label: string;
	original_filename: string;
	mime_type: string;
	byte_size: number;
	inline_playback: number;
	revision: number;
	created_by: string | null;
	preview_status: PreviewStatus | null;
	preview_key: string | null;
	preview_byte_size: number | null;
	/** Migration 0047; absent in rows read before it. */
	download_only?: number;
}

export function toMotionFileView(m: MotionFileRow): MotionFileView {
	const preview = m.preview_status === "ready" && m.preview_key !== null;
	return {
		id: m.id,
		kind: m.kind,
		label: m.display_label,
		filename: m.original_filename,
		mimeType: m.mime_type,
		byteSize: m.byte_size,
		playUrl: m.inline_playback
			? `/media/motion/${m.id}?variant=play&v=${m.revision}`
			: preview
				? `/media/motion/${m.id}?variant=preview&v=${m.revision}&p=${m.preview_byte_size ?? 0}`
				: null,
		previewStatus: m.inline_playback ? null : (m.preview_status ?? null),
		downloadUrl: `/media/motion/${m.id}?v=${m.revision}`,
		downloadOnly: motionIsDownloadOnly({
			downloadOnly: m.download_only === 1,
			inlinePlayback: m.inline_playback === 1,
			previewStatus: m.preview_status,
		}),
		revision: m.revision,
		createdBy: m.created_by,
	};
}

export async function getMotionFileForMedia(db: D1Database, id: string) {
	return db
		.prepare(
			`SELECT object_key, original_filename, mime_type, inline_playback, preview_status, preview_key
			FROM motion_files WHERE id = ?`,
		)
		.bind(id)
		.first<{
			object_key: string;
			original_filename: string;
			mime_type: string;
			inline_playback: number;
			preview_status: PreviewStatus | null;
			preview_key: string | null;
		}>();
}

export async function getAssetForMedia(db: D1Database, id: string) {
	return db
		.prepare(
			`SELECT a.object_key, a.original_filename, a.mime_type, a.inline_preview, a.preview_key, a.preview_mime_type
			FROM assets a WHERE a.id = ?`,
		)
		.bind(id)
		.first<{
			object_key: string;
			original_filename: string;
			mime_type: string;
			inline_preview: number;
			preview_key: string | null;
			preview_mime_type: string | null;
		}>();
}

/**
 * Every file of a game for "Download all assets", shown and download-only
 * alike, in the package's folders: a file imported from a package keeps its
 * package path; one uploaded in the app goes in the folder its described
 * role belongs to (sources/ when download-only). The Drive footage links come
 * as text, since Drive files aren't Bedlam's to copy.
 */
export async function getGameDownload(db: D1Database, gameId: string) {
	const game = await db
		.prepare("SELECT slug, name, category FROM games WHERE id = ?")
		.bind(gameId)
		.first<{ slug: string; name: string; category: GameCategory }>();
	if (!game) return null;
	const [assets, motion, links] = await db.batch([
		db
			.prepare(
				`SELECT a.*, ${DESCRIPTION_COLUMNS} FROM assets a
					LEFT JOIN asset_descriptions d ON d.asset_id = a.id
					WHERE a.game_id = ? ORDER BY a.category, a.display_order, a.created_at, a.id`,
			)
			.bind(gameId),
		db
			.prepare(
				`SELECT kind, object_key, original_filename, byte_size, inline_playback, preview_status,
					download_only, package_path
					FROM motion_files WHERE game_id = ? ORDER BY display_order, created_at, id`,
			)
			.bind(gameId),
		db
			.prepare(
				`SELECT kind, url, label FROM screencast_links WHERE game_id = ?
					ORDER BY display_order, created_at, id`,
			)
			.bind(gameId),
	]);
	const files: DownloadFile[] = [];
	for (const row of assets.results as AssetRow[]) {
		const view = toAssetView(row);
		files.push({
			objectKey: row.object_key,
			bytes: row.byte_size,
			filename: row.original_filename,
			packagePath: row.package_path ?? null,
			folder: assetFolder({
				role: view.description?.description.role ?? null,
				category: row.category,
				downloadOnly: view.downloadOnly,
				gameCategory: game.category,
			}),
		});
	}
	for (const row of motion.results as {
		kind: MotionKind;
		object_key: string;
		original_filename: string;
		byte_size: number;
		inline_playback: number;
		preview_status: PreviewStatus | null;
		download_only: number | null;
		package_path: string | null;
	}[])
		files.push({
			objectKey: row.object_key,
			bytes: row.byte_size,
			filename: row.original_filename,
			packagePath: row.package_path,
			folder: motionFolder({
				kind: row.kind,
				downloadOnly: motionIsDownloadOnly({
					downloadOnly: row.download_only === 1,
					inlinePlayback: row.inline_playback === 1,
					previewStatus: row.preview_status,
				}),
			}),
		});
	const linkRows = links.results as {
		kind: ScreencastKind;
		url: string;
		label: string | null;
	}[];
	const driveLinks = SCREENCAST_KINDS.map((kind) => {
		const ofKind = linkRows.filter((l) => l.kind === kind);
		return ofKind.length
			? `${KIND_LABELS[kind]}s\r\n${ofKind
					.map((l, i) => `${screencastLabel(l, i)}: ${l.url}`)
					.join("\r\n")}\r\n`
			: "";
	})
		.filter(Boolean)
		.join("\r\n");
	return {
		slug: game.slug,
		name: game.name,
		files: assignZipPaths(files),
		driveLinks: driveLinks || null,
	};
}

export async function getIconForMedia(db: D1Database, gameId: string) {
	return db
		.prepare(
			"SELECT icon_key, icon_content_type, logo_key, logo_content_type FROM games WHERE id = ?",
		)
		.bind(gameId)
		.first<{
			icon_key: string | null;
			icon_content_type: string | null;
			logo_key: string | null;
			logo_content_type: string | null;
		}>();
}

// ---------------------------------------------------------------------------
// Ownership

const OWNED_TABLES = {
	asset: "assets",
	motion: "motion_files",
	screencast: "screencast_links",
	project: "projects",
	motionUpload: "motion_uploads",
	resize: "resizes",
	resizeUpload: "resize_uploads",
} as const;
export type OwnedKind = keyof typeof OWNED_TABLES;

/**
 * Who added a piece of game content: an email, null for content that predates
 * ownership (admins only), or undefined when the row doesn't exist.
 */
export async function getContentOwner(
	db: D1Database,
	kind: OwnedKind,
	id: string,
): Promise<string | null | undefined> {
	const row = await db
		.prepare(`SELECT created_by FROM ${OWNED_TABLES[kind]} WHERE id = ?`)
		.bind(id)
		.first<{ created_by: string | null }>();
	return row ? row.created_by : undefined;
}
