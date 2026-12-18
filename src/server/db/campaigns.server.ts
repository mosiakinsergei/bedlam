import { z } from "zod";
import {
	rulesChannel,
	type Version,
	versionOf,
} from "#/features/automation/formats";
import {
	showsWin,
	suggestWinAmount,
	type WinRule,
	winAmountProblem,
} from "#/features/automation/win-limits";
import {
	type CampaignModels,
	type ImageModelId,
	imageModelId,
	type VideoModelId,
	videoModelId,
} from "#/features/campaigns/ai-models";
import { heroCandidates } from "#/features/campaigns/hero";
import {
	campaignProgress,
	type ProgressFacts,
} from "#/features/campaigns/progress";
import {
	parseRenderSettings,
	type RenderSettings,
} from "#/features/campaigns/render-settings";
import type {
	AutomationModels,
	CampaignInput,
	ModelsInput,
} from "#/features/campaigns/schemas";
import {
	type CampaignScript,
	campaignScript,
	gameplayProblems,
	type HookApproach,
	pickGameplay,
	resolveGameplay,
	type ScriptCharacter,
	scriptIssue,
	scriptProblems,
	suggestGameplay,
} from "#/features/campaigns/script";
import {
	type MarketRules,
	NO_RULES,
	visualRulesSentence,
} from "#/features/compliance/rules";
import { type ManifestBody, manifestBody } from "#/features/manifest/schema";
import {
	type GameSlotSetup,
	methodChoice,
	type SlotMethod,
} from "#/features/slot-studio/method";
import { GENERATION_LIMIT_MS, overdueReason } from "#/lib/generation-limit";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import * as fal from "../ai/fal.server";
import {
	chatJson,
	generateImage,
	parseJsonReply,
	UpstreamError,
} from "../ai/openrouter.server";
import { hookClipInput } from "../ai/video-input";
import {
	buildClipTakesMessages,
	buildScriptMessages,
	buildStillsMessages,
	type ScriptContext,
	toDataUrl,
} from "../campaigns/prompt.server";
import {
	bestEffortDelete,
	referenceImage,
	stage,
	unstage,
} from "../storage/assets.server";
import { getMarketRules } from "./market-rules.server";
import { slotImageChoices } from "./slot-images.server";
import {
	clearGuards,
	guard,
	isGuardFailure,
	isMissingSchema,
	newId,
	nowIso,
	unlessMissing,
} from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * Ad campaigns for the automation pilot: a game for one brand, market and
 * channel; the script an LLM writes from the game's manifest, which a person
 * edits whenever they like (no approval, owner 2026-10-23); then the fal.ai
 * jobs that make the hook's character clip, once a script exists.
 */

export interface AiDeps {
	openrouterKey: string;
	falKey: string;
	fetcher?: typeof fetch;
	/** A cut-out was stored: its After Effects copy can be made now. */
	onCutoutStored?: (key: string) => Promise<void>;
}

type JobKind = "character_image" | "hook_clip";
/**
 * Tall: the vertical original. Wide: its 16:9 (3:2 for stills) version,
 * made only for the YouTube PGM version (1200x628 in older campaigns).
 */
export type JobAspect = "tall" | "wide";
/** Hook: the opening shot. Packshot: a still composed for the closing shot. */
export type JobRole = "hook" | "packshot";
type JobStatus = "queued" | "running" | "done" | "failed";

interface CampaignRow {
	id: string;
	game_id: string;
	brand_id: string;
	market_id: string;
	channel: "osmm" | "psmm";
	/** 0: nobody chose OSMM or PSMM yet; `channel` is the layout previewed. */
	channel_chosen: number;
	/** When the YouTube PGM version was added (0046); null or absent: none. */
	pgm_at?: string | null;
	/** 1: the editors show the PGM version (0046). */
	pgm_shown?: number | null;
	/** The slot method a person chose (0049); null or absent: the game's default. */
	slot_method?: SlotMethod | null;
	/** 'acts': a video in acts, for live casino games (0058); else the slot video. */
	video_kind?: string | null;
	win_amount: number;
	brief: string;
	manifest_id: string | null;
	script: string | null;
	script_model: string | null;
	script_written_at: string | null;
	revision: number;
	render_settings: string | null;
	image_model: string | null;
	video_model: string | null;
	starts_with: "static" | "video";
	focus: "character" | "slot" | null;
	hero_asset_id: string | null;
	parent_id: string | null;
	created_at: string;
	updated_at: string;
	updated_by: string;
	game_name: string;
	game_slug: string;
	brand_name: string;
	market_code: string;
	market_name: string;
	/** From win_limits; null when the market has no rule. */
	shows_win: number | null;
	min_amount: number | null;
	max_amount: number | null;
}

interface JobRow {
	id: string;
	campaign_id: string;
	kind: JobKind;
	aspect: JobAspect;
	role: JobRole;
	model: string;
	request_id: string | null;
	status_url: string | null;
	response_url: string | null;
	status: JobStatus;
	error: string | null;
	object_key: string | null;
	mime_type: string | null;
	byte_size: number | null;
	selected: number;
	prompt: string | null;
	parent_job_id: string | null;
	request: string | null;
	created_at: string;
	updated_at: string;
}

export interface JobView {
	id: string;
	kind: JobKind;
	aspect: JobAspect;
	role: JobRole;
	model: string;
	status: JobStatus;
	error: string | null;
	mediaUrl: string | null;
	mimeType: string | null;
	selected: boolean;
	prompt: string | null;
	/** What it was made from: the concept a packshot or change came from. */
	parentJobId: string | null;
	/** The person's change request, for changed stills. */
	request: string | null;
	createdAt: string;
	updatedAt: string;
}

const toJobView = (r: JobRow): JobView => ({
	id: r.id,
	kind: r.kind,
	aspect: r.aspect,
	role: r.role,
	model: r.model,
	status: r.status,
	error: r.error,
	mediaUrl: r.object_key ? `/media/campaign-jobs/${r.id}` : null,
	mimeType: r.mime_type,
	selected: r.selected === 1,
	prompt: r.prompt,
	parentJobId: r.parent_job_id ?? null,
	request: r.request ?? null,
	createdAt: r.created_at,
	updatedAt: r.updated_at,
});

export function parseScript(value: string | null): CampaignScript | null {
	if (!value) return null;
	const parsed = campaignScript.safeParse(JSON.parse(value));
	return parsed.success ? parsed.data : null;
}

const CAMPAIGN_SELECT = `SELECT c.*, g.name AS game_name, g.slug AS game_slug, b.name AS brand_name,
	m.code AS market_code, m.name AS market_name, w.shows_win, w.min_amount, w.max_amount
	FROM campaigns c JOIN games g ON g.id = c.game_id JOIN brands b ON b.id = c.brand_id
	JOIN markets m ON m.id = c.market_id
	LEFT JOIN win_limits w ON w.market_id = c.market_id AND w.channel = c.channel`;

/** The campaign's on-screen win rule, as the shared helpers take it. */
function winRule(r: CampaignRow): WinRule | null {
	return r.shows_win === null
		? null
		: { showsWin: r.shows_win === 1, min: r.min_amount, max: r.max_amount };
}

function toSummary(r: CampaignRow) {
	return {
		id: r.id,
		gameId: r.game_id,
		brand: { id: r.brand_id, name: r.brand_name },
		market: { id: r.market_id, code: r.market_code, name: r.market_name },
		/** The text layout and disclaimer the editors show and files use. */
		channel: r.channel,
		/**
		 * Whether a person chose OSMM or PSMM. Until then the editors preview
		 * OSMM and files wait for the choice (owner, 2026-10-22).
		 */
		channelChosen: r.channel_chosen !== 0,
		/**
		 * The version the editors show and Render makes: the channel, or
		 * YouTube PGM once added and switched to.
		 */
		version: versionOf(r),
		/** Whether a person added the YouTube (PGM) version. */
		pgm: Boolean(r.pgm_at),
		winAmount: r.win_amount,
		winRule: winRule(r),
		hasScript: r.script !== null,
		startsWith: r.starts_with,
		/**
		 * How the video is made: hook, slot and packshot, or in acts (live
		 * casino games; `campaign-acts.server.ts`).
		 */
		videoKind: r.video_kind === "acts" ? ("acts" as const) : ("slot" as const),
		focus: r.focus,
		/** The character a person picked; null: the AI chooses. */
		heroAssetId: r.hero_asset_id ?? null,
		/** The campaign this one was reused from. */
		parentId: r.parent_id ?? null,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		updatedBy: r.updated_by,
	};
}
export type CampaignSummary = ReturnType<typeof toSummary>;

export async function approvedManifest(db: D1Database, gameId: string) {
	const row = await db
		.prepare(
			"SELECT id, version, body FROM game_manifests WHERE game_id = ? AND status = 'approved'",
		)
		.bind(gameId)
		.first<{ id: string; version: number; body: string }>();
	if (!row) return null;
	const body = manifestBody.safeParse(JSON.parse(row.body));
	return body.success
		? { id: row.id, version: row.version, body: body.data }
		: null;
}

/**
 * The manifest a campaign uses: the game's current one, which follows its
 * files as they are described (owner, 2026-10-15: no approval, no versions
 * to keep up with); the one its script was written against only when the
 * game has none.
 */
export async function campaignManifest(
	db: D1Database,
	gameId: string,
	scriptManifestId: string | null,
) {
	return (
		(await approvedManifest(db, gameId))?.body ??
		(await manifestById(db, scriptManifestId))
	);
}

export async function manifestById(db: D1Database, id: string | null) {
	if (!id) return null;
	const row = await db
		.prepare("SELECT body FROM game_manifests WHERE id = ?")
		.bind(id)
		.first<{ body: string }>();
	if (!row) return null;
	const body = manifestBody.safeParse(JSON.parse(row.body));
	return body.success ? body.data : null;
}

// Pages -----------------------------------------------------------------------

