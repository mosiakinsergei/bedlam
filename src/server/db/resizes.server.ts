import { badgeScaleFor } from "#/features/automation/badge-sizes";
import {
	CHANNELS,
	type Channel,
	formatsFor,
	parseZones,
	renderFormatOf,
	validZones,
} from "#/features/automation/formats";
import { showsWin } from "#/features/automation/win-limits";
import { placeholderProblems } from "#/features/campaigns/placeholder";
import {
	brandLayouts,
	LOGO_KIND,
	type LogoVersion,
	type OfferInput,
	type OfferLayoutId,
	offerForBrand,
	offerLayoutFor,
	parseBrandOfferLayouts,
	type StaticSettings,
	staticTweaksFor,
} from "#/features/campaigns/static";
import { copyProblems, offerAllowed } from "#/features/compliance/rules";
import {
	type AddChannel,
	type ExportCopy,
	exportFormats,
	layoutOf,
	nameFromFile,
	panelFor,
	parseExportCopy,
	parseResizeLayouts,
	RESIZE_FORMATS,
	type ResizeLayout,
	zoneChannelOf,
} from "#/features/resizer/schemas";
import {
	blockLabel,
	blocksOf,
	blockTweaks,
	wordsOf,
} from "#/features/resizer/text-blocks";
import { outputSize, sourceRect } from "#/features/resizer/video-models";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { FILE_PREFIX, fileName } from "#/render/spec";
import {
	artPlacement,
	artWindow,
	expansionFor,
	leavesGaps,
	PANEL,
	type ResizeVideoSpec,
	type StaticProps,
	type StaticRenderSpec,
} from "#/render/static";
import type { FormatId, RenderImage } from "#/render/types";
import { boxedFormat } from "#/render/warning-box";
import * as fal from "../ai/fal.server";
import { imageInfo } from "../ai/image-info";
import { UpstreamError } from "../ai/openrouter.server";
import { bestEffortDelete, stage, unstage } from "../storage/assets.server";
import { getBrandPanelColor } from "./brand-kits.server";
import {
	brandRender,
	type FileRow,
	type Renderer,
} from "./campaign-renders.server";
import type { AiDeps } from "./campaigns.server";
import { adCompliance, pickDisclaimer } from "./compliance.server";
import { getMarketRules } from "./market-rules.server";
import {
	doneVideoJob,
	listVideoJobs,
	videoJobKeys,
} from "./resize-video-jobs.server";
import {
	EXPAND_MODEL,
	gameLogoChoices,
	manifestLogos,
} from "./static-campaigns.server";
import { newId, nowIso } from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * The Resizer (DEVELOPMENT_PLAN.md phase 8): a designer's finished design
 * without logos, copy or disclaimers, made into every valid size of each
 * channel for every brand and market added to it. One layout per channel
 * is shared by its exports, which differ in the brand's logo, fonts and
 * styles, the market's disclaimer and badges, and the copy the person types.
 * Stills only for now; videos follow (step 2).
 */

export type StillRenderer = Pick<Renderer, "startStills">;
export { nameFromFile };

type Kind = "still" | "video";
/** Stills render to PNG or JPEG, videos to MP4, each in its own queue. */
const RENDERS: Record<Kind, "resize_renders" | "resize_video_renders"> = {
	still: "resize_renders",
	video: "resize_video_renders",
};
/** One file of a resize: a still or, for a video, an MP4. */
export type ResizeSpec = StaticRenderSpec | ResizeVideoSpec;

const kindOf = async (db: D1Database, resizeId: string) =>
	(
		await db
			.prepare("SELECT kind FROM resizes WHERE id = ?")
			.bind(resizeId)
			.first<{ kind: Kind }>()
	)?.kind ?? "still";

const MIME_EXT: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
};

/** Bria Expand's largest side, in pixels. */
const FIT_MAX = 4096;
const FIT_PROMPT =
	"Extend the scene naturally beyond its edges in exactly the same art style, lighting and colours. No text, letters, logos, numbers or UI.";

const slug = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

interface ResizeRow {
	id: string;
	kind: "still" | "video";
	name: string;
	game_id: string | null;
	game_logo_id: string | null;
	show_game_logo: number;
	object_key: string;
	original_filename: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
	duration_ms: number | null;
	layouts: string;
	revision: number;
	created_at: string;
	created_by: string;
	updated_at: string;
}

const resizeRow = (db: D1Database, id: string) =>
	db.prepare("SELECT * FROM resizes WHERE id = ?").bind(id).first<ResizeRow>();

// Upload -----------------------------------------------------------------------

/**
 * A new resize from a person's still: checked by its bytes (PNG, JPEG or
 * WebP), stored as it is. Any size is accepted; 9:16 is expected and fills
 * Reels and Stories exactly.
 */
