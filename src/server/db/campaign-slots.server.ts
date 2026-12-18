import { showsWin } from "#/features/automation/win-limits";
import { parseRenderSettings } from "#/features/campaigns/render-settings";
import { resolveGameplay } from "#/features/campaigns/script";
import {
	EDIT_MODELS,
	minSourceSeconds,
	RECORDING,
	SLOT_MODELS,
	type SlotModelId,
} from "#/features/campaigns/slot-models";
import { hasRule } from "#/features/compliance/rules";
import type { ManifestBody, ManifestSlot } from "#/features/manifest/schema";
import { GENERATION_LIMIT_MS, overdueReason } from "#/lib/generation-limit";
import { fail, ok, type Result } from "#/lib/result";
import * as fal from "../ai/fal.server";
import { imageInfo } from "../ai/image-info";
import { UpstreamError } from "../ai/openrouter.server";
import {
	editInput,
	type SlotBrief,
	slotInput,
	winText,
} from "../ai/slot-input";
import {
	bestEffortDelete,
	referenceImage,
	stage,
	unstage,
} from "../storage/assets.server";
import { probeMp4 } from "../storage/mp4";
import { padPng } from "../storage/png";
import { hasEmptyWindow } from "../storage/png-window";
import {
	type AiDeps,
	approvedManifest,
	manifestById,
	parseScript,
} from "./campaigns.server";
import { getMarketRules } from "./market-rules.server";
import { getSlotRecipe } from "./slot-recipes.server";
import { newId, nowIso } from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * Slot production: once a campaign has a script, the reels its video
 * shows are made in the background while people work on the hook. Each game
 * has its own recipe (game_slot_recipes): its flat recording as it is, or every
 * slot video model remaking the script's gameplay moment from a promotional
 * video, with the game's frame and symbols as references and the market's
 * win amount. People pick one take in the preview.
 */

type SlotStatus = "queued" | "running" | "done" | "failed";