/** Every campaign across games, most recently changed first, for the Campaigns page. */
export async function listCampaigns(db: D1Database) {
	const [[rows, facts, logoRows], setups] = await Promise.all([
		db.batch([
			db.prepare(
				`${CAMPAIGN_SELECT} WHERE g.archived_at IS NULL ORDER BY c.updated_at DESC, c.id LIMIT 500`,
			),
			db.prepare(PROGRESS_SELECT),
			db.prepare(BRAND_LOGO_SELECT),
		]),
		slotSetups(db),
	]);
	const byId = new Map((facts.results as ProgressRow[]).map((f) => [f.id, f]));
	const logos = brandLogos(logoRows.results as BrandLogoRow[]);
	return (rows.results as CampaignRow[]).map((r) => {
		const summary = toSummary(r);
		const slotBuilt =
			methodChoice(setups.get(r.game_id) ?? null, r.slot_method ?? null)
				.initial === "built";
		const progress = campaignProgress(
			toProgressFacts(byId.get(r.id), r, slotBuilt),
		);
		return {
			...summary,
			brand: {
				...summary.brand,
				logo: logos.get(summary.brand.id) ?? { light: null, dark: null },
			},
			game: { id: r.game_id, name: r.game_name, slug: r.game_slug },
			/** Static ads only, or motion (a video, maybe with static ads too). */
			kind:
				progress.kind === "static" ? ("static" as const) : ("motion" as const),
			progress,
		};
	});
}

/**
 * Each game's slot setup, for the method its campaigns use; none before
 * migration 0048 (previews share the database).
 */
async function slotSetups(db: D1Database) {
	const out = new Map<string, GameSlotSetup>();
	const rows = await db
		.prepare(
			"SELECT game_id, default_method, built_available FROM game_slot_setups",
		)
		.all<{
			game_id: string;
			default_method: SlotMethod;
			built_available: number;
		}>()
		.catch(() => null);
	for (const r of rows?.results ?? [])
		out.set(r.game_id, {
			defaultMethod: r.default_method,
			confidence: null,
			reason: null,
			builtAvailable: r.built_available === 1,
		});
	return out;
}

/** Brand kit logos the browser can show inline, for the Campaigns list. */
const BRAND_LOGO_SELECT = `SELECT id, brand_id, kind, revision FROM brand_files
	WHERE kind IN ('logo_light', 'logo_dark') AND inline_preview = 1
	ORDER BY display_order, id`;

interface BrandLogoRow {
	id: string;
	brand_id: string;
	kind: "logo_light" | "logo_dark";
	revision: number;
}

/**
 * Each brand's logos as same-origin, signed-in media URLs: `light` is the
 * kit's logo for dark backgrounds, `dark` the one for light backgrounds.
 */
function brandLogos(rows: readonly BrandLogoRow[]) {
	const out = new Map<string, { light: string | null; dark: string | null }>();
	for (const r of rows) {
		const entry = out.get(r.brand_id) ?? { light: null, dark: null };
		const key = r.kind === "logo_light" ? "light" : "dark";
		entry[key] ??= `/media/brand/${r.id}?variant=inline&v=${r.revision}`;
		out.set(r.brand_id, entry);
	}
	return out;
}

/**
 * What each campaign has recorded, step by step: picks, takes, render
 * batches and anything still queued. Only the latest render batch's
 * failures count; an earlier batch that finished still counts as rendered.
 */
const PROGRESS_SELECT = `SELECT c.id,
	EXISTS (SELECT 1 FROM campaign_jobs j WHERE j.campaign_id = c.id AND j.model <> 'upload')
		OR EXISTS (SELECT 1 FROM campaign_renders r WHERE r.campaign_id = c.id) AS video_work,
	EXISTS (SELECT 1 FROM campaign_jobs j WHERE j.campaign_id = c.id AND j.kind = 'character_image'
		AND j.role = 'hook' AND j.aspect = 'tall' AND j.selected = 1 AND j.status = 'done') AS opening,
	EXISTS (SELECT 1 FROM campaign_jobs j WHERE j.campaign_id = c.id AND j.kind = 'hook_clip'
		AND j.aspect = 'tall' AND j.selected = 1 AND j.status = 'done') AS clip,
	(SELECT count(*) FROM campaign_jobs j WHERE j.campaign_id = c.id AND j.kind = 'hook_clip'
		AND j.aspect = 'tall' AND j.status = 'done') AS clips_done,
	(SELECT count(*) FROM campaign_jobs j WHERE j.campaign_id = c.id AND j.kind = 'hook_clip'
		AND j.aspect = 'tall' AND j.status = 'failed') AS clips_failed,
	(SELECT min(j.created_at) FROM campaign_jobs j WHERE j.campaign_id = c.id
		AND j.status IN ('queued', 'running')) AS jobs_busy_since,
	EXISTS (SELECT 1 FROM campaign_slots s WHERE s.campaign_id = c.id AND s.selected = 1
		AND s.status = 'done' AND s.dismissed_at IS NULL
		AND (s.picked_at IS NOT NULL OR s.parent_id IS NOT NULL)) AS slot_picked,
	(SELECT count(*) FROM campaign_slots s WHERE s.campaign_id = c.id AND s.dismissed_at IS NULL) AS slots,
	(SELECT count(*) FROM campaign_slots s WHERE s.campaign_id = c.id AND s.dismissed_at IS NULL
		AND s.status = 'done') AS slots_done,
	(SELECT count(*) FROM campaign_slots s WHERE s.campaign_id = c.id AND s.dismissed_at IS NULL
		AND s.status = 'failed') AS slots_failed,
	(SELECT min(s.created_at) FROM campaign_slots s WHERE s.campaign_id = c.id
		AND s.dismissed_at IS NULL AND s.status IN ('queued', 'running')) AS slots_busy_since,
	EXISTS (SELECT 1 FROM campaign_renders r WHERE r.campaign_id = c.id GROUP BY r.batch_id
		HAVING sum(r.status = 'done') = count(*)) AS videos_rendered,
	(SELECT count(*) FROM campaign_renders r WHERE r.campaign_id = c.id AND r.status = 'failed'
		AND r.batch_id = (SELECT l.batch_id FROM campaign_renders l WHERE l.campaign_id = c.id
			ORDER BY l.created_at DESC, l.id DESC LIMIT 1)) AS videos_failed,
	(SELECT min(r.created_at) FROM campaign_renders r WHERE r.campaign_id = c.id
		AND r.status IN ('queued', 'rendering')) AS videos_busy_since,
	EXISTS (SELECT 1 FROM campaign_images i WHERE i.campaign_id = c.id AND i.shape = 'tall'
		AND i.selected = 1) AS art,
	EXISTS (SELECT 1 FROM static_renders r WHERE r.campaign_id = c.id GROUP BY r.batch_id
		HAVING sum(r.status = 'done') = count(*)) AS static_rendered,
	(SELECT count(*) FROM static_renders r WHERE r.campaign_id = c.id AND r.status = 'failed'
		AND r.batch_id = (SELECT l.batch_id FROM static_renders l WHERE l.campaign_id = c.id
			ORDER BY l.created_at DESC, l.id DESC LIMIT 1)) AS static_failed,
	(SELECT min(r.created_at) FROM static_renders r WHERE r.campaign_id = c.id
		AND r.status IN ('queued', 'rendering')) AS static_busy_since
	FROM campaigns c JOIN games g ON g.id = c.game_id WHERE g.archived_at IS NULL`;

interface ProgressRow {
	id: string;
	video_work: number;
	opening: number;
	clip: number;
	clips_done: number;
	clips_failed: number;
	jobs_busy_since: string | null;
	slot_picked: number;
	slots: number;
	slots_done: number;
	slots_failed: number;
	slots_busy_since: string | null;
	videos_rendered: number;
	videos_failed: number;
	videos_busy_since: string | null;
	art: number;
	static_rendered: number;
	static_failed: number;
	static_busy_since: string | null;
}

function toProgressFacts(
	f: ProgressRow | undefined,
	r: CampaignRow,
	slotBuilt: boolean,
): ProgressFacts {
	const hasScript = r.script !== null;
	return {
		hasScript,
		// A static campaign stays static until someone works on its video.
		staticOnly: r.starts_with === "static" && f?.video_work !== 1,
		opening: f?.opening === 1,
		clip: f?.clip === 1,
		clipsDone: f?.clips_done ?? 0,
		clipsFailed: f?.clips_failed ?? 0,
		jobsBusySince: f?.jobs_busy_since ?? null,
		slotPicked: f?.slot_picked === 1,
		slotBuilt,
		slots: f?.slots ?? 0,
		slotsDone: f?.slots_done ?? 0,
		slotsFailed: f?.slots_failed ?? 0,
		slotsBusySince: f?.slots_busy_since ?? null,
		videosRendered: f?.videos_rendered === 1,
		videosFailed: f?.videos_failed ?? 0,
		videosBusySince: f?.videos_busy_since ?? null,
		art: f?.art === 1,
		staticRendered: f?.static_rendered === 1,
		staticFailed: f?.static_failed ?? 0,
		staticBusySince: f?.static_busy_since ?? null,
	};
}