export async function createResize(
	db: D1Database,
	bucket: R2Bucket,
	input: { filename: string; bytes: Uint8Array; gameId: string | null },
	editor: string,
): Promise<Result<{ id: string }>> {
	if (input.bytes.byteLength === 0)
		return fail("validation", `${input.filename} is empty.`);
	const info = imageInfo(input.bytes);
	if (!info)
		return fail(
			"validation",
			`${input.filename} isn't a PNG, JPEG or WebP image. Export the design as one of those.`,
		);
	if (!info.width || !info.height)
		return fail(
			"validation",
			`${input.filename}: the image size can't be read.`,
		);
	if (input.gameId) {
		const game = await db
			.prepare("SELECT 1 AS ok FROM games WHERE id = ?")
			.bind(input.gameId)
			.first();
		if (!game) return fail("validation", "That game isn't in the library.");
	}
	const id = newId();
	const key = `resizes/${id}/source.${MIME_EXT[info.mime]}`;
	await stage(db, key, "resize upload pending").run();
	try {
		await bucket.put(key, input.bytes, {
			httpMetadata: { contentType: info.mime },
		});
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	const now = nowIso();
	try {
		await db.batch([
			db
				.prepare(
					`INSERT INTO resizes (id, kind, name, game_id, object_key, original_filename, mime_type,
						byte_size, width, height, created_at, created_by, updated_at, updated_by)
					VALUES (?, 'still', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					id,
					nameFromFile(input.filename),
					input.gameId,
					key,
					input.filename.slice(0, 255),
					info.mime,
					input.bytes.byteLength,
					info.width,
					info.height,
					now,
					editor,
					now,
					editor,
				),
			unstage(db, key),
		]);
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	return ok({ id });
}

// Reading ----------------------------------------------------------------------

export interface ResizeListItem {
	id: string;
	kind: "still" | "video";
	name: string;
	game: { id: string; name: string; slug: string } | null;
	previewUrl: string;
	exports: number;
	files: number;
	createdAt: string;
	createdBy: string;
}

/** Every resize, newest first. */
export async function listResizes(db: D1Database): Promise<ResizeListItem[]> {
	const { results } = await db
		.prepare(
			`SELECT r.id, r.kind, r.name, r.created_at, r.created_by,
				g.id AS game_id, g.name AS game_name, g.slug AS game_slug,
				(SELECT count(*) FROM resize_exports e WHERE e.resize_id = r.id) AS exports,
				(SELECT count(*) FROM resize_renders f WHERE f.resize_id = r.id AND f.status = 'done')
					+ (SELECT count(*) FROM resize_video_renders f WHERE f.resize_id = r.id AND f.status = 'done') AS files
			FROM resizes r LEFT JOIN games g ON g.id = r.game_id
			ORDER BY r.created_at DESC LIMIT 500`,
		)
		.all<{
			id: string;
			kind: "still" | "video";
			name: string;
			created_at: string;
			created_by: string;
			game_id: string | null;
			game_name: string | null;
			game_slug: string | null;
			exports: number;
			files: number;
		}>();
	return results.map((r) => ({
		id: r.id,
		kind: r.kind,
		name: r.name,
		game:
			r.game_id && r.game_name && r.game_slug
				? { id: r.game_id, name: r.game_name, slug: r.game_slug }
				: null,
		previewUrl: `/media/resizes/${r.id}`,
		exports: r.exports,
		files: r.files,
		createdAt: r.created_at,
		createdBy: r.created_by,
	}));
}

export interface ExportView {
	id: string;
	brand: { id: string; name: string; logoUrl: string | null };
	market: { id: string; code: string; name: string };
	channel: Channel;
	/** The formats it makes: the channel's, YouTube on an OSMM export. */
	formats: FormatId[];
	copy: ExportCopy;
	/** PSMM where the market allows the welcome offer (not Ontario PSMM). */
	offerAllowed: boolean;
	offerLayouts: ReturnType<typeof brandLayouts>;
	disclaimerVariants: string[];
	disclaimerVariant: string | null;
	aiLabel: boolean;
	usesAiLabel: boolean;
	logos: { light: boolean; dark: boolean };
}

export interface ResizeRenderView {
	id: string;
	exportId: string;
	batchId: string;
	formatId: FormatId;
	fileType: "png" | "jpeg" | "mp4";
	status: "queued" | "rendering" | "done" | "failed";
	error: string | null;
	mediaUrl: string | null;
	downloadUrl: string | null;
	createdAt: string;
	createdBy: string;
}

/** A resize with its exports, painted-out images and latest files. */
export async function getResize(db: D1Database, id: string) {
	const row = await resizeRow(db, id);
	if (!row) return null;
	const [exportsResult, game, sharedLabel] = await db.batch([
		db
			.prepare(
				`SELECT e.id, e.channel, e.formats, e.copy, e.disclaimer_variant, e.ai_label,
					b.id AS brand_id, b.name AS brand_name, b.offer_layouts,
					(SELECT f.id FROM brand_files f WHERE f.brand_id = b.id
						AND f.kind IN ('logo_light', 'logo_dark') ORDER BY f.kind = 'logo_light' DESC LIMIT 1) AS logo_id,
					(SELECT json_group_array(f.kind) FROM brand_files f WHERE f.brand_id = b.id
						AND f.kind IN ('logo_light', 'logo_dark')) AS logo_kinds,
					m.id AS market_id, m.code AS market_code, m.name AS market_name
				FROM resize_exports e
				JOIN brands b ON b.id = e.brand_id
				JOIN markets m ON m.id = e.market_id
				WHERE e.resize_id = ?
				ORDER BY b.name COLLATE NOCASE, m.name COLLATE NOCASE, e.channel`,
			)
			.bind(id),
		db
			.prepare("SELECT id, name, slug FROM games WHERE id = ?")
			.bind(row.game_id ?? ""),
		db.prepare(
			"SELECT 1 AS ok FROM shared_compliance_files WHERE kind = 'ai_label' LIMIT 1",
		),
	]);
	const exportRows = exportsResult.results as {
		id: string;
		channel: Channel;
		formats: string | null;
		copy: string;
		disclaimer_variant: string | null;
		ai_label: number;
		brand_id: string;
		brand_name: string;
		offer_layouts: string | null;
		logo_id: string | null;
		logo_kinds: string | null;
		market_id: string;
		market_code: string;
		market_name: string;
	}[];
	const rulesByMarket = new Map<
		string,
		Awaited<ReturnType<typeof getMarketRules>>
	>();
	const exports: ExportView[] = [];
	for (const e of exportRows) {
		let rules = rulesByMarket.get(e.market_id);
		if (!rules) {
			rules = await getMarketRules(db, e.market_id);
			rulesByMarket.set(e.market_id, rules);
		}
		const compliance = await adCompliance(
			db,
			e.market_id,
			e.channel,
			e.brand_id,
		);
		const kinds = new Set(JSON.parse(e.logo_kinds ?? "[]") as string[]);
		exports.push({
			id: e.id,
			brand: {
				id: e.brand_id,
				name: e.brand_name,
				logoUrl: e.logo_id ? `/media/brand/${e.logo_id}?variant=inline` : null,
			},
			market: { id: e.market_id, code: e.market_code, name: e.market_name },
			channel: e.channel,
			formats: exportFormats(e.channel, e.formats),
			copy: parseExportCopy(e.copy),
			offerAllowed: offerAllowed(e.channel, rules),
			offerLayouts: brandLayouts(parseBrandOfferLayouts(e.offer_layouts)),
			disclaimerVariants: compliance.variants.map((v) => v.variant),
			disclaimerVariant: e.disclaimer_variant,
			aiLabel: e.ai_label === 1,
			usesAiLabel: compliance.usesAiLabel,
			logos: {
				light: kinds.has(LOGO_KIND.light),
				dark: kinds.has(LOGO_KIND.dark),
			},
		});
	}
	const gameRow = game.results[0] as
		| { id: string; name: string; slug: string }
		| undefined;
	return {
		resize: {
			id: row.id,
			kind: row.kind,
			name: row.name,
			revision: row.revision,
			/** A video's length in seconds as the browser read it at upload. */
			seconds: row.duration_ms ? row.duration_ms / 1000 : null,
			width: row.width,
			height: row.height,
			previewUrl: `/media/resizes/${row.id}`,
			createdBy: row.created_by,
			createdAt: row.created_at,
		},
		game: gameRow ?? null,
		gameLogoId: row.game_logo_id,
		showGameLogo: row.show_game_logo === 1,
		gameLogos: row.game_id ? await gameLogoChoices(db, row.game_id) : [],
		layouts: parseResizeLayouts(row.layouts),
		exports,
		aiLabelUploaded: sharedLabel.results.length > 0,
		renders: await getResizeRenders(db, id),
		videoJobs: row.kind === "video" ? await listVideoJobs(db, id) : [],
	};
}
export type ResizePage = NonNullable<Awaited<ReturnType<typeof getResize>>>;

export async function getResizeSourceFile(db: D1Database, id: string) {
	return db
		.prepare(
			"SELECT object_key, mime_type, original_filename FROM resizes WHERE id = ?",
		)
		.bind(id)
		.first<{
			object_key: string;
			mime_type: string;
			original_filename: string;
		}>();
}

// Changes ----------------------------------------------------------------------

/** The resize's id for an export, which decides who may change it. */
export async function resizeOfExport(db: D1Database, exportId: string) {
	const row = await db
		.prepare("SELECT resize_id FROM resize_exports WHERE id = ?")
		.bind(exportId)
		.first<{ resize_id: string }>();
	return row?.resize_id ?? null;
}

export async function renameResize(
	db: D1Database,
	input: { id: string; name: string },
	editor: string,
): Promise<Result> {
	const result = await db
		.prepare(
			"UPDATE resizes SET name = ?, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(input.name, nowIso(), editor, input.id)
		.run();
	return result.meta.changes ? ok() : fail("not_found", "Resize not found.");
}

/**
 * The game the resize is for (optional, and it needn't have assets), and
 * whether one of its logos shows on the ads. A logo must be the game's own.
 */
export async function setResizeGame(
	db: D1Database,
	input: {
		id: string;
		gameId: string | null;
		gameLogoId: string | null;
		showGameLogo: boolean;
	},
	editor: string,
): Promise<Result> {
	if (!(await resizeRow(db, input.id)))
		return fail("not_found", "Resize not found.");
	if (input.gameId) {
		const game = await db
			.prepare("SELECT 1 AS ok FROM games WHERE id = ?")
			.bind(input.gameId)
			.first();
		if (!game) return fail("validation", "That game isn't in the library.");
	}
	const logoId =
		input.gameId && input.gameLogoId
			? (await gameLogoChoices(db, input.gameId)).some(
					(l) => l.assetId === input.gameLogoId,
				)
				? input.gameLogoId
				: null
			: null;
	if (input.gameLogoId && !logoId)
		return fail("validation", "That isn't one of this game's logos.");
	await db
		.prepare(
			`UPDATE resizes SET game_id = ?, game_logo_id = ?, show_game_logo = ?,
				updated_at = ?, updated_by = ? WHERE id = ?`,
		)
		.bind(
			input.gameId,
			logoId,
			input.gameId && input.showGameLogo ? 1 : 0,
			nowIso(),
			editor,
			input.id,
		)
		.run();
	return ok();
}

/**
 * One channel's places and sizes, shared by its exports. Guarded by the
 * revision, so two people moving things don't silently undo each other.
 */
export async function saveResizeLayout(
	db: D1Database,
	input: {
		id: string;
		revision: number;
		channel: Channel;
		layout: ResizeLayout;
	},
	editor: string,
): Promise<Result<{ revision: number }>> {
	const row = await resizeRow(db, input.id);
	if (!row) return fail("not_found", "Resize not found.");
	if (row.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
	const layouts = parseResizeLayouts(row.layouts);
	// Painted-out art must be this resize's own.
	const formatArt = input.layout.formatArt ?? {};
	const ids = Object.values(formatArt).filter(Boolean);
	if (ids.length) {
		const { results } = await db
			.prepare(
				"SELECT id FROM resize_images WHERE resize_id = ? AND id IN (SELECT value FROM json_each(?))",
			)
			.bind(input.id, JSON.stringify(ids))
			.all<{ id: string }>();
		if (results.length !== new Set(ids).size)
			return fail("validation", "That painted-out art isn't this resize's.");
	}
	for (const jobId of Object.values(input.layout.formatVideo ?? {}))
		if (jobId && !(await doneVideoJob(db, input.id, jobId)))
			return fail(
				"validation",
				"That painted-out video isn't this resize's, or isn't ready.",
			);
	const next = { ...layouts, [input.channel]: input.layout };
	const result = await db
		.prepare(
			`UPDATE resizes SET layouts = ?, revision = revision + 1, updated_at = ?, updated_by = ?
			WHERE id = ? AND revision = ?`,
		)
		.bind(JSON.stringify(next), nowIso(), editor, input.id, input.revision)
		.run();
	if (!result.meta.changes) return fail("conflict", CONFLICT_MESSAGE);
	return ok({ revision: input.revision + 1 });
}

/**
 * Adds a brand in some markets and channels; pairs already there stay as
 * they are. YouTube (PGM) goes on the market's OSMM export: added to one
 * that exists, else a new OSMM export that makes only YouTube unless OSMM
 * was ticked too. Returns the new exports' ids.
 */
export async function addExports(
	db: D1Database,
	input: {
		id: string;
		brandId: string;
		marketIds: string[];
		channels: AddChannel[];
	},
	editor: string,
): Promise<Result<{ ids: string[] }>> {
	if (!(await resizeRow(db, input.id)))
		return fail("not_found", "Resize not found.");
	const brand = await db
		.prepare("SELECT 1 AS ok FROM brands WHERE id = ? AND archived_at IS NULL")
		.bind(input.brandId)
		.first();
	if (!brand) return fail("validation", "Pick a brand.");
	const marketIds = [...new Set(input.marketIds)];
	const { results: markets } = await db
		.prepare(
			"SELECT id FROM markets WHERE id IN (SELECT value FROM json_each(?))",
		)
		.bind(JSON.stringify(marketIds))
		.all<{ id: string }>();
	if (markets.length !== marketIds.length)
		return fail("validation", "Pick markets from the list.");
	const picked = new Set(input.channels);
	const youtube = picked.has("pgm");
	const { results: osmmRows } =
		youtube || picked.has("osmm")
			? await db
					.prepare(
						"SELECT id, market_id, formats FROM resize_exports WHERE resize_id = ? AND brand_id = ? AND channel = 'osmm'",
					)
					.bind(input.id, input.brandId)
					.all<{ id: string; market_id: string; formats: string | null }>()
			: { results: [] };
	const now = nowIso();
	const ids: string[] = [];
	const statements: D1PreparedStatement[] = [];
	const inserted: boolean[] = [];
	for (const marketId of marketIds)
		for (const channel of CHANNELS) {
			const withYoutube = channel === "osmm" && youtube;
			if (!picked.has(channel) && !withYoutube) continue;
			const existing =
				channel === "osmm"
					? osmmRows.find((r) => r.market_id === marketId)
					: undefined;
			if (existing) {
				// Already there: YouTube (and OSMM, if ticked) join its formats.
				const has = exportFormats("osmm", existing.formats);
				const next = RESIZE_FORMATS.osmm.filter(
					(f) =>
						has.includes(f) || (f === "youtube" ? youtube : picked.has("osmm")),
				);
				if (next.length !== has.length) {
					statements.push(
						db
							.prepare(
								"UPDATE resize_exports SET formats = ?, updated_at = ?, updated_by = ? WHERE id = ?",
							)
							.bind(JSON.stringify(next), now, editor, existing.id),
					);
					inserted.push(false);
				}
				continue;
			}
			const formats = withYoutube
				? picked.has("osmm")
					? [...RESIZE_FORMATS.osmm]
					: ["youtube"]
				: null;
			const id = newId();
			ids.push(id);
			inserted.push(true);
			statements.push(
				db
					.prepare(
						`INSERT INTO resize_exports (id, resize_id, brand_id, market_id, channel, formats,
							created_at, created_by, updated_at, updated_by)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
						ON CONFLICT (resize_id, brand_id, market_id, channel) DO NOTHING`,
					)
					.bind(
						id,
						input.id,
						input.brandId,
						marketId,
						channel,
						formats && JSON.stringify(formats),
						now,
						editor,
						now,
						editor,
					),
			);
		}
	if (statements.length === 0) return ok({ ids: [] });
	const results = await db.batch(statements);
	const made = results.filter((_, i) => inserted[i]);
	return ok({ ids: ids.filter((_, i) => made[i]?.meta.changes) });
}

/**
 * The formats an export makes: an OSMM export can drop Reels, Stories or
 * YouTube, as long as it makes one. Files already made stay.
 */
export async function setExportFormats(
	db: D1Database,
	input: { id: string; formats: FormatId[] },
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare("SELECT channel FROM resize_exports WHERE id = ?")
		.bind(input.id)
		.first<{ channel: Channel }>();
	if (!row) return fail("not_found", "Export not found.");
	const allowed = RESIZE_FORMATS[row.channel] as readonly FormatId[];
	const next = allowed.filter((f) => input.formats.includes(f));
	if (next.length === 0 || input.formats.some((f) => !allowed.includes(f)))
		return fail("validation", "Pick at least one of the channel's sizes.");
	const usual = formatsFor(row.channel);
	const isUsual =
		next.length === usual.length && next.every((f) => usual.includes(f));
	await db
		.prepare(
			"UPDATE resize_exports SET formats = ?, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(isUsual ? null : JSON.stringify(next), nowIso(), editor, input.id)
		.run();
	return ok();
}

/** Removes an export with its files. */
export async function removeExport(
	db: D1Database,
	bucket: R2Bucket,
	exportId: string,
): Promise<Result> {
	const resizeId = await resizeOfExport(db, exportId);
	if (!resizeId) return fail("not_found", "Export not found.");
	const table = RENDERS[await kindOf(db, resizeId)];
	const busy = await db
		.prepare(
			`SELECT 1 AS busy FROM ${table} WHERE export_id = ? AND status IN ('queued', 'rendering') LIMIT 1`,
		)
		.bind(exportId)
		.first();
	if (busy)
		return fail(
			"validation",
			"Its files are being made. Remove it once they are done.",
		);
	const { results } = await db
		.prepare(
			`SELECT object_key FROM ${table} WHERE export_id = ? AND object_key IS NOT NULL`,
		)
		.bind(exportId)
		.all<{ object_key: string }>();
	const [, removed] = await db.batch([
		db.prepare(`DELETE FROM ${table} WHERE export_id = ?`).bind(exportId),
		db.prepare("DELETE FROM resize_exports WHERE id = ?").bind(exportId),
	]);
	if (!removed?.meta.changes) return fail("not_found", "Export not found.");
	await bestEffortDelete(
		db,
		bucket,
		results.map((r) => r.object_key),
	);
	return ok();
}

/** Deletes a resize: its exports, files, painted-out art and the upload. */
export async function deleteResize(
	db: D1Database,
	bucket: R2Bucket,
	id: string,
): Promise<Result> {
	const row = await resizeRow(db, id);
	if (!row) return fail("not_found", "Resize not found.");
	const table = RENDERS[row.kind];
	const busy = await db
		.prepare(
			`SELECT 1 AS busy FROM ${table} WHERE resize_id = ? AND status IN ('queued', 'rendering') LIMIT 1`,
		)
		.bind(id)
		.first();
	if (busy)
		return fail(
			"validation",
			"Files are being made. Delete it once they are done.",
		);
	if (
		(await listVideoJobs(db, id)).some(
			(j) => j.status === "queued" || j.status === "running",
		)
	)
		return fail(
			"validation",
			"The AI is still painting the video out. Delete it once that's done.",
		);
	const [renders, images] = await db.batch([
		db
			.prepare(
				`SELECT object_key FROM ${table} WHERE resize_id = ? AND object_key IS NOT NULL`,
			)
			.bind(id),
		db
			.prepare("SELECT object_key FROM resize_images WHERE resize_id = ?")
			.bind(id),
	]);
	const jobKeys = await videoJobKeys(db, id);
	await db.batch([
		db.prepare(`DELETE FROM ${table} WHERE resize_id = ?`).bind(id),
		...(row.kind === "video"
			? [
					db
						.prepare("DELETE FROM resize_video_jobs WHERE resize_id = ?")
						.bind(id),
				]
			: []),
		db.prepare("DELETE FROM resize_exports WHERE resize_id = ?").bind(id),
		db.prepare("DELETE FROM resize_images WHERE resize_id = ?").bind(id),
		db.prepare("DELETE FROM resizes WHERE id = ?").bind(id),
	]);
	await bestEffortDelete(db, bucket, [
		row.object_key,
		...(renders.results as { object_key: string }[]).map((r) => r.object_key),
		...(images.results as { object_key: string }[]).map((r) => r.object_key),
		...jobKeys,
	]);
	return ok();
}

/** The export's copy, as the person typed it. */
export async function saveExportCopy(
	db: D1Database,
	input: { id: string; copy: ExportCopy },
	editor: string,
): Promise<Result> {
	const result = await db
		.prepare(
			"UPDATE resize_exports SET copy = ?, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(JSON.stringify(input.copy), nowIso(), editor, input.id)
		.run();
	return result.meta.changes ? ok() : fail("not_found", "Export not found.");
}

/**
 * The export's disclaimer language and AI label. The AI label is always
 * the person's choice (owner, 2026-10-28), never switched on for them.
 */
export async function setExportDisclaimer(
	db: D1Database,
	input: { id: string; variant: string; aiLabel: boolean },
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare(
			"SELECT market_id, brand_id, channel FROM resize_exports WHERE id = ?",
		)
		.bind(input.id)
		.first<{ market_id: string; brand_id: string; channel: Channel }>();
	if (!row) return fail("not_found", "Export not found.");
	const { variants } = await adCompliance(
		db,
		row.market_id,
		row.channel,
		row.brand_id,
	);
	if (!variants.some((v) => v.variant === input.variant))
		return fail("validation", "Pick one of the market's approved disclaimers.");
	await db
		.prepare(
			`UPDATE resize_exports SET disclaimer_variant = ?, ai_label = ?, updated_at = ?, updated_by = ?
			WHERE id = ?`,
		)
		.bind(input.variant, input.aiLabel ? 1 : 0, nowIso(), editor, input.id)
		.run();
	return ok();
}

// Painting out ------------------------------------------------------------------

interface ImageRow {
	id: string;
	object_key: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
}

/** What a format of a channel shows: its painted-out art, else the upload. */
async function artFor(
	db: D1Database,
	row: ResizeRow,
	layout: StaticSettings,
	format: FormatId,
): Promise<ImageRow> {
	const imageId = layout.formatArt?.[format];
	if (imageId) {
		const image = await db
			.prepare(
				"SELECT id, object_key, mime_type, byte_size, width, height FROM resize_images WHERE id = ? AND resize_id = ?",
			)
			.bind(imageId, row.id)
			.first<ImageRow>();
		if (image) return image;
	}
	return {
		id: row.id,
		object_key: row.object_key,
		mime_type: row.mime_type,
		byte_size: row.byte_size,
		width: row.width,
		height: row.height,
	};
}

/**
 * Paints the design out where it leaves gaps in one format of a channel,
 * exactly as in static campaigns: Bria Expand keeps the design as placed,
 * at its own resolution, and fills the rest of the frame. The format then
 * shows the new picture, placed so the ad looks as it did with the gaps
 * filled; the image is kept for the resize, so every export uses it.
 */
export async function expandResizeFormat(
	db: D1Database,
	bucket: R2Bucket,
	input: { id: string; channel: Channel; format: FormatId },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ imageId: string }>> {
	if (!deps.falKey)
		return fail(
			"upstream",
			"Expanding art isn't set up: add the FAL_KEY secret to the Worker.",
		);
	const row = await resizeRow(db, input.id);
	if (!row) return fail("not_found", "Resize not found.");
	if (row.kind === "video")
		return fail(
			"validation",
			"Expanding a video with AI comes next. Crop it for now: drag and size it in the format.",
		);
	if (
		!(RESIZE_FORMATS[input.channel] as readonly FormatId[]).includes(
			input.format,
		)
	)
		return fail("validation", "That format isn't made for this channel.");
	const format = await db
		.prepare("SELECT width, height FROM ad_formats WHERE id = ?")
		.bind(input.format)
		.first<{ width: number; height: number }>();
	if (!format) return fail("not_found", "Format not found.");
	const layouts = parseResizeLayouts(row.layouts);
	const layout = layoutOf(layouts, input.channel);
	const source = await artFor(db, row, layout, input.format);
	const sw = source.width ?? format.width;
	const sh = source.height ?? format.height;
	// Beside YouTube's panel only the picture's side is painted (about 1:1
	// to 5:4), never the whole 16:9.
	const window = artWindow(format, panelFor(layout, input.format));
	const placed = artPlacement(
		{ width: sw, height: sh },
		format,
		staticTweaksFor(layout, input.format),
		window,
	);
	if (!leavesGaps(placed, format, window))
		return fail("validation", "The design already fills this format.");
	const plan = expansionFor(placed, format, window);
	const k = Math.min(
		sw / placed[2],
		FIT_MAX / Math.max(plan.canvas[0], plan.canvas[1]),
	);
	const px = (v: number) => Math.round(v * k);
	const canvas: [number, number] = [px(plan.canvas[0]), px(plan.canvas[1])];
	const object = await bucket.get(source.object_key);
	if (!object) return fail("not_found", "The design can't be read.");
	const imageId = newId();
	let key: string;
	try {
		const url = await fal.upload(
			deps.falKey,
			await object.arrayBuffer(),
			source.mime_type,
			`resize-${source.id}.${MIME_EXT[source.mime_type] ?? "png"}`,
			deps.fetcher,
		);
		const fileUrl = await fal.run(
			deps.falKey,
			EXPAND_MODEL,
			{
				image_url: url,
				canvas_size: canvas,
				original_image_size: [px(plan.art[2]), px(plan.art[3])],
				original_image_location: [px(plan.art[0]), px(plan.art[1])],
				prompt: FIT_PROMPT,
				negative_prompt: "text, letters, logo, watermark, frame, border",
			},
			deps.fetcher,
		);
		const file = await (deps.fetcher ?? fetch)(fileUrl);
		if (!file.ok)
			throw new UpstreamError(
				`Fetching the expanded art failed (${file.status}).`,
			);
		const bytes = new Uint8Array(await file.arrayBuffer());
		const info = imageInfo(bytes);
		const mime = info?.mime ?? "image/png";
		key = `resizes/${row.id}/expanded/${imageId}.${MIME_EXT[mime]}`;
		await stage(db, key, "resize image pending").run();
		try {
			await bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
		} catch (error) {
			await bestEffortDelete(db, bucket, [key]);
			throw error;
		}
		await db.batch([
			db
				.prepare(
					`INSERT INTO resize_images (id, resize_id, format_id, model, object_key, mime_type,
						byte_size, width, height, created_at, created_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					imageId,
					row.id,
					input.format,
					EXPAND_MODEL,
					key,
					mime,
					bytes.byteLength,
					info?.width ?? canvas[0],
					info?.height ?? canvas[1],
					nowIso(),
					editor,
				),
			unstage(db, key),
		]);
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	// The format shows the new picture where the old one was. Read again:
	// the person may have saved meanwhile.
	const fresh = await resizeRow(db, row.id);
	const freshLayouts = parseResizeLayouts(fresh?.layouts ?? null);
	const current = layoutOf(freshLayouts, input.channel);
	const next: StaticSettings = {
		...current,
		formatArt: { ...current.formatArt, [input.format]: imageId },
		[input.format]: { ...current[input.format], ...plan.tweaks },
	};
	await db
		.prepare(
			"UPDATE resizes SET layouts = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(
			JSON.stringify({ ...freshLayouts, [input.channel]: next }),
			nowIso(),
			editor,
			row.id,
		)
		.run();
	return ok({ imageId });
}

export async function getResizeImageFile(db: D1Database, id: string) {
	return db
		.prepare("SELECT object_key, mime_type FROM resize_images WHERE id = ?")
		.bind(id)
		.first<{ object_key: string; mime_type: string }>();
}

// Specs --------------------------------------------------------------------------

interface ExportRow {
	id: string;
	resize_id: string;
	brand_id: string;
	brand_name: string;
	market_id: string;
	market_code: string;
	channel: Channel;
	formats: string | null;
	copy: string;
	disclaimer_variant: string | null;
	ai_label: number;
}

const exportRow = (db: D1Database, id: string) =>
	db
		.prepare(
			`SELECT e.id, e.resize_id, e.brand_id, b.name AS brand_name, e.market_id, m.code AS market_code,
				e.channel, e.formats, e.copy, e.disclaimer_variant, e.ai_label
			FROM resize_exports e JOIN brands b ON b.id = e.brand_id JOIN markets m ON m.id = e.market_id
			WHERE e.id = ?`,
		)
		.bind(id)
		.first<ExportRow>();

/** "Betinia DK PSMM", to say which export a problem belongs to. */
export const exportLabel = (e: {
	brand_name: string;
	market_code: string;
	channel: Channel;
}) =>
	`${e.brand_name} ${e.market_code.toUpperCase()} ${e.channel.toUpperCase()}`;

/**
 * One spec per format of the export's channel from the saved state, or
 * what's missing. The editor previews these props (with its unsaved
 * changes on top); the renderer draws them with the static ads' template.
 */
export async function buildExportSpecs(
	db: D1Database,
	exportId: string,
	imageFormat: "png" | "jpeg" = "png",
	/** Previews skip checks that only matter for the files. */
	forFiles = true,
): Promise<Result<ResizeSpec[]>> {
	const e = await exportRow(db, exportId);
	if (!e) return fail("not_found", "Export not found.");
	const row = await resizeRow(db, e.resize_id);
	if (!row) return fail("not_found", "Resize not found.");
	const channel = e.channel;
	const layout = layoutOf(parseResizeLayouts(row.layouts), channel);
	const copy = parseExportCopy(e.copy);
	const problems: string[] = [];
	const files: StaticRenderSpec["files"] = {};
	const ref = (r: Pick<FileRow, "object_key" | "mime_type" | "byte_size">) => {
		const name = fileName(r.object_key, r.mime_type);
		files[name] = { key: r.object_key, mime: r.mime_type, bytes: r.byte_size };
		return FILE_PREFIX + name;
	};
	const image = (r: FileRow): RenderImage => ({
		url: ref(r),
		width: r.width ?? 0,
		height: r.height ?? 0,
	});

	const { kit, kitRow, fonts, styles, offerArt } = await brandRender(
		db,
		e.brand_id,
		ref,
	);
	const version: LogoVersion = layout.logo ?? "light";
	const other: LogoVersion = version === "light" ? "dark" : "light";
	const logoFile =
		kit?.files.find((f) => f.kind === LOGO_KIND[version]) ??
		kit?.files.find((f) => f.kind === LOGO_KIND[other]) ??
		null;
	const logoRow = logoFile ? kitRow.get(logoFile.id) : undefined;
	const spinsIconFile =
		kit?.files.find((f) => f.kind === "free_spins_icon") ?? null;
	const spinsIconRow = spinsIconFile ? kitRow.get(spinsIconFile.id) : undefined;
	if (!logoRow)
		problems.push(
			`${e.brand_name} has no logo yet. An admin adds it under Brands.`,
		);

	const formats = exportFormats(channel, e.formats);
	const compliance = await adCompliance(db, e.market_id, channel, e.brand_id);
	const disclaimer = pickDisclaimer(compliance.variants, e.disclaimer_variant);
	// YouTube takes PGM's own disclaimer in the same language, else OSMM's.
	const pgm = formats.includes("youtube")
		? await adCompliance(db, e.market_id, "pgm", e.brand_id)
		: null;
	const pgmDisclaimer = pgm
		? pickDisclaimer(pgm.variants, e.disclaimer_variant)
		: null;
	const disclaimerOf = (id: FormatId) =>
		id === "youtube" ? pgmDisclaimer : disclaimer;
	const wantsAiLabel = e.ai_label === 1 && compliance.usesAiLabel;
	const madeWithout = formats.filter((id) => !disclaimerOf(id));
	if (forFiles && madeWithout.length)
		problems.push(
			"This market has no approved disclaimer for this channel yet. An admin adds one under Compliance.",
		);
	const rules = await getMarketRules(db, e.market_id);
	const withOffer = offerAllowed(channel, rules);
	// A still shows the offer by the market's rules unless the person chose.
	const stillOffer =
		channel === "psmm" &&
		(copy.style ?? (withOffer ? "offer" : "copy")) === "offer";
	const limit = await getWinLimit(db, e.market_id, channel);
	const offerLayouts = kit?.brand.offerLayouts ?? null;
	const isVideo = row.kind === "video";
	const seconds = (row.duration_ms ?? 1000) / 1000;
	// A video's texts: the channel's blocks with this export's words. An
	// offer block shows as the offer even where the market's rules say no
	// offer: the editor warns, the person decides (owner, 2026-10-28).
	const blocks = isVideo ? blocksOf(layout, channel, withOffer, seconds) : [];
	const blockWords = blocks.map((b) => ({
		block: b,
		words: wordsOf(copy, b.id),
		offer: channel === "psmm" && b.style === "offer",
	}));
	if (forFiles) {
		const allWords: string[] = [];
		if (isVideo) {
			for (const { block, words, offer } of blockWords) {
				const list =
					offer && words.offer
						? Object.values(words.offer)
						: (words.lines ?? []);
				if (offer && !words.offer?.top.trim())
					problems.push(
						`${blockLabel(blocks, block.id)}: write the welcome offer.`,
					);
				else if (!offer && !list.some((w) => w.trim()))
					problems.push(`${blockLabel(blocks, block.id)}: write the copy.`);
				allWords.push(...list);
			}
		} else {
			const words =
				stillOffer && copy.offer
					? Object.values(copy.offer)
					: (copy.lines ?? []);
			if (stillOffer && !copy.offer?.top.trim())
				problems.push("Write the welcome offer.");
			else if (!stillOffer && !words.some((w) => w.trim()))
				problems.push("Write the copy.");
			allWords.push(...words);
		}
		problems.push(
			...placeholderProblems(allWords),
			...copyProblems(rules, allWords, showsWin(limit)),
		);
		if (wantsAiLabel && !compliance.aiLabel)
			problems.push(
				"No AI label image is uploaded. An admin adds it under Compliance, or switch the AI label off.",
			);
	}
	const gameLogos =
		row.game_id && row.show_game_logo === 1
			? await manifestLogos(db, row.game_id, row.game_logo_id)
			: null;

	const panelColor = formats.includes("youtube")
		? await getBrandPanelColor(db, e.brand_id)
		: null;
	const { results: formatRows } = await db
		.prepare("SELECT id, width, height, zones FROM ad_formats")
		.all<{ id: FormatId; width: number; height: number; zones: string }>();

	if (problems.length) return fail("validation", problems.join(" "), problems);
	if (!logoRow || (forFiles && madeWithout.length))
		return fail("validation", "Something the ads need is missing.");

	const logo = image(logoRow);
	const trim = new Set([logo.url.slice(FILE_PREFIX.length)]);
	const trimmed = (r: FileRow) => {
		const img = image(r);
		trim.add(img.url.slice(FILE_PREFIX.length));
		return img;
	};
	const base = `${slug(row.name) || "resize"}_${slug(e.brand_name)}_${slug(e.market_code)}`;
	const ext = imageFormat === "jpeg" ? "jpg" : "png";
	const badges = compliance.badges.map((b) => image(b));
	const specs: ResizeSpec[] = [];
	const offerOf = (words: {
		offer: OfferInput | null;
		offerLayout?: OfferLayoutId;
	}) =>
		words.offer
			? {
					text: offerForBrand(words.offer, offerLayouts),
					layout: offerLayoutFor(words.offerLayout, offerLayouts),
					icon:
						spinsIconRow &&
						offerForBrand(words.offer, offerLayouts).spins?.trim()
							? trimmed(spinsIconRow)
							: null,
				}
			: null;
	for (const id of formats) {
		const zoneChannel = zoneChannelOf(channel, id);
		const format = formatRows.find((f) => f.id === id);
		const z = format
			? validZones(id, parseZones(format.zones), zoneChannel)
			: null;
		if (!format || !z) continue;
		const extendable = id === "portrait" || id === "square" || id === "youtube";
		const formatDisclaimer = disclaimerOf(id);
		const sidePanel = panelFor(layout, id);
		// A video shows the upload, or in a format it doesn't fill, the
		// painted-out video the person picked with the upload drawn over it.
		const upload = {
			id: row.id,
			object_key: row.object_key,
			mime_type: row.mime_type,
			byte_size: row.byte_size,
			width: row.width,
			height: row.height,
		};
		const jobId = isVideo && extendable ? layout.formatVideo?.[id] : undefined;
		const painted = jobId ? await doneVideoJob(db, row.id, jobId) : null;
		const [pw, ph] = painted ? outputSize(painted.aspect) : [0, 0];
		const art = painted?.object_key
			? {
					id: painted.id,
					object_key: painted.object_key,
					mime_type: painted.mime_type ?? "video/mp4",
					byte_size: painted.byte_size ?? 1,
					width: pw,
					height: ph,
				}
			: isVideo
				? upload
				: await artFor(db, row, layout, id);
		const overlay =
			painted &&
			row.width &&
			row.height &&
			extendable &&
			layout.keepOriginal?.[id]
				? {
						url: image(upload).url,
						rect: sourceRect(
							{ width: row.width, height: row.height },
							painted.aspect,
						),
					}
				: null;
		// A market's warning box (Spain) takes its place in the format; the
		// formats of an export carry its warnings in turn.
		const boxed = boxedFormat(
			renderFormatOf(id, format, z),
			compliance.warnings,
			specs.length,
		);
		const props: StaticProps = {
			format: boxed.format,
			channel: zoneChannel,
			brand: {
				name: e.brand_name,
				logo,
				fonts,
				styles,
				...(offerArt && { offerArt }),
			},
			art: image(art),
			gameLogo: gameLogos?.square ? trimmed(gameLogos.square) : null,
			copy: isVideo || stillOffer ? ["", ""] : (copy.lines ?? ["", ""]),
			offer: !isVideo && stillOffer ? offerOf(copy) : null,
			disclaimer: {
				text: formatDisclaimer?.body ?? "",
				badge: badges[0] ?? null,
				badges,
				...badgeScaleFor(compliance.badgeSizes, id),
				...boxed.disclaimer,
			},
			aiLabel:
				wantsAiLabel && compliance.aiLabel ? image(compliance.aiLabel) : null,
			win: null,
			tweaks: staticTweaksFor(layout, id),
			...(sidePanel && {
				panel: { ...sidePanel, color: panelColor ?? PANEL.color },
			}),
		};
		const texts = isVideo
			? blockWords.map(({ block, words, offer }) => ({
					id: block.id,
					copy: (offer ? ["", ""] : (words.lines ?? ["", ""])) as [
						string,
						string,
					],
					offer: offer ? offerOf(words) : null,
					tweaks: blockTweaks(block, id),
					timing: {
						in: block.in,
						out: block.out,
						inAnim: block.inAnim,
						outAnim: block.outAnim,
					},
				}))
			: null;
		// A painted-out video's sound is the upload's.
		const sound = painted ? image(upload).url : null;
		const used = new Set(
			JSON.stringify({ props, overlay, texts, sound })
				.match(/file:[^"]+/g)
				?.map((u) => u.slice(FILE_PREFIX.length)),
		);
		const own = {
			formatId: id,
			files: Object.fromEntries(
				Object.entries(files).filter(([name]) => used.has(name)),
			),
			trim: [...trim].filter((name) => used.has(name)),
		};
		specs.push(
			isVideo
				? {
						...own,
						kind: "resize-video",
						props: {
							...props,
							video: { seconds: (row.duration_ms ?? 1000) / 1000 },
							...(overlay && { overlay }),
							...(sound && { sound }),
							texts,
						},
						filename: `${base}_${zoneChannel}_${id}.mp4`,
					}
				: {
						...own,
						kind: "still",
						props,
						imageFormat,
						filename: `${base}_${zoneChannel}_${id}.${ext}`,
					},
		);
	}
	if (specs.length === 0)
		return fail("validation", "No ad formats are set up.");
	return ok(specs);
}

const previewUrl = (exportId: string, name: string) =>
	`/media/resize-preview/${exportId}/${encodeURIComponent(name)}`;

const toPreview = <T>(
	exportId: string,
	value: T,
	/** Files read through their own route instead (a video seeks a lot). */
	direct: Record<string, string> = {},
): T =>
	JSON.parse(
		JSON.stringify(value).replace(/"file:([^"]+)"/g, (_, name) =>
			JSON.stringify(direct[name] ?? previewUrl(exportId, name)),
		),
	) as T;

/** Every logo version and disclaimer variant the export can switch to. */
async function exportAlternatives(db: D1Database, exportId: string) {
	const e = await exportRow(db, exportId);
	if (!e) return null;
	const files: StaticRenderSpec["files"] = {};
	const image = (r: FileRow): RenderImage => {
		const name = fileName(r.object_key, r.mime_type);
		files[name] = { key: r.object_key, mime: r.mime_type, bytes: r.byte_size };
		return {
			url: FILE_PREFIX + name,
			width: r.width ?? 0,
			height: r.height ?? 0,
		};
	};
	const { results: logoRows } = await db
		.prepare(
			"SELECT kind, object_key, mime_type, byte_size, width, height FROM brand_files WHERE brand_id = ? AND kind IN ('logo_light', 'logo_dark')",
		)
		.bind(e.brand_id)
		.all<FileRow & { kind: string }>();
	const logos: Partial<Record<LogoVersion, RenderImage>> = {};
	for (const version of ["light", "dark"] as const) {
		const r = logoRows.find((l) => l.kind === LOGO_KIND[version]);
		if (r) logos[version] = image(r);
	}
	const compliance = await adCompliance(db, e.market_id, e.channel, e.brand_id);
	const badges = compliance.badges.map((b) => image(b));
	const disclaimers: Record<string, StaticProps["disclaimer"]> = {};
	for (const d of compliance.variants)
		disclaimers[d.variant] = { text: d.body, badge: badges[0] ?? null, badges };
	// YouTube's texts per variant: PGM's own, else OSMM's (the picker's list).
	const pgmDisclaimers: Record<string, StaticProps["disclaimer"]> = {};
	if (exportFormats(e.channel, e.formats).includes("youtube")) {
		const pgm = await adCompliance(db, e.market_id, "pgm", e.brand_id);
		for (const d of compliance.variants) {
			const own = pickDisclaimer(pgm.variants, d.variant);
			if (own)
				pgmDisclaimers[d.variant] = {
					text: own.body,
					badge: badges[0] ?? null,
					badges,
				};
		}
	}
	return {
		files,
		logos,
		disclaimers,
		pgmDisclaimers,
		aiLabel: compliance.aiLabel ? image(compliance.aiLabel) : null,
		trim: Object.values(logos).map((l) => l.url.slice(FILE_PREFIX.length)),
	};
}

/**
 * The export's formats as the editor previews them, with every logo
 * version and disclaimer it can switch to, through authenticated URLs.
 */
export async function exportPreviewSpecs(db: D1Database, exportId: string) {
	const [built, alternatives] = await Promise.all([
		buildExportSpecs(db, exportId, "png", false),
		exportAlternatives(db, exportId),
	]);
	if (!built.ok) return built;
	if (!alternatives) return fail("not_found", "Export not found.");
	const trims = new Set([
		...built.value.flatMap((spec) => spec.trim),
		...alternatives.trim,
	]);
	// A video plays from the upload's own route, which serves byte ranges
	// without building the export's specs on every seek.
	const direct: Record<string, string> = {};
	const resizeId = await resizeOfExport(db, exportId);
	for (const spec of built.value) {
		if (spec.kind !== "resize-video" || !resizeId) continue;
		const art = spec.props.art.url.slice(FILE_PREFIX.length);
		const top = spec.props.overlay?.url.slice(FILE_PREFIX.length);
		// A painted-out video's key ends in its job's id.
		const job = /\/expanded\/([^/.]+)\.[a-z0-9]+$/.exec(
			spec.files[art]?.key ?? "",
		)?.[1];
		if (top) direct[top] = `/media/resizes/${resizeId}`;
		direct[art] = job
			? `/media/resize-video-jobs/${job}`
			: `/media/resizes/${resizeId}`;
	}
	return ok({
		formats: built.value.map((spec) => ({
			formatId: spec.formatId,
			props: toPreview(exportId, spec.props, direct),
		})),
		logos: toPreview(exportId, alternatives.logos),
		disclaimers: toPreview(exportId, alternatives.disclaimers),
		pgmDisclaimers: toPreview(exportId, alternatives.pgmDisclaimers),
		aiLabel: toPreview(exportId, alternatives.aiLabel),
		trim: [...trims].map((name) => previewUrl(exportId, name)),
	});
}

/** A file the export's ads use or can switch to, or null. */
export async function exportPreviewFile(
	db: D1Database,
	exportId: string,
	name: string,
) {
	const [built, alternatives] = await Promise.all([
		buildExportSpecs(db, exportId, "png", false),
		exportAlternatives(db, exportId),
	]);
	if (alternatives?.files[name]) return alternatives.files[name];
	if (!built.ok) return null;
	for (const spec of built.value) if (spec.files[name]) return spec.files[name];
	return null;
}

// Files ---------------------------------------------------------------------------

/** The latest batch of files of each export, in format order. */
export async function getResizeRenders(
	db: D1Database,
	resizeId: string,
): Promise<ResizeRenderView[]> {
	const table = RENDERS[await kindOf(db, resizeId)];
	const { results } = await db
		.prepare(
			`SELECT r.id, r.export_id, r.batch_id, r.format_id, r.file_type, r.status, r.error,
				r.object_key, r.created_at, r.updated_by
			FROM ${table} r
			WHERE r.resize_id = ?1 AND r.batch_id = (
				SELECT l.batch_id FROM ${table} l WHERE l.export_id = r.export_id
				ORDER BY l.created_at DESC LIMIT 1)
			ORDER BY r.export_id, (SELECT display_order FROM ad_formats f WHERE f.id = r.format_id)`,
		)
		.bind(resizeId)
		.all<{
			id: string;
			export_id: string;
			batch_id: string;
			format_id: FormatId;
			file_type: ResizeRenderView["fileType"];
			status: ResizeRenderView["status"];
			error: string | null;
			object_key: string | null;
			created_at: string;
			updated_by: string;
		}>();
	return results.map((r) => ({
		id: r.id,
		exportId: r.export_id,
		batchId: r.batch_id,
		formatId: r.format_id,
		fileType: r.file_type,
		status: r.status,
		error: r.error,
		mediaUrl: r.object_key ? `/media/resize-renders/${r.id}` : null,
		downloadUrl: r.object_key
			? `/media/resize-renders/${r.id}?download=1`
			: null,
		createdAt: r.created_at,
		createdBy: r.updated_by,
	}));
}

export async function getResizeRenderFile(db: D1Database, id: string) {
	return db
		.prepare(
			`SELECT object_key, file_type, json_extract(spec, '$.filename') AS filename
			FROM resize_renders WHERE id = ?1 AND status = 'done'
			UNION ALL
			SELECT object_key, file_type, json_extract(spec, '$.filename') AS filename
			FROM resize_video_renders WHERE id = ?1 AND status = 'done'`,
		)
		.bind(id)
		.first<{
			object_key: string;
			file_type: ResizeRenderView["fileType"];
			filename: string;
		}>();
}

/**
 * Every finished file of the resize's latest batches, one folder per
 * export, for the ZIP; or one export's alone.
 */
export async function getResizeZipFiles(
	db: D1Database,
	resizeId: string,
	exportId?: string,
) {
	const renders = (await getResizeRenders(db, resizeId)).filter(
		(r) => r.status === "done" && (!exportId || r.exportId === exportId),
	);
	if (renders.length === 0) return [];
	const table = RENDERS[await kindOf(db, resizeId)];
	const { results } = await db
		.prepare(
			`SELECT r.id, r.object_key, json_extract(r.spec, '$.filename') AS filename,
				b.name AS brand_name, m.code AS market_code, e.channel
			FROM ${table} r
			JOIN resize_exports e ON e.id = r.export_id
			JOIN brands b ON b.id = e.brand_id JOIN markets m ON m.id = e.market_id
			WHERE r.id IN (SELECT value FROM json_each(?))`,
		)
		.bind(JSON.stringify(renders.map((r) => r.id)))
		.all<{
			id: string;
			object_key: string;
			filename: string;
			brand_name: string;
			market_code: string;
			channel: Channel;
		}>();
	const name = await db
		.prepare("SELECT name FROM resizes WHERE id = ?")
		.bind(resizeId)
		.first<{ name: string }>();
	return results.map((r) => ({
		object_key: r.object_key,
		path: exportId ? r.filename : `${slug(exportLabel(r))}/${r.filename}`,
		zipName: `${slug(name?.name ?? "") || "resize"}.zip`,
	}));
}

/**
 * Queues one file per format for each export asked for (every export when
 * none are named) and wakes the render Worker. Nothing is queued while an
 * export has something to fix; the problems say which export.
 */
export async function startResizeRenders(
	db: D1Database,
	input: {
		id: string;
		exportIds?: string[];
		fileType: "png" | "jpeg";
	},
	editor: string,
	renderer: StillRenderer | null,
): Promise<Result<{ batchId: string; files: number }>> {
	if (!renderer)
		return fail(
			"upstream",
			"Rendering isn't set up: deploy the render Worker (render/) and bind it as RENDERER.",
		);
	const row = await resizeRow(db, input.id);
	if (!row) return fail("not_found", "Resize not found.");
	const table = RENDERS[row.kind];
	// A video's files are MP4s whatever the still file type picked.
	const fileType = row.kind === "video" ? "mp4" : input.fileType;
	const { results: all } = await db
		.prepare(
			`SELECT e.id, b.name AS brand_name, m.code AS market_code, e.channel
			FROM resize_exports e JOIN brands b ON b.id = e.brand_id JOIN markets m ON m.id = e.market_id
			WHERE e.resize_id = ? ORDER BY b.name COLLATE NOCASE, m.name COLLATE NOCASE, e.channel`,
		)
		.bind(input.id)
		.all<{
			id: string;
			brand_name: string;
			market_code: string;
			channel: Channel;
		}>();
	const wanted = input.exportIds ? new Set(input.exportIds) : null;
	const chosen = wanted ? all.filter((e) => wanted.has(e.id)) : all;
	if (chosen.length === 0)
		return fail("validation", "Add a brand and market first.");
	const busy = await db
		.prepare(
			`SELECT 1 AS busy FROM ${table} WHERE status IN ('queued', 'rendering')
			AND export_id IN (SELECT value FROM json_each(?)) LIMIT 1`,
		)
		.bind(JSON.stringify(chosen.map((e) => e.id)))
		.first();
	if (busy) return fail("validation", "The files are already being made.");
	const problems: string[] = [];
	const queued: { exportId: string; spec: ResizeSpec }[] = [];
	for (const e of chosen) {
		const specs = await buildExportSpecs(db, e.id, input.fileType);
		if (!specs.ok) {
			const label = exportLabel(e);
			for (const p of specs.details ?? [specs.message])
				problems.push(`${label}: ${p}`);
			continue;
		}
		for (const spec of specs.value) queued.push({ exportId: e.id, spec });
	}
	if (problems.length) return fail("validation", problems.join(" "), problems);
	const batchId = newId();
	const now = nowIso();
	await db.batch(
		queued.map(({ exportId, spec }, i) =>
			db
				.prepare(
					`INSERT INTO ${table} (id, resize_id, export_id, batch_id, format_id, file_type,
						status, spec, created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
				)
				.bind(
					newId(),
					input.id,
					exportId,
					batchId,
					spec.formatId,
					fileType,
					JSON.stringify(spec),
					// Keeps the order for the queue.
					new Date(Date.parse(now) + i).toISOString(),
					now,
					editor,
				),
		),
	);
	try {
		if (!renderer.startStills) throw new Error("startStills is missing");
		await renderer.startStills(input.id);
	} catch (error) {
		await db
			.prepare(
				`UPDATE ${table} SET status = 'failed', error = ?, updated_at = ? WHERE batch_id = ? AND status = 'queued'`,
			)
			.bind("The renderer couldn't be reached.", nowIso(), batchId)
			.run();
		console.error("resize render start failed", error);
		return fail("upstream", "The renderer couldn't be reached.");
	}
	return ok({ batchId, files: queued.length });
}