interface SlotRow {
	id: string;
	campaign_id: string;
	model: string;
	motion_file_id: string;
	source_start: number;
	source_end: number;
	prompt: string | null;
	request_id: string | null;
	status_url: string | null;
	response_url: string | null;
	status: SlotStatus;
	error: string | null;
	object_key: string | null;
	mime_type: string | null;
	byte_size: number | null;
	width: number | null;
	height: number | null;
	seconds: number | null;
	selected: number;
	picked_at: string | null;
	parent_id: string | null;
	request: string | null;
	dismissed_at: string | null;
	cutout_status: SlotStatus | null;
	cutout_status_url: string | null;
	cutout_response_url: string | null;
	cutout_error: string | null;
	cutout_key: string | null;
	cutout_mime: string | null;
	cutout_bytes: number | null;
	cutout_started_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface SlotView {
	id: string;
	model: string;
	status: SlotStatus;
	error: string | null;
	/** The take's video; null for the flat recording (shown in the preview). */
	mediaUrl: string | null;
	/** The take cut out of its background, once that is done. */
	cutoutUrl: string | null;
	cutout: SlotStatus | null;
	/** The take this one edits, its model, and the edit asked. */
	parentId: string | null;
	parentModel: string | null;
	request: string | null;
	/** Removed from the picker by a person. */
	dismissed: boolean;
	selected: boolean;
	/** Made from the script's current gameplay moment. */
	current: boolean;
	prompt: string | null;
	createdAt: string;
}

/** How long a claimed take may wait for its request before it counts as lost. */
const PREPARE_MS = 5 * 60 * 1000;
/** A take or cut-out still unanswered this long is cancelled (owner: 10 minutes). */
export const TAKE_STUCK_MS = GENERATION_LIMIT_MS;
export const CUTOUT_STUCK_MS = GENERATION_LIMIT_MS;
const overdue = (since: string | null, ms: number) =>
	since !== null && Date.now() - Date.parse(since) > ms;
/** The fragment models get: the script's moment, at least this long. */
const MIN_SOURCE_SECONDS = 3.2;
const TRIM_MODEL = "fal-ai/workflow-utilities/trim-video";
/** Bria answers with files on its own storage (Amazon S3), not fal's. */
export const cutoutHost = (url: URL) =>
	url.hostname.endsWith(".amazonaws.com") ||
	url.hostname === "bria.ai" ||
	url.hostname.endsWith(".bria.ai");
/** Older takes given a cut-out per check, so one check stays short. */
const BACKFILL_PER_CHECK = 3;
/** Cuts a finished take out of its background, as a transparent WebM. */
export const CUTOUT_MODEL = "bria/video/background-removal/v3";
const MAX_RESULT_BYTES = 200 * 1024 * 1024;
const MAX_REFERENCE_BYTES = 25 * 1024 * 1024;
/** The smallest side a reference may have (Wan needs 240, MiniMax 256). */
const MIN_REFERENCE_SIDE = 300;
/** Most symbols sent as references (models take fewer get the first). */
const MAX_ELEMENTS = 8;

interface Moment {
	motionFileId: string;
	start: number;
	end: number;
}

const isCurrent = (r: SlotRow, m: Moment | null) =>
	m !== null &&
	r.motion_file_id === m.motionFileId &&
	Math.abs(r.source_start - m.start) < 0.001 &&
	Math.abs(r.source_end - m.end) < 0.001;

/** The script's gameplay moment, lengthened to what the models accept. */
export function sourceMoment(
	gameplay: { motionFileId: string; start: number; end: number },
	duration: number,
): Moment {
	let start = gameplay.start;
	let end = Math.max(gameplay.end, start + MIN_SOURCE_SECONDS);
	if (end > duration) {
		end = duration;
		start = Math.max(
			0,
			end - Math.max(MIN_SOURCE_SECONDS, gameplay.end - gameplay.start),
		);
	}
	const r = (t: number) => Math.round(t * 1000) / 1000;
	return { motionFileId: gameplay.motionFileId, start: r(start), end: r(end) };
}

/**
 * Win banners the game's videos show, from the video descriptions: quoted
 * capitals in the notes of winning spins ("SENSATIONAL!").
 */
export function winWordsOf(manifest: ManifestBody): string[] {
	const words = new Set<string>();
	for (const m of manifest.motion)
		for (const s of m.segments) {
			if (!s.win || !s.notes) continue;
			for (const [, w] of s.notes.matchAll(
				/['"\u2018\u201c]([A-Z][A-Z !]{2,30}!?)['"\u2019\u201d]/g,
			))
				words.add(w.trim());
		}
	return [...words].slice(0, 8);
}

/**
 * How this game's reels are made, worked out from its assets (owner,
 * 2026-10-15: nobody picks it by hand): the frame with an empty window,
 * its still cut-out symbols (high, then special, then low; one each), its
 * mechanic and look from the manifest, and the win banners its videos show.
 * A stored recipe, where one exists, overrides it.
 */
export function recipeOf(
	manifest: ManifestBody,
	own: ManifestSlot | null,
	/** Assets stored as still images (animated GIFs can't be references). */
	stills: Set<string> | null = null,
	/** The frame asset whose middle is see-through, if the game has one. */
	frameAssetId: string | null = null,
): ManifestSlot {
	if (own) return own;
	const rank = (tier?: string) =>
		tier === "high" ? 0 : tier === "special" ? 1 : 2;
	const seen = new Set<string>();
	const elements = manifest.assets
		.filter(
			(a) =>
				a.role === "symbol" && a.alpha && (!stills || stills.has(a.assetId)),
		)
		.sort((x, y) => rank(x.tier) - rank(y.tier))
		.filter((a) => !seen.has(a.subject) && Boolean(seen.add(a.subject)))
		.slice(0, MAX_ELEMENTS)
		.map((a) => a.assetId);
	return {
		...(frameAssetId && { frameAssetId }),
		elementAssetIds: elements,
		look: `${manifest.game.mechanic}. ${manifest.game.description}`.slice(
			0,
			1000,
		),
		winWords: winWordsOf(manifest),
	};
}

/** The first of the game's frames with a see-through middle. */
async function emptyFrame(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
	manifest: ManifestBody,
) {
	const frames = manifest.assets.filter((a) => a.role === "frame" && a.alpha);
	for (const frame of frames) {
		const asset = await db
			.prepare(
				"SELECT object_key, byte_size FROM assets WHERE id = ? AND game_id = ? AND mime_type = 'image/png'",
			)
			.bind(frame.assetId, gameId)
			.first<{ object_key: string; byte_size: number }>();
		if (!asset || asset.byte_size > MAX_REFERENCE_BYTES) continue;
		const object = await bucket.get(asset.object_key);
		if (!object) continue;
		if (await hasEmptyWindow(new Uint8Array(await object.arrayBuffer())))
			return frame.assetId;
	}
	return null;
}

/**
 * The recipe a campaign of this game would use now: the stored override, or
 * the one worked out from its assets. For the Ad manifest page.
 */
export async function gameRecipe(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
) {
	const manifest = (await approvedManifest(db, gameId))?.body;
	if (!manifest) return null;
	const stored = await getSlotRecipe(db, gameId);
	if (stored) return { ...stored, automatic: false };
	const stills = await stillAssets(db, gameId);
	return {
		recipe: recipeOf(
			manifest,
			null,
			stills,
			await emptyFrame(db, bucket, gameId, manifest),
		),
		revision: 0,
		automatic: true,
	};
}

async function stillAssets(db: D1Database, gameId: string) {
	const { results } = await db
		.prepare(
			"SELECT id FROM assets WHERE game_id = ? AND download_only = 0 AND mime_type IN ('image/png', 'image/jpeg', 'image/webp')",
		)
		.bind(gameId)
		.all<{ id: string }>();
	return new Set(results.map((r) => r.id));
}

async function campaignOf(db: D1Database, campaignId: string) {
	const row = await db
		.prepare(
			`SELECT c.id, c.game_id, c.market_id, c.channel, c.win_amount, c.script,
				c.manifest_id, c.render_settings, g.name AS game_name
			FROM campaigns c JOIN games g ON g.id = c.game_id WHERE c.id = ?`,
		)
		.bind(campaignId)
		.first<{
			id: string;
			game_id: string;
			market_id: string;
			channel: "osmm" | "psmm";
			win_amount: number;
			script: string | null;
			manifest_id: string | null;
			render_settings: string | null;
			game_name: string;
		}>();
	if (!row) return null;
	const script = parseScript(row.script);
	// The same manifest the render reads.
	const manifest =
		(await approvedManifest(db, row.game_id))?.body ??
		(await manifestById(db, row.manifest_id));
	// The same gameplay moment the render plays.
	const withWin = showsWin(await getWinLimit(db, row.market_id, row.channel));
	const gameplay = manifest
		? (resolveGameplay(
				manifest,
				parseRenderSettings(row.render_settings).gameplay,
				script,
				withWin,
			)?.gameplay ?? null)
		: null;
	return { row, script, manifest, gameplay, withWin };
}

async function slotsOf(db: D1Database, campaignId: string) {
	const { results } = await db
		.prepare(
			"SELECT * FROM campaign_slots WHERE campaign_id = ? ORDER BY created_at, id",
		)
		.bind(campaignId)
		.all<SlotRow>();
	return results;
}

/** The campaign's takes for the page, newest moment first. */
export async function listSlots(
	db: D1Database,
	campaignId: string,
): Promise<SlotView[]> {
	const loaded = await campaignOf(db, campaignId);
	const gameplay = loaded?.gameplay ?? null;
	const motion = gameplay
		? loaded?.manifest?.motion.find(
				(m) => m.motionFileId === gameplay.motionFileId,
			)
		: undefined;
	const moment =
		gameplay && motion ? sourceMoment(gameplay, motion.duration) : null;
	const rows = await slotsOf(db, campaignId);
	const modelOf = new Map(rows.map((r) => [r.id, r.model]));
	return rows.map((r) => ({
		id: r.id,
		model: r.model,
		status: r.status,
		error: r.error,
		mediaUrl: r.object_key ? `/media/campaign-slots/${r.id}` : null,
		cutoutUrl: r.cutout_key ? `/media/campaign-slots/${r.id}?cut=1` : null,
		cutout: r.cutout_status,
		parentId: r.parent_id,
		parentModel: r.parent_id ? (modelOf.get(r.parent_id) ?? null) : null,
		request: r.request,
		dismissed: r.dismissed_at !== null,
		selected: r.selected === 1,
		current: isCurrent(r, moment),
		prompt: r.prompt,
		createdAt: r.created_at,
	}));
}

/**
 * Starts the takes the script's current moment doesn't have yet, or the
 * listed models again. Started once the script is written; safe to call
 * again (models with a take in progress or done are skipped).
 */
export async function startSlots(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
	again: SlotModelId[] = [],
): Promise<Result<{ started: number }>> {
	const loaded = await campaignOf(db, campaignId);
	if (!loaded) return fail("not_found", "Campaign not found.");
	const { row, script, manifest, gameplay } = loaded;
	if (!script) return fail("validation", "Write the script first.");
	if (!manifest)
		return fail(
			"validation",
			"This game's pictures haven't been described by the AI yet. Open the game page to describe them.",
		);
	if (!gameplay)
		return fail(
			"validation",
			"The game has no described gameplay video yet. Upload one under Motion assets.",
		);
	const motion = manifest.motion.find(
		(m) => m.motionFileId === gameplay.motionFileId,
	);
	if (!motion) return fail("validation", "The gameplay video is missing.");
	const moment = sourceMoment(gameplay, motion.duration);
	const own = (await getSlotRecipe(db, row.game_id))?.recipe ?? null;
	const recipe = recipeOf(
		manifest,
		own,
		await stillAssets(db, row.game_id),
		own ? null : await emptyFrame(db, bucket, row.game_id, manifest),
	);
	const now = nowIso();

	// A flat recording (a video with a crop around its reels) is offered as
	// it is, besides the models' takes; it is the pick until another is.
	let started = 0;
	if (motion.crop) {
		const claimed = await db
			.prepare(
				`INSERT INTO campaign_slots (id, campaign_id, model, motion_file_id, source_start, source_end,
					status, selected, created_at, updated_at, updated_by)
				SELECT ?, ?, ?, ?, ?, ?, 'done',
					NOT EXISTS (SELECT 1 FROM campaign_slots WHERE campaign_id = ? AND selected = 1
						AND motion_file_id = ? AND source_start = ? AND source_end = ?), ?, ?, ?
				WHERE NOT EXISTS (SELECT 1 FROM campaign_slots WHERE campaign_id = ? AND model = ?
					AND motion_file_id = ? AND source_start = ? AND source_end = ?)`,
			)
			.bind(
				newId(),
				campaignId,
				RECORDING,
				moment.motionFileId,
				moment.start,
				moment.end,
				campaignId,
				moment.motionFileId,
				moment.start,
				moment.end,
				now,
				now,
				editor,
				campaignId,
				RECORDING,
				moment.motionFileId,
				moment.start,
				moment.end,
			)
			.run();
		started += claimed.meta.changes;
	}

	if (!deps.falKey)
		return started
			? ok({ started })
			: fail(
					"validation",
					"The fal.ai key isn't set up, so slots can't be made.",
				);
	// Claim the takes first, in one batch, so a second call (another tab, a
	// reload while the video uploads) finds them and starts nothing. A model
	// is skipped while it has a take in progress or done; "again" only while
	// one is in progress.
	const wanted = SLOT_MODELS.map((m) => m.id).filter(
		(id) => !again.length || again.includes(id),
	);
	const claims = wanted.map((model) => ({ model, id: newId() }));
	await db.batch(
		claims.map(({ model, id }) =>
			db
				.prepare(
					`INSERT INTO campaign_slots (id, campaign_id, model, motion_file_id, source_start, source_end,
						status, created_at, updated_at, updated_by)
					SELECT ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?
					WHERE NOT EXISTS (SELECT 1 FROM campaign_slots WHERE campaign_id = ? AND model = ?
						AND motion_file_id = ? AND source_start = ? AND source_end = ?
						AND status IN (${again.length ? "'queued', 'running'" : "'queued', 'running', 'done'"}))`,
				)
				.bind(
					id,
					campaignId,
					model,
					moment.motionFileId,
					moment.start,
					moment.end,
					now,
					now,
					editor,
					campaignId,
					model,
					moment.motionFileId,
					moment.start,
					moment.end,
				),
		),
	);
	const { results: claimedRows } = await db
		.prepare(
			"SELECT id FROM campaign_slots WHERE id IN (SELECT value FROM json_each(?))",
		)
		.bind(JSON.stringify(claims.map((c) => c.id)))
		.all<{ id: string }>();
	const claimedIds = new Set(claimedRows.map((r) => r.id));
	const mine = claims.filter((c) => claimedIds.has(c.id));
	if (mine.length === 0) return ok({ started });
	return ok({
		started:
			started +
			(await makeTakes(
				db,
				bucket,
				row,
				recipe,
				moment,
				mine,
				deps,
				motion.duration,
			)),
	});
}

type CampaignRow = NonNullable<Awaited<ReturnType<typeof campaignOf>>>["row"];

/**
 * Prepares the source once (the moment cut on fal's side, the frame and
 * symbols uploaded) and sends each claimed take to its model. Takes that
 * can't be sent are marked failed with the reason. Returns how many went.
 */
async function makeTakes(
	db: D1Database,
	bucket: R2Bucket,
	row: CampaignRow,
	recipe: ManifestSlot,
	moment: Moment,
	takes: { model: SlotModelId; id: string; request?: string | null }[],
	deps: AiDeps,
	/** The library video's length, for models that need a longer fragment. */
	duration: number,
): Promise<number> {
	const fetcher = deps.fetcher ?? fetch;
	const failAll = async (message: string) => {
		for (const t of takes) await failSlot(db, t.id, message);
	};

	let videoUrl: string;
	let imageUrls: string[];
	let whole: string;
	try {
		// The script's moment, cut from the library video on fal's side.
		const file = await db
			.prepare(
				"SELECT object_key, mime_type FROM motion_files WHERE id = ? AND game_id = ?",
			)
			.bind(moment.motionFileId, row.game_id)
			.first<{ object_key: string; mime_type: string }>();
		const object = file && (await bucket.get(file.object_key));
		if (!file || !object) {
			await failAll("The gameplay video can't be read.");
			return 0;
		}
		whole = await fal.upload(
			deps.falKey,
			object,
			file.mime_type,
			"gameplay.mp4",
			fetcher,
		);
		videoUrl = await fal.run(
			deps.falKey,
			TRIM_MODEL,
			{ video_url: whole, start_time: moment.start, end_time: moment.end },
			fetcher,
		);
		imageUrls = await referenceImages(db, bucket, row.game_id, recipe, deps);
	} catch (error) {
		await failAll(
			error instanceof UpstreamError
				? error.message
				: "Slot production stopped unexpectedly.",
		);
		if (error instanceof UpstreamError) return 0;
		throw error;
	}

	const brief = await briefFor(
		db,
		row,
		recipe,
		Boolean(recipe.frameAssetId) && imageUrls.length > 0,
	);
	const seconds = moment.end - moment.start;
	// Models that need a longer source get their own fragment from the same
	// start (Seedance makes at least 4 seconds and keeps the source's length).
	const longer = new Map<number, string>();
	const fragmentFor = async (model: SlotModelId) => {
		const need = minSourceSeconds(model);
		if (seconds >= need) return { url: videoUrl, seconds };
		const end = Math.min(duration, moment.start + need);
		const start = Math.max(0, end - need);
		const cached = longer.get(need);
		const url =
			cached ??
			(await fal.run(
				deps.falKey,
				TRIM_MODEL,
				{ video_url: whole, start_time: start, end_time: end },
				fetcher,
			));
		longer.set(need, url);
		return { url, seconds: end - start };
	};

	let sent = 0;
	for (const { model, id, request } of takes) {
		let fragment: { url: string; seconds: number };
		try {
			fragment = await fragmentFor(model);
		} catch (error) {
			if (!(error instanceof UpstreamError)) throw error;
			await failSlot(db, id, error.message);
			continue;
		}
		const {
			prompt,
			input,
			fallbacks = [],
		} = slotInput(
			model,
			{ ...brief, request: request ?? null },
			{ videoUrl: fragment.url, imageUrls, seconds: fragment.seconds },
		);
		// The request, then simpler ones while the model calls it invalid.
		const tries = [input, ...fallbacks];
		let error: string | null = null;
		for (const [i, body] of tries.entries()) {
			try {
				const submission = await fal.submit(deps.falKey, model, body, fetcher);
				await db
					.prepare(
						`UPDATE campaign_slots SET prompt = ?, request_id = ?, status_url = ?, response_url = ?,
							updated_at = ? WHERE id = ?`,
					)
					.bind(
						i === 0
							? prompt
							: `${String(body.prompt ?? prompt)}\n\n(Simpler request ${i}: ${error})`,
						submission.requestId,
						submission.statusUrl,
						submission.responseUrl,
						nowIso(),
						id,
					)
					.run();
				sent++;
				error = null;
				break;
			} catch (e) {
				if (!(e instanceof UpstreamError)) throw e;
				error = e.message;
				if (!e.message.includes("(422)")) break;
			}
		}
		if (error !== null)
			await db
				.prepare(
					"UPDATE campaign_slots SET prompt = ?, status = 'failed', error = ?, updated_at = ? WHERE id = ?",
				)
				.bind(prompt, error.slice(0, 1000), nowIso(), id)
				.run();
	}
	return sent;
}

/** What the market allows the slot to show, for the models. */
async function briefFor(
	db: D1Database,
	row: CampaignRow,
	recipe: ManifestSlot,
	hasFrame: boolean,
): Promise<SlotBrief> {
	const limit = await getWinLimit(db, row.market_id, row.channel);
	const rules = await getMarketRules(db, row.market_id);
	const locale = await db
		.prepare(
			"SELECT amount_pattern, thousands_separator FROM market_locales WHERE market_id = ?",
		)
		.bind(row.market_id)
		.first<{ amount_pattern: string | null; thousands_separator: string }>();
	return {
		game: row.game_name,
		look: recipe.look,
		winWords: recipe.winWords,
		winText: showsWin(limit)
			? winText(
					row.win_amount,
					locale
						? {
								pattern: locale.amount_pattern,
								thousands: locale.thousands_separator,
							}
						: null,
				)
			: null,
		noMoney:
			hasRule(rules, "no_money_imagery") || hasRule(rules, "no_real_money"),
		hasFrame,
	};
}

/**
 * A person's edit of a finished take, in words: every edit model changes
 * that take as it is (not the source again), and the results are picked
 * like any take; the first is picked when ready if the edited take was
 * picked automatically (see refreshSlots).
 */
export async function editSlot(
	db: D1Database,
	bucket: R2Bucket,
	input: { campaignId: string; slotId: string; request: string },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ started: number }>> {
	const request = input.request.trim().slice(0, 1000);
	if (!request) return fail("validation", "Say what should change.");
	const loaded = await campaignOf(db, input.campaignId);
	if (!loaded) return fail("not_found", "Campaign not found.");
	const { row, manifest } = loaded;
	if (!manifest)
		return fail(
			"validation",
			"This game's pictures haven't been described by the AI yet. Open the game page to describe them.",
		);
	if (!deps.falKey)
		return fail(
			"validation",
			"The fal.ai key isn't set up, so slots can't be made.",
		);
	const parent = (await slotsOf(db, input.campaignId)).find(
		(r) => r.id === input.slotId,
	);
	if (parent?.status !== "done" || !parent.object_key)
		return fail("not_found", "That take isn't ready.");
	// Seedance makes at least 4 seconds and keeps the source's length.
	const models = EDIT_MODELS.filter(
		(m) => (parent.seconds ?? 0) >= minSourceSeconds(m) - 0.2,
	);
	const claims = models.map((model) => ({ model, id: newId() }));
	const now = nowIso();
	await db.batch(
		claims.map(({ model, id }) =>
			db
				.prepare(
					`INSERT INTO campaign_slots (id, campaign_id, model, motion_file_id, source_start, source_end,
						status, parent_id, request, created_at, updated_at, updated_by)
					SELECT ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?
					WHERE NOT EXISTS (SELECT 1 FROM campaign_slots WHERE parent_id = ? AND request = ?
						AND model = ? AND status IN ('queued', 'running'))`,
				)
				.bind(
					id,
					input.campaignId,
					model,
					parent.motion_file_id,
					parent.source_start,
					parent.source_end,
					parent.id,
					request,
					now,
					now,
					editor,
					parent.id,
					request,
					model,
				),
		),
	);
	const { results: claimedRows } = await db
		.prepare(
			"SELECT id FROM campaign_slots WHERE id IN (SELECT value FROM json_each(?))",
		)
		.bind(JSON.stringify(claims.map((c) => c.id)))
		.all<{ id: string }>();
	const claimed = new Set(claimedRows.map((r) => r.id));
	const mine = claims.filter((c) => claimed.has(c.id));
	if (mine.length === 0) return ok({ started: 0 });
	const fetcher = deps.fetcher ?? fetch;

	let videoUrl: string;
	try {
		const object = await bucket.get(parent.object_key);
		if (!object) {
			for (const c of mine)
				await failSlot(db, c.id, "The take's file is missing.");
			return fail("validation", "The take's file is missing.");
		}
		videoUrl = await fal.upload(
			deps.falKey,
			object,
			parent.mime_type ?? "video/mp4",
			"take.mp4",
			fetcher,
		);
	} catch (error) {
		if (!(error instanceof UpstreamError)) throw error;
		for (const c of mine) await failSlot(db, c.id, error.message);
		return fail("upstream", error.message);
	}
	const own = (await getSlotRecipe(db, row.game_id))?.recipe ?? null;
	const recipe = recipeOf(manifest, own);
	const brief = await briefFor(db, row, recipe, false);

	let started = 0;
	for (const { model, id } of mine) {
		const { prompt, input: body } = editInput(model, brief, {
			videoUrl,
			request,
		});
		try {
			const submission = await fal.submit(deps.falKey, model, body, fetcher);
			await db
				.prepare(
					`UPDATE campaign_slots SET prompt = ?, request_id = ?, status_url = ?, response_url = ?,
						updated_at = ? WHERE id = ?`,
				)
				.bind(
					prompt,
					submission.requestId,
					submission.statusUrl,
					submission.responseUrl,
					nowIso(),
					id,
				)
				.run();
			started++;
		} catch (e) {
			if (!(e instanceof UpstreamError)) throw e;
			await db
				.prepare(
					"UPDATE campaign_slots SET prompt = ?, status = 'failed', error = ?, updated_at = ? WHERE id = ?",
				)
				.bind(prompt, e.message.slice(0, 1000), nowIso(), id)
				.run();
		}
	}
	return ok({ started });
}

/** A take the person doesn't want: no longer offered, kept for comparisons. */
export async function dismissSlot(
	db: D1Database,
	input: { campaignId: string; slotId: string },
): Promise<Result> {
	const result = await db
		.prepare(
			"UPDATE campaign_slots SET dismissed_at = ?, selected = 0 WHERE id = ? AND campaign_id = ? AND selected = 0",
		)
		.bind(nowIso(), input.slotId, input.campaignId)
		.run();
	return result.meta.changes === 1
		? ok()
		: fail("validation", "Pick another take before removing this one.");
}

/** The frame first, then the symbols, on fal's CDN (smaller copies of oversized ones). */
async function referenceImages(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
	recipe: ManifestSlot,
	deps: AiDeps,
) {
	const ids = [
		...(recipe.frameAssetId ? [recipe.frameAssetId] : []),
		...recipe.elementAssetIds,
	];
	const urls: string[] = [];
	for (const id of ids) {
		const image = await referenceImage(
			db,
			bucket,
			id,
			gameId,
			MAX_REFERENCE_BYTES,
		);
		if (!image) continue;
		// Wan and MiniMax refuse the whole request over one image under 240
		// or 256 pixels (Big Bass Splash's fish symbol, 2026-10-15): small
		// PNGs get a transparent margin; other small images are left out.
		const size = imageInfo(image.bytes);
		if (
			size?.width &&
			size.height &&
			Math.min(size.width, size.height) < MIN_REFERENCE_SIDE
		) {
			const padded =
				image.mime === "image/png"
					? await padPng(image.bytes, MIN_REFERENCE_SIDE)
					: null;
			if (!padded) continue;
			image.bytes = padded.bytes;
		}
		urls.push(
			await fal.upload(
				deps.falKey,
				image.bytes.slice().buffer,
				image.mime,
				`${id}.${image.mime.split("/")[1]}`,
				deps.fetcher ?? fetch,
			),
		);
	}
	return urls;
}

/**
 * Checks running takes and copies finished videos into R2 with their size
 * and length. The first finished take of the current moment is picked until
 * a person picks another. A finished edit takes over the pick only from a
 * take picked that way, and only if nobody has picked since it was asked
 * for: a person's pick stays (owner, 2026-10-15). Takes stuck far longer
 * than models take are given up.
 */
export async function refreshSlots(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.falKey) return ok();
	const fetcher = deps.fetcher ?? fetch;
	const active = (await slotsOf(db, campaignId)).filter(
		(r) => r.status === "queued" || r.status === "running",
	);
	for (const slot of active) {
		if (!slot.status_url || !slot.response_url) {
			// Still being prepared (the source uploads first); lost after that.
			if (Date.now() - Date.parse(slot.created_at) > PREPARE_MS)
				await failSlot(db, slot.id, "Lost track of this request.");
			continue;
		}
		try {
			const state = await fal.status(deps.falKey, slot.status_url, fetcher);
			if (state === "queued" || state === "running") {
				if (overdue(slot.created_at, TAKE_STUCK_MS)) {
					await fal.cancel(deps.falKey, slot.status_url, fetcher);
					await failSlot(db, slot.id, overdueReason("result"));
					continue;
				}
				if (state !== slot.status)
					await db
						.prepare(
							"UPDATE campaign_slots SET status = ?, updated_at = ? WHERE id = ?",
						)
						.bind(state, nowIso(), slot.id)
						.run();
				continue;
			}
			const outcome = await fal.result(deps.falKey, slot.response_url, fetcher);
			if ("error" in outcome) {
				await failSlot(db, slot.id, outcome.error);
				continue;
			}
			const file = await fetcher(outcome.fileUrl);
			const mime = (file.headers.get("content-type") ?? "")
				.split(";")[0]
				.trim();
			if (!file.ok || mime !== "video/mp4") {
				await failSlot(
					db,
					slot.id,
					`Unexpected result file (${mime || file.status}).`,
				);
				continue;
			}
			const bytes = new Uint8Array(await file.arrayBuffer());
			const size = probeMp4(bytes);
			if (bytes.byteLength > MAX_RESULT_BYTES || !size) {
				await failSlot(db, slot.id, "The result isn't a readable video.");
				continue;
			}
			const key = `campaigns/${campaignId}/slots/${newId()}.mp4`;
			await stage(db, key, "campaign file pending").run();
			try {
				await bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
			} catch (error) {
				await bestEffortDelete(db, bucket, [key]);
				throw error;
			}
			await db.batch([
				db
					.prepare(
						`UPDATE campaign_slots SET status = 'done', error = NULL, object_key = ?, mime_type = ?,
							byte_size = ?, width = ?, height = ?, seconds = ?,
							selected = NOT EXISTS (SELECT 1 FROM campaign_slots o
								WHERE o.campaign_id = ? AND o.selected = 1 AND o.motion_file_id = ?
									AND o.source_start = ? AND o.source_end = ?)
								OR (EXISTS (SELECT 1 FROM campaign_slots p
										WHERE p.id = ? AND p.selected = 1 AND p.picked_at IS NULL)
									AND NOT EXISTS (SELECT 1 FROM campaign_slots q
										WHERE q.campaign_id = ? AND q.picked_at >= ?)),
							updated_at = ?, updated_by = ? WHERE id = ?`,
					)
					.bind(
						key,
						mime,
						bytes.byteLength,
						size.width,
						size.height,
						size.seconds,
						campaignId,
						slot.motion_file_id,
						slot.source_start,
						slot.source_end,
						slot.parent_id,
						campaignId,
						slot.created_at,
						nowIso(),
						editor,
						slot.id,
					),
				// A pick from an earlier moment no longer applies.
				db
					.prepare(
						`UPDATE campaign_slots SET selected = 0 WHERE campaign_id = ? AND selected = 1 AND id != ?
							AND EXISTS (SELECT 1 FROM campaign_slots n WHERE n.id = ? AND n.selected = 1)`,
					)
					.bind(campaignId, slot.id, slot.id),
				unstage(db, key),
			]);
			await startCutout(db, slot.id, outcome.fileUrl, deps);
		} catch (error) {
			if (error instanceof UpstreamError) {
				await failSlot(db, slot.id, error.message);
				continue;
			}
			throw error;
		}
	}
	await refreshCutouts(db, bucket, campaignId, deps);
	return ok();
}

/**
 * Sends a finished take to the background-removal model, which returns it
 * as a transparent WebM: the slot alone, to set into the video's scene.
 */
async function startCutout(
	db: D1Database,
	slotId: string,
	videoUrl: string,
	deps: AiDeps,
) {
	try {
		const submission = await fal.submit(
			deps.falKey,
			CUTOUT_MODEL,
			{
				video_url: videoUrl,
				background_color: "Transparent",
				output_container_and_codec: "webm_vp9",
				preserve_audio: false,
			},
			deps.fetcher ?? fetch,
		);
		await db
			.prepare(
				`UPDATE campaign_slots SET cutout_status = 'queued', cutout_status_url = ?,
					cutout_response_url = ?, cutout_error = NULL, cutout_started_at = ? WHERE id = ?`,
			)
			.bind(submission.statusUrl, submission.responseUrl, nowIso(), slotId)
			.run();
	} catch (error) {
		if (!(error instanceof UpstreamError)) throw error;
		await failCutout(db, slotId, error.message);
	}
}

/** Copies finished cut-outs into R2. A failed one leaves the take as it is. */
async function refreshCutouts(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	deps: AiDeps,
) {
	const fetcher = deps.fetcher ?? fetch;
	const slots = await slotsOf(db, campaignId);
	// Takes from before cut-outs (or whose cut-out never started) get one,
	// a few per check, from their stored file.
	const missing = slots
		.filter(
			(r) =>
				r.status === "done" &&
				r.object_key &&
				r.model !== RECORDING &&
				r.cutout_status === null,
		)
		.slice(0, BACKFILL_PER_CHECK);
	for (const slot of missing) {
		const object = slot.object_key && (await bucket.get(slot.object_key));
		if (!object) {
			await failCutout(db, slot.id, "The take's file is missing.");
			continue;
		}
		try {
			const url = await fal.upload(
				deps.falKey,
				object,
				slot.mime_type ?? "video/mp4",
				"take.mp4",
				fetcher,
			);
			await startCutout(db, slot.id, url, deps);
		} catch (error) {
			if (!(error instanceof UpstreamError)) throw error;
			await failCutout(db, slot.id, error.message);
		}
	}
	const active = slots.filter(
		(r) => r.cutout_status === "queued" || r.cutout_status === "running",
	);
	for (const slot of active) {
		if (!slot.cutout_status_url || !slot.cutout_response_url) {
			await failCutout(db, slot.id, "Lost track of the cut-out.");
			continue;
		}
		try {
			const state = await fal.status(
				deps.falKey,
				slot.cutout_status_url,
				fetcher,
			);
			if (state === "queued" || state === "running") {
				if (overdue(slot.cutout_started_at, CUTOUT_STUCK_MS)) {
					await fal.cancel(deps.falKey, slot.cutout_status_url, fetcher);
					await failCutout(db, slot.id, overdueReason("cut-out"));
					continue;
				}
				if (state !== slot.cutout_status)
					await db
						.prepare("UPDATE campaign_slots SET cutout_status = ? WHERE id = ?")
						.bind(state, slot.id)
						.run();
				continue;
			}
			const outcome = await fal.result(
				deps.falKey,
				slot.cutout_response_url,
				fetcher,
				cutoutHost,
			);
			if ("error" in outcome) {
				await failCutout(db, slot.id, outcome.error);
				continue;
			}
			const file = await fetcher(outcome.fileUrl);
			const mime = (file.headers.get("content-type") ?? "")
				.split(";")[0]
				.trim();
			const bytes = new Uint8Array(await file.arrayBuffer());
			if (
				!file.ok ||
				mime !== "video/webm" ||
				bytes.byteLength === 0 ||
				bytes.byteLength > MAX_RESULT_BYTES
			) {
				await failCutout(
					db,
					slot.id,
					`Unexpected cut-out file (${mime || file.status}).`,
				);
				continue;
			}
			const key = `campaigns/${campaignId}/slots/${newId()}.webm`;
			await stage(db, key, "campaign file pending").run();
			try {
				await bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
			} catch (error) {
				await bestEffortDelete(db, bucket, [key]);
				throw error;
			}
			await db.batch([
				db
					.prepare(
						`UPDATE campaign_slots SET cutout_status = 'done', cutout_key = ?, cutout_mime = ?,
							cutout_bytes = ?, cutout_error = NULL WHERE id = ?`,
					)
					.bind(key, mime, bytes.byteLength, slot.id),
				unstage(db, key),
			]);
			// AE can't import the WebM: its MOV copy is made now, for the export.
			await deps.onCutoutStored?.(key);
		} catch (error) {
			if (error instanceof UpstreamError) {
				await failCutout(db, slot.id, error.message);
				continue;
			}
			throw error;
		}
	}
}

async function failCutout(db: D1Database, id: string, error: string) {
	await db
		.prepare(
			"UPDATE campaign_slots SET cutout_status = 'failed', cutout_error = ? WHERE id = ?",
		)
		.bind(error.slice(0, 1000), id)
		.run();
}

async function failSlot(db: D1Database, id: string, error: string) {
	await db
		.prepare(
			"UPDATE campaign_slots SET status = 'failed', error = ?, updated_at = ? WHERE id = ?",
		)
		.bind(error.slice(0, 1000), nowIso(), id)
		.run();
}

/** A person's pick, recorded for comparing the models later. */
export async function selectSlot(
	db: D1Database,
	input: { campaignId: string; slotId: string },
	editor: string,
): Promise<Result> {
	const slot = await db
		.prepare(
			"SELECT id FROM campaign_slots WHERE id = ? AND campaign_id = ? AND status = 'done'",
		)
		.bind(input.slotId, input.campaignId)
		.first<{ id: string }>();
	if (!slot) return fail("not_found", "That take isn't ready.");
	const now = nowIso();
	await db.batch([
		db
			.prepare(
				"UPDATE campaign_slots SET selected = 0 WHERE campaign_id = ? AND id != ?",
			)
			.bind(input.campaignId, input.slotId),
		db
			.prepare(
				"UPDATE campaign_slots SET selected = 1, picked_at = ?, updated_at = ?, updated_by = ? WHERE id = ?",
			)
			.bind(now, now, editor, input.slotId),
	]);
	return ok();
}

/** A take's video, or its cut-out. */
export async function getSlotFile(db: D1Database, slotId: string, cut = false) {
	return cut
		? db
				.prepare(
					"SELECT cutout_key AS object_key, cutout_mime AS mime_type FROM campaign_slots WHERE id = ? AND cutout_key IS NOT NULL",
				)
				.bind(slotId)
				.first<{ object_key: string; mime_type: string }>()
		: db
				.prepare(
					"SELECT object_key, mime_type FROM campaign_slots WHERE id = ? AND object_key IS NOT NULL",
				)
				.bind(slotId)
				.first<{ object_key: string; mime_type: string }>();
}

/**
 * The picked take the render plays, when it was made from the script's
 * current moment; null for the flat recording or no pick (the cropped
 * footage, as before).
 */
export async function pickedSlot(
	db: D1Database,
	campaignId: string,
	moment: Moment,
) {
	const row = await db
		.prepare(
			`SELECT * FROM campaign_slots WHERE campaign_id = ? AND selected = 1 AND status = 'done'
				AND object_key IS NOT NULL AND motion_file_id = ?
				AND abs(source_start - ?) < 0.001 AND abs(source_end - ?) < 0.001`,
		)
		.bind(campaignId, moment.motionFileId, moment.start, moment.end)
		.first<SlotRow>();
	// Takes of retired models still play once picked; the recording plays as
	// the cropped footage.
	return row && row.model !== RECORDING ? row : null;
}