export async function getCampaign(db: D1Database, id: string) {
	const row = await db
		.prepare(`${CAMPAIGN_SELECT} WHERE c.id = ?`)
		.bind(id)
		.first<CampaignRow>();
	if (!row) return null;
	const [jobs, disclaimer, models, videoWork] = await db.batch([
		db
			.prepare(
				"SELECT * FROM campaign_jobs WHERE campaign_id = ? ORDER BY created_at DESC",
			)
			.bind(id),
		db
			.prepare(
				// PSMM and PGM without their own disclaimer use the OSMM one.
				`SELECT 1 AS ok FROM disclaimers WHERE market_id = ? AND channel IN (?, 'osmm') AND status = 'approved' LIMIT 1`,
			)
			.bind(row.market_id, rulesChannel(versionOf(row))),
		db.prepare("SELECT * FROM automation_models WHERE id = 1"),
		// As on the Campaigns list: a static campaign stays static until
		// someone works on its video.
		db
			.prepare(
				`SELECT 1 AS ok WHERE EXISTS (SELECT 1 FROM campaign_jobs j WHERE j.campaign_id = ?1 AND j.model <> 'upload')
					OR EXISTS (SELECT 1 FROM campaign_renders r WHERE r.campaign_id = ?1)`,
			)
			.bind(id),
	]);
	const manifest = await campaignManifest(db, row.game_id, row.manifest_id);
	const script = parseScript(row.script);
	const defaults = toModels(models.results[0] as Record<string, unknown>);
	const version = versionOf(row);
	// A market with only PGM texts of its own still has one for PGM.
	const pgmDisclaimer =
		version === "pgm" && disclaimer.results.length === 0
			? (
					await unlessMissing(
						async () =>
							(
								await db
									.prepare(
										"SELECT 1 AS ok FROM pgm_disclaimers WHERE market_id = ? AND status = 'approved' LIMIT 1",
									)
									.bind(row.market_id)
									.all()
							).results,
					)
				).length > 0
			: false;
	return {
		campaign: {
			...toSummary(row),
			kind:
				row.starts_with === "static" && videoWork.results.length === 0
					? ("static" as const)
					: ("motion" as const),
			aiModels: ownModels(row, defaults),
			game: { id: row.game_id, name: row.game_name, slug: row.game_slug },
			brief: row.brief,
			script,
			scriptModel: row.script_model,
			scriptWrittenAt: row.script_written_at,
			revision: row.revision,
			renderSettings: parseRenderSettings(row.render_settings),
		},
		problems: script && manifest ? scriptProblems(script, manifest) : [],
		manifest: manifest
			? {
					assets: manifest.assets.map((a) => ({
						assetId: a.assetId,
						file: a.file,
						role: a.role,
						subject: a.subject,
						hook: a.use_in.includes("hook") || a.role === "character",
						previewUrl: `/media/${a.assetId}?variant=preview`,
					})),
					motion: manifest.motion.map((m) => ({
						motionFileId: m.motionFileId,
						file: m.file,
						device: m.device,
						duration: m.duration,
						wins: m.segments.flatMap((s) => (s.win ? [s.win.start] : [])),
						/** A moment of this video that fits the market's win rule. */
						suggested: (() => {
							const fit = suggestGameplay(
								manifest,
								m.motionFileId,
								showsWin(winRule(row)),
							);
							return fit ? { start: fit.start, end: fit.end } : null;
						})(),
					})),
				}
			: null,
		/**
		 * The video's gameplay moment: a person's pick, an older script's, or
		 * the best spin of the game's videos; with what is wrong with it.
		 */
		gameplay: (() => {
			if (!manifest) return null;
			const withWin = showsWin(winRule(row));
			const resolved = resolveGameplay(
				manifest,
				parseRenderSettings(row.render_settings).gameplay,
				script,
				withWin,
			);
			return resolved
				? {
						...resolved,
						problems: gameplayProblems(manifest, resolved.gameplay, withWin),
						/** What "automatic" picks, for the picker. */
						auto: pickGameplay(manifest, withWin),
					}
				: null;
		})(),
		hasDisclaimer: disclaimer.results.length > 0 || pgmDisclaimer,
		models: defaults,
		jobs: (jobs.results as unknown as JobRow[]).map(toJobView),
	};
}
export type CampaignPage = NonNullable<Awaited<ReturnType<typeof getCampaign>>>;

// Campaign records ----------------------------------------------------------

export async function createCampaign(
	db: D1Database,
	input: CampaignInput,
	editor: string,
): Promise<Result<{ id: string }>> {
	const [game, brand, market] = await db.batch([
		db
			.prepare("SELECT id, category FROM games WHERE id = ?")
			.bind(input.gameId),
		db
			.prepare("SELECT id FROM brands WHERE id = ? AND archived_at IS NULL")
			.bind(input.brandId),
		db
			.prepare("SELECT id, name FROM markets WHERE id = ?")
			.bind(input.marketId),
	]);
	if (!game.results.length) return fail("not_found", "Game not found.");
	if (!brand.results.length) return fail("validation", "Choose a brand.");
	if (!market.results.length) return fail("validation", "Choose a market.");
	// OSMM or PSMM may be left for later (owner, 2026-10-22): the editors
	// preview OSMM until someone chooses.
	const channel = input.channel ?? "osmm";
	const limit = await getWinLimit(db, input.marketId, channel);
	// Static campaigns don't ask for one; a video made from them can change it.
	const winAmount = input.winAmount ?? suggestWinAmount(limit, 0.47);
	const winProblem = winAmountProblem(
		limit,
		winAmount,
		(market.results[0] as { name: string }).name,
	);
	if (winProblem) return fail("validation", winProblem);
	if (
		input.heroAssetId &&
		!(await heroChoices(db, input.gameId)).some(
			(h) => h.assetId === input.heroAssetId,
		)
	)
		return fail("validation", "That character isn't one of this game's.");
	if (
		input.slotAssetId &&
		!(await slotImageChoices(db, input.gameId)).some(
			(c) => c.assetId === input.slotAssetId,
		)
	)
		return fail("validation", "That isn't one of this game's slot images.");
	const id = newId();
	const now = nowIso();
	await db
		.prepare(
			`INSERT INTO campaigns (id, game_id, brand_id, market_id, channel, channel_chosen, win_amount,
				brief, starts_with, focus, hero_asset_id, slot_asset_id, created_at, updated_at, updated_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			id,
			input.gameId,
			input.brandId,
			input.marketId,
			channel,
			input.channel ? 1 : 0,
			winAmount,
			input.brief,
			input.startsWith ?? "video",
			input.startsWith === "static" ? (input.focus ?? "character") : null,
			input.heroAssetId ?? null,
			input.startsWith === "static" && input.focus === "slot"
				? (input.slotAssetId ?? null)
				: null,
			now,
			now,
			editor,
		)
		.run();
	// A live casino game's video is made in acts (owner, 2026-11-10). Before
	// migration 0058 the column is missing and the campaign stays as it was.
	if ((game.results[0] as { category?: string }).category === "live")
		try {
			await db
				.prepare("UPDATE campaigns SET video_kind = 'acts' WHERE id = ?")
				.bind(id)
				.run();
		} catch (error) {
			if (!isMissingSchema(error)) throw error;
		}
	return ok({ id });
}

/**
 * The characters a campaign of this game can be led by, from its approved
 * manifest, characters first, with a preview to show.
 */
export async function heroChoices(db: D1Database, gameId: string) {
	const manifest = (await approvedManifest(db, gameId))?.body;
	if (!manifest) return [];
	// Still images only (models can't take an animated GIF), one per subject.
	const stills = await stillIds(db, gameId);
	const seen = new Set<string>();
	return heroCandidates(manifest.assets)
		.filter((a) => stills.has(a.assetId))
		.filter((a) => !seen.has(a.subject) && Boolean(seen.add(a.subject)))
		.map((a) => ({
			assetId: a.assetId,
			subject: a.subject,
			role: a.role,
			previewUrl: `/media/${a.assetId}?variant=preview`,
		}));
}

/** The game's assets stored as still images a model takes as references. */
async function stillIds(db: D1Database, gameId: string) {
	const { results } = await db
		.prepare(
			"SELECT id FROM assets WHERE game_id = ? AND download_only = 0 AND mime_type IN ('image/png', 'image/jpeg', 'image/webp')",
		)
		.bind(gameId)
		.all<{ id: string }>();
	return new Set(results.map((r) => r.id));
}

/**
 * An asset as a model reference, or, when it can't be sent (an animated
 * GIF, an oversized JPEG), another version of the same subject and role
 * that can: Big Bass Splash's first fisherman is a GIF, its next a PNG.
 */
export async function referenceFor(
	db: D1Database,
	bucket: R2Bucket,
	manifest: ManifestBody,
	assetId: string,
	gameId: string,
	maxBytes?: number,
): Promise<{ assetId: string; url: string } | null> {
	const asset = manifest.assets.find((a) => a.assetId === assetId);
	const versions = [
		assetId,
		...manifest.assets
			.filter(
				(a) =>
					asset &&
					a.assetId !== assetId &&
					a.subject === asset.subject &&
					a.role === asset.role,
			)
			.map((a) => a.assetId),
	];
	for (const id of versions) {
		const url = await assetDataUrl(db, bucket, id, gameId, maxBytes);
		if (url) return { assetId: id, url };
	}
	return null;
}

/**
 * A person's pick of the character that leads the campaign (or null to let
 * the AI choose). With `rewrite` and a script written, the script goes back
 * to draft and is written again around the new character, since its hook,
 * prompts and stills follow the character.
 */
export async function setHero(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		id: string;
		revision: number;
		heroAssetId: string | null;
		rewrite: boolean;
	},
	editor: string,
	deps: AiDeps,
): Promise<Result<{ problems: string[] }>> {
	const row = await db
		.prepare(`${CAMPAIGN_SELECT} WHERE c.id = ?`)
		.bind(input.id)
		.first<CampaignRow>();
	if (!row) return fail("not_found", "Campaign not found.");
	if (
		input.heroAssetId &&
		!(await heroChoices(db, row.game_id)).some(
			(h) => h.assetId === input.heroAssetId,
		)
	)
		return fail("validation", "That character isn't one of this game's.");
	const now = nowIso();
	const rewrite = input.rewrite && row.script !== null;
	const saved = await guarded(db, input, editor, [
		db
			.prepare(
				`UPDATE campaigns SET hero_asset_id = ?, revision = revision + 1, updated_at = ?, updated_by = ?
				WHERE id = ?`,
			)
			.bind(input.heroAssetId, now, editor, input.id),
	]);
	if (!saved.ok) return saved;
	if (!rewrite) return ok({ problems: [] });
	return writeScript(
		db,
		bucket,
		{ id: input.id, revision: input.revision + 1 },
		editor,
		deps,
	);
}

/**
 * Win amount and/or brief. The script stays as it is: people rewrite it when
 * they want it to follow a new brief (owner, 2026-10-23: no approval). An
 * amount outside the market's rule is the person's call: the Slot section
 * warns, nothing refuses it (owner, 2026-10-28).
 */
export async function updateCampaign(
	db: D1Database,
	input: { id: string; revision: number; winAmount?: number; brief?: string },
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare(`${CAMPAIGN_SELECT} WHERE c.id = ?`)
		.bind(input.id)
		.first<CampaignRow>();
	if (!row) return fail("not_found", "Campaign not found.");
	return guarded(db, input, editor, [
		db
			.prepare(
				`UPDATE campaigns SET win_amount = ?, brief = ?,
					revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
			)
			.bind(
				input.winAmount ?? row.win_amount,
				input.brief ?? row.brief,
				nowIso(),
				editor,
				input.id,
			),
	]);
}

/** The person's adjustments to the rendered videos. */
export async function saveRenderSettings(
	db: D1Database,
	input: { id: string; revision: number; settings: RenderSettings },
	editor: string,
): Promise<Result> {
	const empty = Object.values(input.settings).every(
		(t) => !t || Object.keys(t).length === 0,
	);
	return guarded(db, input, editor, [
		db
			.prepare(
				`UPDATE campaigns SET render_settings = ?, revision = revision + 1, updated_at = ?,
					updated_by = ? WHERE id = ?`,
			)
			.bind(
				empty ? null : JSON.stringify(input.settings),
				nowIso(),
				editor,
				input.id,
			),
	]);
}

async function guarded(
	db: D1Database,
	input: { id: string; revision: number },
	_editor: string,
	statements: D1PreparedStatement[],
	condition = "",
): Promise<Result> {
	try {
		await db.batch([
			guard(
				db,
				`EXISTS (SELECT 1 FROM campaigns WHERE id = ? AND revision = ?${condition})`,
				input.id,
				input.revision,
			),
			...statements,
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

// Script --------------------------------------------------------------------

const MAX_IMAGES = { copy: 6, reference: 3, gameArt: 5 };
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const PROMPT_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function imageUrls(
	db: D1Database,
	bucket: R2Bucket,
	brandId: string,
	variant: "copy" | "ad",
	limit: number,
) {
	const { results } = await db
		.prepare(
			`SELECT object_key, mime_type FROM brand_files
			WHERE brand_id = ? AND kind = 'reference' AND ${variant === "copy" ? "variant = 'copy'" : "variant IS NULL"}
				AND byte_size <= ? ORDER BY display_order, id LIMIT ?`,
		)
		.bind(brandId, MAX_IMAGE_BYTES, limit * 2)
		.all<{ object_key: string; mime_type: string }>();
	const urls: string[] = [];
	for (const r of results) {
		if (urls.length >= limit) break;
		if (!PROMPT_IMAGE_TYPES.has(r.mime_type)) continue;
		const object = await bucket.get(r.object_key);
		if (!object) continue;
		urls.push(
			toDataUrl(new Uint8Array(await object.arrayBuffer()), r.mime_type),
		);
	}
	return urls;
}

/**
 * The hook candidates and the world art as images, so the script model sees
 * what the hero looks like (a full figure or a cartoon head) and the style.
 */
async function gameArt(
	db: D1Database,
	bucket: R2Bucket,
	manifest: ManifestBody,
	gameId: string,
) {
	const heroes = manifest.assets.filter(
		(a) => a.role === "character" || a.use_in.includes("hook"),
	);
	const world = manifest.assets.find((a) => a.role === "background");
	const picked = [
		...heroes.slice(0, MAX_IMAGES.gameArt - (world ? 1 : 0)),
		...(world ? [world] : []),
	];
	const art: { assetId: string; url: string }[] = [];
	for (const a of picked) {
		const url = await assetDataUrl(
			db,
			bucket,
			a.assetId,
			gameId,
			MAX_IMAGE_BYTES,
		);
		if (url) art.push({ assetId: a.assetId, url });
	}
	return art;
}

/**
 * Asks the LLM for a script against the game's approved manifest, checks it,
 * and asks once more with the problems if it doesn't fit. Saves the result as
 * the campaign's script, replacing the one it has.
 */
/** The model column of art a person uploaded instead of generating it. */
export const OWN_ART_MODEL = "upload";

/**
 * The person's own art for the opening shot, as a data URL, when they
 * uploaded it in New campaign; null otherwise.
 */
export async function ownArtUrl(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
) {
	const row = await db
		.prepare(
			`SELECT object_key, mime_type FROM campaign_jobs WHERE campaign_id = ? AND model = ?
				AND kind = 'character_image' AND role = 'hook' AND aspect = 'tall' AND object_key IS NOT NULL
				ORDER BY created_at LIMIT 1`,
		)
		.bind(campaignId, OWN_ART_MODEL)
		.first<{ object_key: string; mime_type: string }>();
	if (!row) return null;
	const object = await bucket.get(row.object_key);
	return object
		? toDataUrl(new Uint8Array(await object.arrayBuffer()), row.mime_type)
		: null;
}

export async function writeScript(
	db: D1Database,
	bucket: R2Bucket,
	input: { id: string; revision: number },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ problems: string[] }>> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Script writing isn't set up: add the OPENROUTER_API_KEY secret to the Worker.",
		);
	const row = await db
		.prepare(
			`${CAMPAIGN_SELECT.replace("SELECT c.*,", "SELECT c.*, p.name AS provider_name, l.language,")}
			JOIN providers p ON p.id = g.provider_id LEFT JOIN market_locales l ON l.market_id = c.market_id
			WHERE c.id = ?`,
		)
		.bind(input.id)
		.first<CampaignRow & { provider_name: string; language: string | null }>();
	if (!row) return fail("not_found", "Campaign not found.");
	if (row.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
	const manifest = await approvedManifest(db, row.game_id);
	if (!manifest)
		return fail(
			"validation",
			"This game's images aren't described yet. Upload them under Add content (the AI describes each one), then write the script.",
		);
	// The person's pick, when it is still one of the game's hook characters.
	const hero = row.hero_asset_id
		? (heroCandidates(manifest.body.assets).find(
				(a) => a.assetId === row.hero_asset_id,
			) ?? null)
		: null;
	const styles = await db
		.prepare("SELECT DISTINCT role FROM text_styles WHERE brand_id = ?")
		.bind(row.brand_id)
		.all<{ role: string }>();
	const ctx: ScriptContext = {
		game: { name: row.game_name, provider: row.provider_name },
		manifest: manifest.body,
		brand: {
			name: row.brand_name,
			styleRoles: styles.results.map((s) => s.role),
		},
		market: {
			code: row.market_code,
			name: row.market_name,
			language: row.language,
		},
		channel: row.channel,
		winAmount: showsWin(winRule(row)) ? row.win_amount : null,
		rules: await getMarketRules(db, row.market_id),
		brief: row.brief,
		copyExamples: await imageUrls(
			db,
			bucket,
			row.brand_id,
			"copy",
			MAX_IMAGES.copy,
		),
		referenceAds: await imageUrls(
			db,
			bucket,
			row.brand_id,
			"ad",
			MAX_IMAGES.reference,
		),
		gameArt: await gameArt(db, bucket, manifest.body, row.game_id),
		hero: hero ? { assetId: hero.assetId, subject: hero.subject } : undefined,
		ownArt: (await ownArtUrl(db, bucket, input.id)) ?? undefined,
	};
	const models = await getModels(db);

	let script: CampaignScript | null = null;
	let problems: string[] = [];
	let previous: string | undefined;
	let usedModel = models.scriptModel;
	try {
		for (let attempt = 0; attempt < 2 && !script; attempt++) {
			const reply = await chatJson(
				deps.openrouterKey,
				models.scriptModel,
				buildScriptMessages(ctx, problems, previous),
				deps.fetcher,
			);
			usedModel = reply.model;
			previous = reply.text;
			const checked = checkReply(
				reply.text,
				manifest.body,
				hero?.assetId ?? null,
			);
			if (checked.script && checked.problems.length === 0) {
				script = checked.script;
				problems = [];
			} else {
				problems = checked.problems;
				if (checked.script && attempt === 1) script = checked.script;
			}
		}
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	if (!script)
		return fail(
			"upstream",
			"The AI wrote a script that doesn't suit this game, twice. Write it again, or pick another script model.",
			problems,
		);
	// The person's pick leads, even if the model chose another.
	if (hero)
		script = {
			...script,
			hook: {
				...script.hook,
				character: { source: "asset", assetId: hero.assetId },
			},
		};

	const now = nowIso();
	const saved = await guarded(db, input, editor, [
		db
			.prepare(
				`UPDATE campaigns SET script = ?, script_model = ?, script_written_at = ?, manifest_id = ?,
						revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
			)
			.bind(
				JSON.stringify(script),
				usedModel,
				now,
				manifest.id,
				now,
				editor,
				input.id,
			),
	]);
	return saved.ok ? ok({ problems }) : saved;
}

/** How many "0-1s:"-style beats a clip prompt has. */
export function timedBeats(prompt: string) {
	return (
		prompt.match(
			/\b\d+(?:\.\d+)?\s*(?:-|–|to)\s*\d+(?:\.\d+)?\s*s(?:ec(?:onds?)?)?\b/gi,
		) ?? []
	).length;
}

function checkReply(
	text: string,
	manifest: ManifestBody,
	/** The character the person picked, which the hook must use. */
	heroAssetId: string | null = null,
) {
	let raw: unknown;
	try {
		raw = parseJsonReply(text);
	} catch {
		return { script: null, problems: ["The reply wasn't valid JSON."] };
	}
	const parsed = campaignScript.safeParse(raw);
	if (!parsed.success)
		return {
			script: null,
			problems: parsed.error.issues
				.slice(0, 10)
				.map((i) => `${i.path.join(".") || "root"}: ${i.message}`),
		};
	// The hook only: a gameplay moment the model adds anyway is dropped, so
	// the video picks it from the described spins (owner, 2026-10-15).
	const { gameplay: _ignored, ...hookOnly } = parsed.data;
	const problems = scriptProblems(hookOnly, manifest);
	const character = hookOnly.hook.character;
	if (
		heroAssetId &&
		(character.source !== "asset" || character.assetId !== heroAssetId)
	)
		problems.push(
			`hook.character: the person picked the hero; use { "source": "asset", "assetId": "${heroAssetId}" } and write the hook around it.`,
		);
	if (timedBeats(hookOnly.hook.videoPrompt) < 3)
		problems.push(
			'hook.videoPrompt: write it as at least three timed beats ("0-1s: ...; 1-3s: ...; 3-5s: ..."), each with the action and a camera move.',
		);
	if (!hookOnly.hook.inspiration)
		problems.push(
			"hook.inspiration: say what in this game the hook is built on (world, hero, signature feature or prop, mood) and build the beats from it.",
		);
	return { script: hookOnly, problems };
}

/** Saves a person's edits to the script; it must still parse. */
export async function saveScript(
	db: D1Database,
	input: { id: string; revision: number; script: unknown },
	editor: string,
): Promise<Result<{ problems: string[] }>> {
	const parsed = campaignScript.safeParse(input.script);
	if (!parsed.success)
		return fail("validation", "Some script fields need another look.", [
			...new Set(parsed.error.issues.map(scriptIssue)),
		]);
	const row = await db
		.prepare(`${CAMPAIGN_SELECT} WHERE c.id = ?`)
		.bind(input.id)
		.first<CampaignRow>();
	if (!row) return fail("not_found", "Campaign not found.");
	const manifest = await campaignManifest(db, row.game_id, row.manifest_id);
	const now = nowIso();
	const saved = await guarded(
		db,
		input,
		editor,
		[
			db
				.prepare(
					`UPDATE campaigns SET script = ?, revision = revision + 1, updated_at = ?, updated_by = ?
					WHERE id = ?`,
				)
				.bind(JSON.stringify(parsed.data), now, editor, input.id),
		],
		" AND script IS NOT NULL",
	);
	if (!saved.ok) return saved;
	return ok({
		problems: manifest ? scriptProblems(parsed.data, manifest) : [],
	});
}

// Generation ------------------------------------------------------------------

async function jobsOf(db: D1Database, campaignId: string) {
	const { results } = await db
		.prepare(
			"SELECT * FROM campaign_jobs WHERE campaign_id = ? ORDER BY created_at DESC",
		)
		.bind(campaignId)
		.all<JobRow>();
	return results;
}

/** The chosen job of a kind, aspect and role, if any. */
function chosen(
	jobs: JobRow[],
	kind: JobKind,
	aspect: JobAspect,
	role: JobRole = "hook",
) {
	return jobs.find(
		(j) =>
			j.kind === kind &&
			j.aspect === aspect &&
			j.role === role &&
			j.selected === 1 &&
			j.status === "done" &&
			j.object_key,
	);
}

/**
 * A game image as a data URL for an image model: the original, or a smaller
 * copy of an oversized one (see `referenceImage`).
 */
export async function assetDataUrl(
	db: D1Database,
	bucket: R2Bucket,
	assetId: string,
	gameId: string,
	maxBytes = 8 * 1024 * 1024,
) {
	const image = await referenceImage(db, bucket, assetId, gameId, maxBytes);
	return image ? toDataUrl(image.bytes, image.mime) : null;
}

async function insertJob(
	db: D1Database,
	campaignId: string,
	kind: JobKind,
	model: string,
	submission: fal.FalSubmission,
	editor: string,
	prompt: string,
	aspect: JobAspect = "tall",
	parentJobId: string | null = null,
) {
	const now = nowIso();
	await db
		.prepare(
			`INSERT INTO campaign_jobs (id, campaign_id, kind, aspect, model, request_id, status_url, response_url,
				status, prompt, parent_job_id, created_at, updated_at, updated_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`,
		)
		.bind(
			newId(),
			campaignId,
			kind,
			aspect,
			model,
			submission.requestId,
			submission.statusUrl,
			submission.responseUrl,
			prompt,
			parentJobId,
			now,
			now,
			editor,
		)
		.run();
}

/** What every concept prompt ends with, whatever the script model wrote. */
export function stillRules(approach: HookApproach = "cinematic") {
	const identity =
		approach === "cinematic"
			? "Use the reference image only for the character's design (identity, colours, costume, emblems); do not copy its composition, background, tile, frame, border or pedestal."
			: "Keep the reference artwork's subject exactly as drawn: same shape, proportions, face, colours and render style; add no body, limbs or realistic textures it doesn't have. Do not copy its tile, frame, border or plain background.";
	return `${identity} Match the game's own art style. Vertical 2:3: the whole hero centred, its face about a fifth to a quarter from the top, with room on every side. No text, letters, logos, numbers or UI.`;
}
export const STILL_RULES = stillRules();

/**
 * What every clip prompt ends with. Image-to-video models drift into slow
 * motion, idle floating and a slow push-in; this asks for the script's beats.
 */
export function clipRules(approach: HookApproach = "cinematic") {
	const look =
		approach === "cinematic"
			? "Keep the character's design unchanged."
			: "Keep the hero exactly as drawn, in the same art style; it moves only as its form allows, never growing new limbs.";
	return `Follow the timed beats exactly: the action starts within the first half second and lands with a visible impact. Real-time speed, fast and energetic, never slow motion, no idle floating. One camera move per beat (whip pan, push, crash zoom, shake on impact), never two rotations or orbits back to back, never static and never a slow zoom. The final second is the payoff the beats describe, bursting toward the camera and filling the frame. ${look} No text, logos, numbers or UI.`;
}
export const CLIP_RULES = clipRules();
const CONCEPT_COUNT = 3;
const stillTakes = z.object({
	stills: z
		.array(
			z.object({
				idea: z.string().trim().max(120).optional(),
				prompt: z.string().trim().min(40).max(2000),
			}),
		)
		.min(CONCEPT_COUNT),
});

/** The script model turns the script into three different takes on the still. */
/** The regulation of the campaign's market, for prompts and checks. */
export async function campaignRules(db: D1Database, campaignId: string) {
	const row = await db
		.prepare(
			"SELECT m.id, m.name FROM campaigns c JOIN markets m ON m.id = c.market_id WHERE c.id = ?",
		)
		.bind(campaignId)
		.first<{ id: string; name: string }>();
	return {
		market: row?.name ?? "the market",
		rules: row ? await getMarketRules(db, row.id) : NO_RULES,
	};
}

async function writeStillPrompts(
	script: CampaignScript,
	game: string,
	reference: string,
	world: string | null,
	model: string,
	deps: AiDeps,
	rules: { market: string; rules: MarketRules } | null = null,
) {
	const messages = buildStillsMessages(script, game, reference, world, rules);
	for (let attempt = 0; attempt < 2; attempt++) {
		const reply = await chatJson(
			deps.openrouterKey,
			model,
			messages,
			deps.fetcher,
		);
		const parsed = stillTakes.safeParse(parseJsonReply(reply.text));
		if (parsed.success)
			return parsed.data.stills
				.slice(0, CONCEPT_COUNT)
				.map(
					(s) =>
						`${s.prompt} ${stillRules(script.hook.approach)}${rules ? visualRulesSentence(rules.rules) : ""}`,
				);
	}
	throw new UpstreamError(
		"The script model didn't return three still prompts. Try again.",
	);
}
const STILL_SIZE = "1024x1536";
const MAX_STILLS = 12;

/**
 * Makes three concept stills of the hook character with the image model,
 * starting from the chosen game asset. People pick one before any clip.
 */
/** What new options ask of the image model, seeing the person's own art. */
export const OWN_ART_CONCEPT =
	"The second attached image is the designer's own art for this ad: keep its character design, setting, composition and art style, and make a fresh take on it as the first frame of the hook.";

export async function makeConcepts(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Still generation isn't set up: add the OPENROUTER_API_KEY secret to the Worker.",
		);
	const row = await db
		.prepare(
			"SELECT c.game_id, g.name AS game_name, c.status, c.script, c.manifest_id FROM campaigns c JOIN games g ON g.id = c.game_id WHERE c.id = ?",
		)
		.bind(campaignId)
		.first<{
			game_id: string;
			game_name: string;
			status: string;
			script: string | null;
			manifest_id: string | null;
		}>();
	if (!row) return fail("not_found", "Campaign not found.");
	const script = parseScript(row.script);
	if (!script) return fail("validation", "Write the script first.");
	// Failed attempts made nothing, so they don't use up the set.
	const stills = (await jobsOf(db, campaignId)).filter(
		(j) =>
			j.kind === "character_image" &&
			j.aspect === "tall" &&
			j.role === "hook" &&
			j.status !== "failed",
	);
	if (stills.length + CONCEPT_COUNT > MAX_STILLS)
		return fail(
			"validation",
			`That's the full set: a campaign keeps ${MAX_STILLS} concepts at most. Pick one of these, or reopen the script and change the brief.`,
		);
	const character = script.hook.character;
	const manifest = await campaignManifest(db, row.game_id, row.manifest_id);
	if (!manifest)
		return fail(
			"validation",
			"This game's pictures haven't been described by the AI yet. Open the game page to describe them.",
		);
	// The character's asset, or a still version of it (not an animated GIF).
	const reference = (
		await referenceFor(
			db,
			bucket,
			manifest,
			character.source === "asset" ? character.assetId : character.styleAssetId,
			row.game_id,
		)
	)?.url;
	if (!reference)
		return fail(
			"validation",
			"The character has no still image the AI can use (only an animated GIF, or a file too large). Pick another character, or upload a PNG of it.",
		);
	// The game's world, so the stills keep its setting and art style.
	const backdrop = manifest.assets.find((a) => a.role === "background");
	const world = backdrop
		? await assetDataUrl(db, bucket, backdrop.assetId, row.game_id)
		: null;
	const { imageModel, scriptModel } = await campaignModels(db, campaignId);
	// The person's own art, when they have it: new options are takes on it.
	const own = await ownArtUrl(db, bucket, campaignId);
	let prompts: string[];
	try {
		prompts = await writeStillPrompts(
			script,
			row.game_name,
			reference,
			world,
			scriptModel,
			deps,
			await campaignRules(db, campaignId),
		);
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	const outcomes = await Promise.allSettled(
		prompts.map(async (prompt) => {
			const asked = own ? `${prompt} ${OWN_ART_CONCEPT}` : prompt;
			const generated = await generateImage(
				deps.openrouterKey,
				imageModel,
				asked,
				own ? [reference, own] : reference,
				STILL_SIZE,
				deps.fetcher,
			);
			await storeJobFile(db, bucket, campaignId, editor, {
				kind: "character_image",
				model: imageModel,
				prompt: asked,
				bytes: generated.bytes,
				mime: generated.mime,
			});
		}),
	);
	const failed = outcomes.filter((o) => o.status === "rejected");
	if (failed.length === outcomes.length) {
		const reason = (failed[0] as PromiseRejectedResult).reason;
		if (reason instanceof UpstreamError)
			return fail("upstream", reason.message);
		throw reason;
	}
	return ok();
}

export async function storeJobFile(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	file: {
		kind: JobKind;
		model: string;
		prompt: string;
		bytes: Uint8Array;
		mime: string;
		aspect?: JobAspect;
		role?: JobRole;
		/** Make it the chosen one of its kind, aspect and role. */
		select?: boolean;
		parentJobId?: string | null;
		request?: string | null;
		assetIds?: string[];
	},
) {
	const aspect = file.aspect ?? "tall";
	const role = file.role ?? "hook";
	const ext = RESULT_TYPES[file.mime] ?? "bin";
	const key = `campaigns/${campaignId}/${newId()}.${ext}`;
	await stage(db, key, "campaign file pending").run();
	try {
		await bucket.put(key, file.bytes, {
			httpMetadata: { contentType: file.mime },
		});
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	const now = nowIso();
	const unselect = file.select
		? [
				db
					.prepare(
						"UPDATE campaign_jobs SET selected = 0 WHERE campaign_id = ? AND kind = ? AND aspect = ? AND role = ?",
					)
					.bind(campaignId, file.kind, aspect, role),
			]
		: [];
	await db.batch([
		...unselect,
		db
			.prepare(
				`INSERT INTO campaign_jobs (id, campaign_id, kind, aspect, role, model, status, object_key, mime_type,
					byte_size, prompt, selected, parent_job_id, request, asset_ids, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				newId(),
				campaignId,
				file.kind,
				aspect,
				role,
				file.model,
				key,
				file.mime,
				file.bytes.byteLength,
				file.prompt,
				file.select ? 1 : 0,
				file.parentJobId ?? null,
				file.request ?? null,
				file.assetIds ? JSON.stringify(file.assetIds) : null,
				now,
				now,
				editor,
			),
		unstage(db, key),
	]);
}

/**
 * Marks a concept still as the one the clip animates, or a hook clip as the
 * one the videos use. One of each kind is chosen at a time.
 */
export async function selectJob(
	db: D1Database,
	input: { campaignId: string; jobId: string },
): Promise<Result> {
	const job = await db
		.prepare(
			"SELECT kind, aspect, role FROM campaign_jobs WHERE id = ? AND campaign_id = ? AND status = 'done' AND object_key IS NOT NULL",
		)
		.bind(input.jobId, input.campaignId)
		.first<{ kind: JobKind; aspect: JobAspect; role: JobRole }>();
	if (!job) return fail("not_found", "Not found.");
	await db.batch([
		db
			.prepare(
				"UPDATE campaign_jobs SET selected = 0 WHERE campaign_id = ? AND kind = ? AND aspect = ? AND role = ?",
			)
			.bind(input.campaignId, job.kind, job.aspect, job.role),
		db
			.prepare("UPDATE campaign_jobs SET selected = 1 WHERE id = ?")
			.bind(input.jobId),
	]);
	return ok();
}

const CLIP_TAKES = 3;
const MAX_CLIPS = 12;
const clipTakes = z.object({
	takes: z
		.array(
			z.object({
				idea: z.string().trim().max(120).optional(),
				prompt: z.string().trim().min(40).max(2000),
			}),
		)
		.min(CLIP_TAKES),
});

/**
 * The script model writes three small variations on the script's clip
 * prompt. Without it, or when it fails, every take uses the script's prompt;
 * the video model still returns three different clips.
 */
async function writeClipPrompts(
	script: CampaignScript,
	game: string,
	still: string,
	model: string,
	deps: AiDeps,
	rules: { market: string; rules: MarketRules } | null = null,
) {
	const fallback = Array(CLIP_TAKES).fill(script.hook.videoPrompt) as string[];
	if (!deps.openrouterKey) return fallback;
	const messages = buildClipTakesMessages(script, game, still, rules);
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const reply = await chatJson(
				deps.openrouterKey,
				model,
				messages,
				deps.fetcher,
			);
			const parsed = clipTakes.safeParse(parseJsonReply(reply.text));
			if (!parsed.success) continue;
			const takes = parsed.data.takes.slice(0, CLIP_TAKES).map((t) => t.prompt);
			if (takes.every((t) => timedBeats(t) >= 3)) return takes;
		} catch (error) {
			if (!(error instanceof UpstreamError)) throw error;
		}
	}
	return fallback;
}

/** Animates the chosen concept still on fal.ai, three takes at a time. */
export async function startHookClip(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.falKey)
		return fail(
			"upstream",
			"Clip generation isn't set up: add the FAL_KEY secret to the Worker.",
		);
	const row = await db
		.prepare(
			"SELECT c.status, c.script, g.name AS game_name FROM campaigns c JOIN games g ON g.id = c.game_id WHERE c.id = ?",
		)
		.bind(campaignId)
		.first<{ status: string; script: string | null; game_name: string }>();
	if (!row) return fail("not_found", "Campaign not found.");
	const script = parseScript(row.script);
	if (!script) return fail("validation", "Write the script first.");
	const jobs = await jobsOf(db, campaignId);
	if (jobs.some((j) => j.status === "queued" || j.status === "running"))
		return fail("validation", "Clips are already being made.");
	// Failed takes made nothing (a model refusing the still fails all
	// three), so they don't use up the set.
	const clips = jobs.filter(
		(j) =>
			j.kind === "hook_clip" && j.aspect === "tall" && j.status !== "failed",
	);
	if (clips.length + CLIP_TAKES > MAX_CLIPS)
		return fail(
			"validation",
			`That's the full set: a campaign keeps ${MAX_CLIPS} clips at most. Pick one of these, or reopen the script and change the brief.`,
		);
	const still = chosen(jobs, "character_image", "tall");
	if (!still?.object_key || !still.mime_type)
		return fail("validation", "Pick a character concept first.");
	const object = await bucket.get(still.object_key);
	if (!object) return fail("validation", "The chosen concept can't be read.");
	const image = toDataUrl(
		new Uint8Array(await object.arrayBuffer()),
		still.mime_type,
	);
	const models = await campaignModels(db, campaignId);
	const market = await campaignRules(db, campaignId);
	const prompts = (
		await writeClipPrompts(
			script,
			row.game_name,
			image,
			models.scriptModel,
			deps,
			market,
		)
	).map(
		(p) =>
			`${p} ${clipRules(script.hook.approach)}${visualRulesSentence(market.rules)}`,
	);
	const outcomes = await Promise.allSettled(
		prompts.map(async (prompt) => {
			const submission = await fal.submit(
				deps.falKey,
				models.videoModel,
				hookClipInput(models.videoModel, {
					prompt,
					image,
					seconds: clipSeconds(script),
				}),
				deps.fetcher,
			);
			await insertJob(
				db,
				campaignId,
				"hook_clip",
				models.videoModel,
				submission,
				editor,
				prompt,
			);
		}),
	);
	const failed = outcomes.filter((o) => o.status === "rejected");
	if (failed.length === outcomes.length) {
		const reason = (failed[0] as PromiseRejectedResult).reason;
		if (reason instanceof UpstreamError)
			return fail("upstream", reason.message);
		throw reason;
	}
	return ok();
}

/**
 * At least 5 s, so the hook has room to act; the template plays up to 6 s
 * of it.
 */
const clipSeconds = (script: CampaignScript) =>
	Math.min(6, Math.max(5, Math.ceil(script.hook.seconds)));

const WIDE_SIZE = "1536x1024";
const MAX_WIDE_CLIPS = 6;
/** What the wide still asks of the image model, seeing the chosen tall still. */
/** fal endpoint that extends an existing video to a new aspect ratio. */
export const REFRAME_MODEL = "luma/agent/ray/v3.2/reframe";

/**
 * Where the vertical clip sits in the 16:9 frame: full height, its centre a
 * third of the way in, so the character lands where the YouTube layout
 * expects the head (left third) and the right side, painted in, stays calm
 * for copy.
 */
export const WIDE_SOURCE = {
	x_norm: 0.32 - 2 / 3 / (16 / 9) / 2,
	y_norm: 0,
	w_norm: 2 / 3 / (16 / 9),
	h_norm: 1,
};

export const WIDE_REFRAME_RULES =
	"Extend this shot into a wide landscape frame without changing the original footage: continue the same setting, light, colours, weather and art style naturally to both sides, with depth and gentle movement matching the camera. The right side is a calm, softly lit continuation of the scene with no characters, faces or busy detail. No new characters, no text, letters, logos, numbers or UI.";

/**
 * The YouTube (PGM, 1920x1080) version of the chosen hook: the chosen
 * vertical clip itself, reframed to 16:9 by painting the scene out to the
 * sides, so the character and action are exactly the same. It becomes the
 * wide pick. Only a campaign with a PGM version makes one (owner,
 * 2026-10-23: landscape is no longer part of the default pack).
 */
export async function makeWideHook(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.falKey)
		return fail(
			"upstream",
			"Wide hooks need the FAL_KEY secret on the Worker.",
		);
	const row = await db
		.prepare("SELECT * FROM campaigns WHERE id = ?")
		.bind(campaignId)
		.first<{ script: string | null; pgm_at?: string | null }>();
	if (!row) return fail("not_found", "Campaign not found.");
	if (!row.pgm_at)
		return fail("validation", "Add the YouTube (PGM) version first.");
	if (!parseScript(row.script))
		return fail("validation", "Write the script first.");
	const jobs = await jobsOf(db, campaignId);
	if (jobs.some((j) => j.status === "queued" || j.status === "running"))
		return fail("validation", "Wait for the clips being made to finish.");
	const clip = chosen(jobs, "hook_clip", "tall");
	if (!clip?.object_key || !clip.mime_type)
		return fail("validation", "Pick a hook clip first.");
	if (
		jobs.filter(
			(j) =>
				j.kind === "hook_clip" && j.aspect === "wide" && j.status !== "failed",
		).length >= MAX_WIDE_CLIPS
	)
		return fail(
			"validation",
			`That's the full set: a campaign keeps ${MAX_WIDE_CLIPS} wide clips at most. Pick one of these.`,
		);
	const object = await bucket.get(clip.object_key);
	if (!object) return fail("validation", "The chosen clip can't be read.");
	// The rules alone: the model sees the footage, and Luma refuses some
	// concept prompts ("Invalid input") that image and video models accept.
	const prompt = WIDE_REFRAME_RULES;
	try {
		const videoUrl = await fal.upload(
			deps.falKey,
			object,
			clip.mime_type,
			`hook-${clip.id}.${clip.mime_type === "video/webm" ? "webm" : "mp4"}`,
			deps.fetcher,
		);
		const submission = await fal.submit(
			deps.falKey,
			REFRAME_MODEL,
			{
				prompt,
				video_url: videoUrl,
				aspect_ratio: "16:9",
				resolution: "720p",
				source_position: WIDE_SOURCE,
			},
			deps.fetcher,
		);
		// The new reframe becomes the wide pick when it finishes.
		await db
			.prepare(
				"UPDATE campaign_jobs SET selected = 0 WHERE campaign_id = ? AND aspect = 'wide' AND role = 'hook'",
			)
			.bind(campaignId)
			.run();
		await insertJob(
			db,
			campaignId,
			"hook_clip",
			REFRAME_MODEL,
			submission,
			editor,
			prompt,
			"wide",
			clip.id,
		);
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	return ok();
}

/**
 * The game's own artwork of the script's character (a still version of it,
 * smaller if oversized); null for a generated character.
 */
const characterId = (character: ScriptCharacter) =>
	character.source === "asset" ? character.assetId : null;

async function characterArtwork(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
	manifestId: string | null,
	character: ScriptCharacter,
) {
	if (character.source !== "asset") return null;
	const manifest =
		(await approvedManifest(db, gameId))?.body ??
		(await manifestById(db, manifestId));
	if (!manifest) return null;
	return referenceFor(db, bucket, manifest, character.assetId, gameId);
}

/**
 * What a packshot still asks of the image model, which sees the chosen hook
 * still: the same character in a closing pose, placed so the game logo and
 * the copy have calm space (the layouts put them below it, or beside it in
 * the wide format).
 */
export const PACKSHOT_RULES = {
	tall: "Create the closing shot of the same ad from its opening frame (the first attached image): the same character with an identical design, colours, proportions and art style, now in a triumphant, celebratory pose facing the viewer, in the same setting and light, with a few treasures or props from the game around it. Vertical 2:3. Centre the character horizontally with its head about 12% from the top and the figure ending around the middle of the frame; the lower half is a calm, softly lit continuation of the setting with no important detail, because the game logo and copy go there. No text, letters, logos, numbers or UI.",
	wide: "Create the closing shot of the same ad from its opening frame (the first attached image): the same character with an identical design, colours, proportions and art style, now in a triumphant, celebratory pose facing the viewer, in the same setting and light, with a few treasures or props from the game around it. Wide 3:2. Keep the whole character in the left 45% of the frame with its head about 15% from the top; the lower left and the whole right half are calm, darker continuations of the setting with no important detail, because the game logo and copy go there. No text, letters, logos, numbers or UI.",
} as const;
/**
 * With the game's own artwork of the character attached: it, not the
 * opening frame, decides how the character looks, since a still made from
 * a still drifts further each time (Big Bass Splash, 2026-10-15: the
 * fisherman lost his beard and cowboy hat).
 */
export const PACKSHOT_IDENTITY =
	"The second attached image is the game's own artwork of this character, and it decides how the character looks: draw exactly that character, with its face and hair, headwear, clothes, footwear, accessories, colours and proportions, even where the opening frame differs from it. Do not copy its plain background. Take only the setting, the light and the art style from the opening frame.";
const MAX_PACKSHOT_ROUNDS = 4;

/** The packshot shapes a campaign makes: wide only for its PGM version. */
export function packshotAspects(pgm: boolean, wideOnly = false): JobAspect[] {
	if (wideOnly) return pgm ? ["wide"] : [];
	return pgm ? ["tall", "wide"] : ["tall"];
}

/**
 * Packshot stills made from the chosen hook still so the world matches,
 * and from the game's artwork of the character (when the script uses one)
 * so the character does. Tall for every campaign; wide (3:2) as well only
 * for a campaign with the YouTube PGM version, and `wideOnly` makes just
 * that one (a PGM version added after the tall one was made). Each becomes
 * the chosen packshot of its shape.
 */
export async function makePackshots(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
	wideOnly = false,
): Promise<Result> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Packshots need the OPENROUTER_API_KEY secret on the Worker.",
		);
	const row = await db
		.prepare("SELECT * FROM campaigns WHERE id = ?")
		.bind(campaignId)
		.first<{
			script: string | null;
			game_id: string;
			manifest_id: string | null;
			pgm_at?: string | null;
		}>();
	if (!row) return fail("not_found", "Campaign not found.");
	const script = parseScript(row.script);
	if (!script) return fail("validation", "Write the script first.");
	if (wideOnly && !row.pgm_at)
		return fail("validation", "Add the YouTube (PGM) version first.");
	const aspects = packshotAspects(Boolean(row.pgm_at), wideOnly);
	const jobs = await jobsOf(db, campaignId);
	const still = chosen(jobs, "character_image", "tall");
	if (!still?.object_key || !still.mime_type)
		return fail("validation", "Pick a character concept first.");
	if (
		aspects.some(
			(aspect) =>
				jobs.filter(
					(j) =>
						j.role === "packshot" &&
						j.aspect === aspect &&
						j.status !== "failed",
				).length >= MAX_PACKSHOT_ROUNDS,
		)
	)
		return fail(
			"validation",
			`That's the full set: a campaign makes ${MAX_PACKSHOT_ROUNDS} rounds of packshots at most. Pick one of these.`,
		);
	const object = await bucket.get(still.object_key);
	if (!object) return fail("validation", "The chosen concept can't be read.");
	const reference = toDataUrl(
		new Uint8Array(await object.arrayBuffer()),
		still.mime_type,
	);
	const artwork = (
		await characterArtwork(
			db,
			bucket,
			row.game_id,
			row.manifest_id,
			script.hook.character,
		)
	)?.url;
	const { imageModel } = await campaignModels(db, campaignId);
	const market = await campaignRules(db, campaignId);
	const outcomes = await Promise.allSettled(
		aspects.map(async (aspect) => {
			const size = aspect === "wide" ? WIDE_SIZE : STILL_SIZE;
			// The game's artwork keeps the character. A generated character has
			// none: the original shot's words keep it from drifting to a new one.
			const prompt = `${
				artwork
					? `${PACKSHOT_RULES[aspect]} ${PACKSHOT_IDENTITY}`
					: still.prompt
						? `${PACKSHOT_RULES[aspect]} The character and world, exactly as in the attached frame: ${still.prompt}`
						: PACKSHOT_RULES[aspect]
			}${visualRulesSentence(market.rules)}`;
			const generated = await generateImage(
				deps.openrouterKey,
				imageModel,
				prompt,
				artwork ? [reference, artwork] : reference,
				size,
				deps.fetcher,
			);
			await storeJobFile(db, bucket, campaignId, editor, {
				kind: "character_image",
				aspect,
				role: "packshot",
				select: true,
				parentJobId: still.id,
				model: imageModel,
				prompt,
				bytes: generated.bytes,
				mime: generated.mime,
			});
		}),
	);
	const failed = outcomes.filter((o) => o.status === "rejected");
	if (failed.length === outcomes.length) {
		const reason = (failed[0] as PromiseRejectedResult).reason;
		if (reason instanceof UpstreamError)
			return fail("upstream", reason.message);
		throw reason;
	}
	return ok();
}

/** Most changed stills a campaign keeps. */
const MAX_EDITS = 24;
/** Most game assets sent with a change, besides the still itself. */
const MAX_EDIT_ASSETS = 4;

/**
 * Changes a concept or packshot as a person asks ("make him more menacing",
 * "night instead of day"): the image model edits the still itself, with any
 * game assets the person picked as extra references. The result sits next to
 * the original (it remembers it) and becomes the chosen one of its kind.
 */
export async function editStill(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		campaignId: string;
		jobId: string;
		request: string;
		assetIds: string[];
	},
	editor: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Changing stills needs the OPENROUTER_API_KEY secret on the Worker.",
		);
	const request = input.request.trim();
	if (!request) return fail("validation", "Say what should change.");
	const jobs = await jobsOf(db, input.campaignId);
	const source = jobs.find(
		(j) =>
			j.id === input.jobId &&
			j.kind === "character_image" &&
			j.status === "done" &&
			j.object_key,
	);
	if (!source?.object_key || !source.mime_type)
		return fail("not_found", "That still is gone.");
	if (
		jobs.filter((j) => j.request && j.status !== "failed").length >= MAX_EDITS
	)
		return fail(
			"validation",
			`That's the full set: a campaign keeps ${MAX_EDITS} changed stills at most. Pick one of these.`,
		);
	const campaign = await db
		.prepare("SELECT game_id, manifest_id, script FROM campaigns WHERE id = ?")
		.bind(input.campaignId)
		.first<{
			game_id: string;
			manifest_id: string | null;
			script: string | null;
		}>();
	if (!campaign) return fail("not_found", "Campaign not found.");
	const object = await bucket.get(source.object_key);
	if (!object) return fail("not_found", "The still can't be read.");
	const still = toDataUrl(
		new Uint8Array(await object.arrayBuffer()),
		source.mime_type,
	);
	// The picked game assets, by what they show, as extra references.
	const manifest =
		(await approvedManifest(db, campaign.game_id))?.body ??
		(await manifestById(db, campaign.manifest_id));
	const picked = (manifest?.assets ?? []).filter((a) =>
		input.assetIds.slice(0, MAX_EDIT_ASSETS).includes(a.assetId),
	);
	const references: string[] = [];
	const named: string[] = [];
	for (const a of picked) {
		const url = await assetDataUrl(
			db,
			bucket,
			a.assetId,
			campaign.game_id,
			MAX_IMAGE_BYTES,
		);
		if (!url) continue;
		references.push(url);
		named.push(a.subject.replaceAll("-", " "));
	}
	// The game's artwork of the script's character, last, so a change keeps
	// (or brings back) the character as the game draws it.
	const character = parseScript(campaign.script)?.hook.character;
	const artwork =
		character && !picked.some((a) => a.assetId === characterId(character))
			? (
					await characterArtwork(
						db,
						bucket,
						campaign.game_id,
						campaign.manifest_id,
						character,
					)
				)?.url
			: null;
	const prompt = [
		`Edit the first attached image: ${request}.`,
		"Keep everything else exactly as it is: the character's identity and design, the composition and framing, the light, the colours and the art style.",
		named.length
			? `The ${artwork ? "next" : "other"} attached images are the game's own artwork for reference (${named.join(", ")}); use them as they are drawn where the change needs them, never as tiles or with their backgrounds.`
			: "",
		artwork
			? "The last attached image is the game's own artwork of the character: the character must look exactly like it (face and hair, headwear, clothes, footwear, accessories, colours, proportions), whatever the change; never copy its background."
			: "",
		"No text, letters, logos, numbers or UI.",
		visualRulesSentence(
			(await campaignRules(db, input.campaignId)).rules,
		).trim(),
	]
		.filter(Boolean)
		.join(" ");
	const { imageModel } = await campaignModels(db, input.campaignId);
	try {
		const generated = await generateImage(
			deps.openrouterKey,
			imageModel,
			prompt,
			[still, ...references, ...(artwork ? [artwork] : [])],
			source.aspect === "wide" ? WIDE_SIZE : STILL_SIZE,
			deps.fetcher,
		);
		await storeJobFile(db, bucket, input.campaignId, editor, {
			kind: "character_image",
			aspect: source.aspect,
			role: source.role,
			select: true,
			model: imageModel,
			prompt,
			bytes: generated.bytes,
			mime: generated.mime,
			parentJobId: source.id,
			request,
			assetIds: picked.map((a) => a.assetId),
		});
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	return ok();
}

const RESULT_TYPES: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"video/mp4": "mp4",
	"video/webm": "webm",
};
const MAX_RESULT_BYTES = 200 * 1024 * 1024;

/**
 * Checks running clips and copies finished files into R2. Called by the
 * campaign page while anything is running, and by the cron trigger. A clip
 * still unanswered after 10 minutes is cancelled and marked failed.
 */
export async function refreshJobs(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.falKey) return ok();
	const fetcher = deps.fetcher ?? fetch;
	const active = (await jobsOf(db, campaignId)).filter(
		(j) => j.status === "queued" || j.status === "running",
	);
	for (const job of active) {
		const urls = { s: job.status_url, r: job.response_url };
		if (!urls.s || !urls.r) {
			await finishJob(db, job.id, "failed", "Lost track of this request.");
			continue;
		}
		try {
			const state = await fal.status(deps.falKey, urls.s, fetcher);
			if (state === "queued" || state === "running") {
				if (Date.now() - Date.parse(job.created_at) > GENERATION_LIMIT_MS) {
					await fal.cancel(deps.falKey, urls.s, fetcher);
					await finishJob(db, job.id, "failed", overdueReason("result"));
					continue;
				}
				if (state !== job.status)
					await db
						.prepare(
							"UPDATE campaign_jobs SET status = ?, updated_at = ? WHERE id = ?",
						)
						.bind(state, nowIso(), job.id)
						.run();
				continue;
			}
			const outcome = await fal.result(deps.falKey, urls.r, fetcher);
			if ("error" in outcome) {
				await finishJob(db, job.id, "failed", outcome.error);
				continue;
			}
			const file = await fetcher(outcome.fileUrl);
			const mime = (file.headers.get("content-type") ?? "")
				.split(";")[0]
				.trim();
			const ext = RESULT_TYPES[mime];
			if (!file.ok || !ext) {
				await finishJob(
					db,
					job.id,
					"failed",
					`Unexpected result file (${mime || file.status}).`,
				);
				continue;
			}
			const bytes = new Uint8Array(await file.arrayBuffer());
			if (bytes.byteLength === 0 || bytes.byteLength > MAX_RESULT_BYTES) {
				await finishJob(
					db,
					job.id,
					"failed",
					"The result file is empty or too large.",
				);
				continue;
			}
			const key = `campaigns/${campaignId}/${newId()}.${ext}`;
			await stage(db, key, "campaign file pending").run();
			try {
				await bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
			} catch (error) {
				await bestEffortDelete(db, bucket, [key]);
				throw error;
			}
			// The first finished clip is used until a person picks another.
			await db.batch([
				db
					.prepare(
						`UPDATE campaign_jobs SET status = 'done', error = NULL, object_key = ?, mime_type = ?,
							byte_size = ?, selected = NOT EXISTS (SELECT 1 FROM campaign_jobs o
								WHERE o.campaign_id = ? AND o.kind = ? AND o.aspect = ? AND o.role = ? AND o.selected = 1),
							updated_at = ?, updated_by = ? WHERE id = ?`,
					)
					.bind(
						key,
						mime,
						bytes.byteLength,
						campaignId,
						job.kind,
						job.aspect,
						job.role,
						nowIso(),
						editor,
						job.id,
					),
				unstage(db, key),
			]);
		} catch (error) {
			if (error instanceof UpstreamError) {
				await finishJob(db, job.id, "failed", error.message);
				continue;
			}
			throw error;
		}
	}
	return ok();
}

async function finishJob(
	db: D1Database,
	id: string,
	status: "failed",
	error: string,
) {
	await db
		.prepare(
			"UPDATE campaign_jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?",
		)
		.bind(status, error.slice(0, 500), nowIso(), id)
		.run();
}

export async function getJobFile(db: D1Database, jobId: string) {
	return db
		.prepare(
			"SELECT object_key, mime_type FROM campaign_jobs WHERE id = ? AND object_key IS NOT NULL",
		)
		.bind(jobId)
		.first<{ object_key: string; mime_type: string }>();
}

// Models ----------------------------------------------------------------------

function toModels(r: Record<string, unknown> | undefined): AutomationModels {
	return {
		scriptModel: (r?.script_model as string) ?? "",
		imageModel: (r?.image_model as string) ?? "",
		videoModel: (r?.video_model as string) ?? "",
		upscaleModel: (r?.upscale_model as string | null) ?? null,
		visionModel: (r?.vision_model as string) ?? "",
		slotModel: (r?.slot_model as string) ?? "openai/gpt-6-luna",
		revision: (r?.revision as number) ?? 1,
	};
}

export async function getModels(db: D1Database) {
	const row = await db
		.prepare("SELECT * FROM automation_models WHERE id = 1")
		.first<Record<string, unknown>>();
	return toModels(row ?? undefined);
}

/** A campaign's own picks, ignoring any stored id no longer in the list. */
function ownModels(
	row: { image_model: string | null; video_model: string | null },
	defaults: AutomationModels,
): CampaignModels {
	const image = imageModelId.safeParse(row.image_model);
	const video = videoModelId.safeParse(row.video_model);
	const own = {
		image: image.success ? image.data : null,
		video: video.success ? video.data : null,
	};
	return {
		image: own.image ?? defaults.imageModel,
		video: own.video ?? defaults.videoModel,
		own,
		defaults: { image: defaults.imageModel, video: defaults.videoModel },
	};
}

/** The models a campaign generates with: its own picks, else the defaults. */
export async function campaignModels(db: D1Database, campaignId: string) {
	const [defaults, row] = await Promise.all([
		getModels(db),
		db
			.prepare("SELECT image_model, video_model FROM campaigns WHERE id = ?")
			.bind(campaignId)
			.first<{ image_model: string | null; video_model: string | null }>(),
	]);
	const picked = ownModels(
		row ?? { image_model: null, video_model: null },
		defaults,
	);
	return { ...defaults, imageModel: picked.image, videoModel: picked.video };
}

/**
 * Switches the models a campaign generates with from now on; null goes back
 * to the admin default. Results already made keep the model they were made
 * with. Not a content edit, so the campaign's revision stays.
 */
/**
 * OSMM or PSMM: the text layout (copy, or the welcome offer) and the
 * disclaimer the editors show and the next files use. The art, hook, slot
 * takes and settings stay, so one set of visuals makes both; files already
 * made for the other channel are kept.
 */
export async function setCampaignChannel(
	db: D1Database,
	input: { id: string; channel: Version },
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare("SELECT * FROM campaigns WHERE id = ?")
		.bind(input.id)
		.first<{ pgm_at?: string | null }>();
	if (!row) return fail("not_found", "Campaign not found.");
	// PGM is shown beside the channel, which stays OSMM or PSMM.
	if (input.channel === "pgm") {
		if (!row.pgm_at)
			return fail("validation", "Add the YouTube (PGM) version first.");
		await db
			.prepare(
				"UPDATE campaigns SET pgm_shown = 1, updated_at = ?, updated_by = ? WHERE id = ?",
			)
			.bind(nowIso(), editor, input.id)
			.run();
		return ok();
	}
	// Only a campaign with a PGM version has the column to switch back from.
	await db
		.prepare(
			`UPDATE campaigns SET channel = ?, channel_chosen = 1,${row.pgm_at ? " pgm_shown = 0," : ""}
				updated_at = ?, updated_by = ? WHERE id = ?`,
		)
		.bind(input.channel, nowIso(), editor, input.id)
		.run();
	return ok();
}

/**
 * "Create YouTube (PGM) version" (owner, 2026-10-23): landscape is no longer
 * part of the default pack. The campaign gains PGM as a version beside
 * OSMM and PSMM and switches to it; its 1920x1080 art, hook and closing
 * shot are then made from the picks (makeWide, makeWideHook and the wide
 * packshot), which only a campaign with a PGM version makes.
 */
export async function addPgmVersion(
	db: D1Database,
	id: string,
	editor: string,
): Promise<Result> {
	const now = nowIso();
	try {
		const result = await db
			.prepare(
				`UPDATE campaigns SET pgm_at = coalesce(pgm_at, ?), pgm_shown = 1,
					revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
			)
			.bind(now, now, editor, id)
			.run();
		if (!result.meta.changes) return fail("not_found", "Campaign not found.");
	} catch (error) {
		if (isMissingSchema(error))
			return fail(
				"upstream",
				"The YouTube (PGM) version needs the database update (migration 0046) first.",
			);
		throw error;
	}
	return ok();
}

/** Whether a person added the YouTube (PGM) version to the campaign. */
export async function hasPgm(db: D1Database, id: string) {
	const row = await db
		.prepare("SELECT * FROM campaigns WHERE id = ?")
		.bind(id)
		.first<{ pgm_at?: string | null }>();
	return Boolean(row?.pgm_at);
}

export async function setCampaignModels(
	db: D1Database,
	input: {
		id: string;
		image: ImageModelId | null;
		video: VideoModelId | null;
	},
	editor: string,
): Promise<Result> {
	const result = await db
		.prepare(
			"UPDATE campaigns SET image_model = ?, video_model = ?, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(input.image, input.video, nowIso(), editor, input.id)
		.run();
	if (!result.meta.changes) return fail("not_found", "Campaign not found.");
	return ok();
}

export async function updateModels(
	db: D1Database,
	input: ModelsInput,
	editor: string,
): Promise<Result> {
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM automation_models WHERE id = 1 AND revision = ?)",
				input.revision,
			),
			db
				.prepare(
					`UPDATE automation_models SET script_model = ?, image_model = ?, video_model = ?,
						upscale_model = ?, vision_model = ?, slot_model = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = 1`,
				)
				.bind(
					input.scriptModel,
					input.imageModel,
					input.videoModel,
					input.upscaleModel,
					input.visionModel,
					input.slotModel,
					nowIso(),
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
