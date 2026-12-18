import { showsWin } from "#/features/automation/win-limits";
import {
	type ActsScript,
	actsIssue,
	actsProblems,
	actsScript,
	actsSeconds,
	changesStoryboard,
	parseActs,
	type ScriptAct,
} from "#/features/campaigns/acts";
import { modelLabel, TOP_VIDEO_MODELS } from "#/features/campaigns/ai-models";
import type { MarketRules } from "#/features/compliance/rules";
import type { ManifestBody } from "#/features/manifest/schema";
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
	type ActsContext,
	actClipPrompt,
	actStillEditPrompt,
	actStillPrompt,
	buildActsMessages,
	buildDirectionMessages,
	directedClipPrompt,
} from "../campaigns/acts-prompt.server";
import { toDataUrl } from "../campaigns/prompt.server";
import { bestEffortDelete, stage, unstage } from "../storage/assets.server";
import {
	type AiDeps,
	approvedManifest,
	assetDataUrl,
	campaignModels,
	campaignRules,
	getModels,
	imageUrls,
	MAX_IMAGE_BYTES,
} from "./campaigns.server";
import { getMarketRules } from "./market-rules.server";
import {
	clearGuards,
	guard,
	isGuardFailure,
	isMissingSchema,
	newId,
	nowIso,
} from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * A video in acts (live casino campaigns; owner, 2026-11-10): the script an
 * LLM writes as one round of the game in short shots, and the storyboard,
 * one still per act, which a person edits and approves before any clip is
 * made. Migration 0058; before it is applied a campaign has no acts and
 * every write here says so.
 */

type JobKind = "still" | "clip";
type JobStatus = "queued" | "running" | "done" | "failed";

export interface ActJobRow {
	id: string;
	campaign_id: string;
	act_id: string;
	kind: JobKind;
	aspect: "tall" | "wide";
	model: string;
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
}

export interface ActJobView {
	id: string;
	actId: string;
	kind: JobKind;
	/** Empty for people who aren't admins. */
	model: string;
	/** "Kling 3.0 Pro": the model of a video, shown to everyone. */
	modelName: string | null;
	status: JobStatus;
	error: string | null;
	mediaUrl: string | null;
	selected: boolean;
	/** Null for people who aren't admins. */
	prompt: string | null;
	parentJobId: string | null;
	/** The person's change request, for changed stills. */
	request: string | null;
	createdAt: string;
}

/** A game video an act can play a piece of. */
export interface ActFootageChoice {
	motionFileId: string;
	file: string;
	playUrl: string;
}

const NOT_READY =
	"Videos in acts aren't switched on yet: migration 0058 hasn't been applied to the database.";
const STILL_SIZE = "1024x1536";
/**
 * The model that writes the acts: breaking a round into shots that cut
 * well needs the strongest one (owner, 2026-11-19); the admins' script
 * model stands in when it can't be reached.
 */
export const ACTS_SCRIPT_MODEL = "openai/gpt-6.1-sol";
/** Takes an act keeps, changed ones included. */
export const MAX_ACT_STILLS = 8;
/** The game's own art sent with a still, besides the look to match. */
const MAX_ART = 3;
const STILL_TYPES: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
};

export interface ActsRow {
	id: string;
	game_id: string;
	brand_id: string;
	market_id: string;
	channel: "osmm" | "psmm";
	brief: string;
	revision: number;
	render_settings: string | null;
	video_kind?: string | null;
	acts?: string | null;
	acts_model?: string | null;
	acts_written_at?: string | null;
	acts_approved_at?: string | null;
	acts_approved_by?: string | null;
	game_name: string;
	brand_name: string;
	market_code: string;
	market_name: string;
	provider_name: string;
	language: string | null;
}

const ACTS_SELECT = `SELECT c.*, g.name AS game_name, b.name AS brand_name, m.code AS market_code,
	m.name AS market_name, p.name AS provider_name, l.language
	FROM campaigns c JOIN games g ON g.id = c.game_id JOIN brands b ON b.id = c.brand_id
	JOIN markets m ON m.id = c.market_id JOIN providers p ON p.id = g.provider_id
	LEFT JOIN market_locales l ON l.market_id = c.market_id WHERE c.id = ?`;

export const campaignRow = (db: D1Database, id: string) =>
	db.prepare(ACTS_SELECT).bind(id).first<ActsRow>();

export const isActs = (row: Pick<ActsRow, "video_kind">) =>
	row.video_kind === "acts";

/** Runs the statements if the campaign still has this revision. */
async function guarded(
	db: D1Database,
	input: { id: string; revision: number },
	statements: D1PreparedStatement[],
): Promise<Result> {
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM campaigns WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			...statements,
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		if (isMissingSchema(error)) return fail("validation", NOT_READY);
		throw error;
	}
	return ok();
}

export async function jobsOf(db: D1Database, campaignId: string) {
	try {
		const { results } = await db
			.prepare(
				"SELECT * FROM campaign_act_jobs WHERE campaign_id = ? ORDER BY created_at DESC, id",
			)
			.bind(campaignId)
			.all<ActJobRow>();
		return results;
	} catch (error) {
		if (isMissingSchema(error)) return [];
		throw error;
	}
}

/** The game's videos a browser plays, which a footage act can use. */
async function footageChoices(
	db: D1Database,
	gameId: string,
): Promise<ActFootageChoice[]> {
	const { results } = await db
		.prepare(
			`SELECT id, original_filename, inline_playback, preview_status FROM motion_files
			WHERE game_id = ? AND mime_type LIKE 'video/%' ORDER BY kind, display_order, id`,
		)
		.bind(gameId)
		.all<{
			id: string;
			original_filename: string;
			inline_playback: number;
			preview_status: string | null;
		}>();
	// A MOV plays through its WebM preview, once that exists.
	return results.flatMap((r) =>
		r.inline_playback === 1 || r.preview_status === "ready"
			? [
					{
						motionFileId: r.id,
						file: r.original_filename,
						playUrl: `/media/motion/${r.id}?variant=${r.inline_playback === 1 ? "play" : "preview"}`,
					},
				]
			: [],
	);
}

const toView = (r: ActJobRow, isAdmin: boolean): ActJobView => ({
	id: r.id,
	actId: r.act_id,
	kind: r.kind,
	// Models and prompts are for admins; everyone else sees results.
	model: isAdmin ? r.model : "",
	// A video's model shows to everyone, so takes can be compared.
	modelName: r.kind === "clip" ? modelLabel(r.model).split(" · ")[0] : null,
	status: r.status,
	error: r.error,
	mediaUrl: r.object_key ? `/media/campaign-act-jobs/${r.id}` : null,
	selected: r.selected === 1,
	prompt: isAdmin ? r.prompt : null,
	parentJobId: r.parent_job_id,
	request: r.request,
	createdAt: r.created_at,
});

/**
 * The campaign's video in acts for its page, or null for a campaign whose
 * video is the slot kind (every campaign before migration 0058).
 */
export async function getActs(db: D1Database, id: string, isAdmin: boolean) {
	const row = await campaignRow(db, id);
	if (!row || !isActs(row)) return null;
	const script = parseActs(row.acts);
	const footage = await footageChoices(db, row.game_id);
	return {
		script,
		seconds: script ? actsSeconds(script) : 0,
		problems: script
			? actsProblems(
					script,
					footage.map((f) => f.motionFileId),
				)
			: [],
		model: isAdmin ? (row.acts_model ?? null) : null,
		writtenAt: row.acts_written_at ?? null,
		approvedAt: row.acts_approved_at ?? null,
		approvedBy: row.acts_approved_by ?? null,
		jobs: (await jobsOf(db, id)).map((j) => toView(j, isAdmin)),
		footage,
	};
}
export type ActsView = NonNullable<Awaited<ReturnType<typeof getActs>>>;

/**
 * The game's own art an image or script model sees: its backgrounds (the
 * studio), key art, props (the wheel, the table) and people, a few of each.
 */
async function liveArt(
	db: D1Database,
	bucket: R2Bucket,
	manifest: ManifestBody | null,
	gameId: string,
	limit: number,
) {
	if (!manifest) return [];
	const order = ["background", "key_art", "prop", "character"];
	const picked = order
		.flatMap((role) => manifest.assets.filter((a) => a.role === role))
		.slice(0, limit * 2);
	const art: { assetId: string; url: string }[] = [];
	for (const a of picked) {
		if (art.length >= limit) break;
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

function checkReply(text: string) {
	let raw: unknown;
	try {
		raw = parseJsonReply(text);
	} catch {
		return { script: null, problems: ["The reply wasn't valid JSON."] };
	}
	const parsed = actsScript.safeParse(raw);
	if (!parsed.success)
		return {
			script: null,
			problems: parsed.error.issues
				.slice(0, 10)
				.map((i) => `${i.path.join(".") || "root"}: ${i.message}`),
		};
	// The model writes generated acts; a person swaps one for game footage.
	const script: ActsScript = {
		...parsed.data,
		acts: parsed.data.acts.map((a) => ({
			...a,
			kind: "generated" as const,
			footage: null,
		})),
	};
	const problems = actsProblems(script, []);
	const total = actsSeconds(script);
	if (total < 8 || total > 20)
		problems.push(
			`The acts and the closing last ${total} s together; write 10-15 s.`,
		);
	const ids = new Set(script.cast.map((c) => c.id));
	for (const [i, a] of script.acts.entries()) {
		if (a.shows.length === 0)
			problems.push(`acts[${i}].shows: list the cast ids visible in the act.`);
		const unknown = a.shows.filter((id) => !ids.has(id));
		if (unknown.length)
			problems.push(`acts[${i}].shows: ${unknown.join(", ")} isn't a cast id.`);
		if (!a.transition)
			problems.push(`acts[${i}].transition: choose how the act hands over.`);
	}
	const people = new Set(
		script.cast.filter((c) => c.kind === "person").map((c) => c.id),
	);
	const withPeople = script.acts.filter((a) =>
		a.shows.some((id) => people.has(id)),
	).length;
	if (people.size && withPeople > Math.ceil(script.acts.length / 2))
		problems.push(
			`A person is in ${withPeople} of ${script.acts.length} acts; at most half may show one. Make the others macros or point-of-view shots of the game's objects in motion, with only the object in "shows".`,
		);
	return { script, problems };
}

/**
 * Asks the LLM for the script in acts from what is known about the game
 * (its profile, described files and art, when it has them), checks it and
 * asks once more with the problems. Replaces the campaign's acts; stills
 * made for acts whose ids remain stay with them.
 */
export async function writeActs(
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
	const row = await campaignRow(db, input.id);
	if (!row) return fail("not_found", "Campaign not found.");
	if (!isActs(row)) return fail("validation", NOT_READY);
	if (row.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
	const manifest = (await approvedManifest(db, row.game_id))?.body ?? null;
	const rules = await getMarketRules(db, row.market_id);
	const ctx: ActsContext = {
		game: { name: row.game_name, provider: row.provider_name },
		manifest,
		brand: { name: row.brand_name },
		market: {
			code: row.market_code,
			name: row.market_name,
			language: row.language,
		},
		channel: row.channel,
		showsWin: showsWin(await getWinLimit(db, row.market_id, row.channel)),
		rules,
		brief: row.brief,
		gameArt: await liveArt(db, bucket, manifest, row.game_id, 5),
		copyExamples: await imageUrls(db, bucket, row.brand_id, "copy", 3),
	};
	const models = await getModels(db);

	let script = null as ActsScript | null;
	let problems: string[] = [];
	let previous: string | undefined;
	// The stronger model first; the admins' script model when it can't be
	// reached, so a script is still written.
	let usedModel = ACTS_SCRIPT_MODEL;
	const ask = async (model: string) => {
		for (let attempt = 0; attempt < 2 && !script; attempt++) {
			const reply = await chatJson(
				deps.openrouterKey,
				model,
				buildActsMessages(ctx, problems, previous),
				deps.fetcher,
			);
			usedModel = reply.model;
			previous = reply.text;
			const checked = checkReply(reply.text);
			if (checked.script && checked.problems.length === 0) {
				script = checked.script;
				problems = [];
			} else {
				problems = checked.problems;
				if (checked.script && attempt === 1) script = checked.script;
			}
		}
	};
	try {
		try {
			await ask(ACTS_SCRIPT_MODEL);
		} catch (error) {
			if (
				!(error instanceof UpstreamError) ||
				models.scriptModel === ACTS_SCRIPT_MODEL
			)
				throw error;
			console.error("acts script model failed", error.message);
			problems = [];
			previous = undefined;
			await ask(models.scriptModel);
		}
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	if (!script)
		return fail(
			"upstream",
			"The AI wrote a script that doesn't fit, twice. Write it again, or ask an admin to pick another script model.",
			problems,
		);
	const now = nowIso();
	const saved = await guarded(db, input, [
		db
			.prepare(
				`UPDATE campaigns SET acts = ?, acts_model = ?, acts_written_at = ?, acts_approved_at = NULL,
					acts_approved_by = NULL, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
			)
			.bind(JSON.stringify(script), usedModel, now, now, editor, input.id),
	]);
	return saved.ok ? ok({ problems }) : saved;
}

/**
 * Saves a person's edits to the acts; they must still parse. An edit that
 * changes what the storyboard shows reopens an approved storyboard.
 */
export async function saveActs(
	db: D1Database,
	input: { id: string; revision: number; script: unknown },
	editor: string,
): Promise<Result<{ problems: string[]; reopened: boolean }>> {
	const parsed = actsScript.safeParse(input.script);
	if (!parsed.success)
		return fail("validation", "Some script fields need another look.", [
			...new Set(parsed.error.issues.map(actsIssue)),
		]);
	const row = await campaignRow(db, input.id);
	if (!row) return fail("not_found", "Campaign not found.");
	if (!isActs(row)) return fail("validation", NOT_READY);
	const before = parseActs(row.acts);
	if (!before) return fail("validation", "Write the script first.");
	const reopened =
		Boolean(row.acts_approved_at) && changesStoryboard(before, parsed.data);
	const now = nowIso();
	const saved = await guarded(db, input, [
		db
			.prepare(
				`UPDATE campaigns SET acts = ?, revision = revision + 1, updated_at = ?, updated_by = ?
					${reopened ? ", acts_approved_at = NULL, acts_approved_by = NULL" : ""} WHERE id = ?`,
			)
			.bind(JSON.stringify(parsed.data), now, editor, input.id),
	]);
	if (!saved.ok) return saved;
	const footage = await footageChoices(db, row.game_id);
	return ok({
		problems: actsProblems(
			parsed.data,
			footage.map((f) => f.motionFileId),
		),
		reopened,
	});
}

const stillsOf = (jobs: ActJobRow[], actId: string) =>
	jobs.filter(
		(j) => j.act_id === actId && j.kind === "still" && j.aspect === "tall",
	);

export const pickedStill = (jobs: ActJobRow[], actId: string) =>
	stillsOf(jobs, actId).find(
		(j) => j.selected === 1 && j.status === "done" && j.object_key,
	);

async function jobDataUrl(bucket: R2Bucket, job: ActJobRow) {
	if (!job.object_key || !job.mime_type) return null;
	const object = await bucket.get(job.object_key);
	return object
		? toDataUrl(new Uint8Array(await object.arrayBuffer()), job.mime_type)
		: null;
}

/** Stores a finished still and makes it the act's picked one. */
async function storeStill(
	db: D1Database,
	bucket: R2Bucket,
	editor: string,
	file: {
		campaignId: string;
		actId: string;
		model: string;
		prompt: string;
		bytes: Uint8Array;
		mime: string;
		parentJobId?: string;
		request?: string;
	},
) {
	const ext = STILL_TYPES[file.mime] ?? "bin";
	const key = `campaigns/${file.campaignId}/acts/${newId()}.${ext}`;
	await stage(db, key, "campaign act still pending").run();
	try {
		await bucket.put(key, file.bytes, {
			httpMetadata: { contentType: file.mime },
		});
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	const now = nowIso();
	const id = newId();
	await db.batch([
		db
			.prepare(
				"UPDATE campaign_act_jobs SET selected = 0 WHERE campaign_id = ? AND act_id = ? AND kind = 'still' AND aspect = 'tall'",
			)
			.bind(file.campaignId, file.actId),
		db
			.prepare(
				`INSERT INTO campaign_act_jobs (id, campaign_id, act_id, kind, aspect, model, status, object_key,
					mime_type, byte_size, selected, prompt, parent_job_id, request, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, 'still', 'tall', ?, 'done', ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				file.campaignId,
				file.actId,
				file.model,
				key,
				file.mime,
				file.bytes.byteLength,
				file.prompt,
				file.parentJobId ?? null,
				file.request ?? null,
				now,
				now,
				editor,
			),
		// A new picture is a new storyboard to approve.
		db
			.prepare(
				"UPDATE campaigns SET acts_approved_at = NULL, acts_approved_by = NULL WHERE id = ?",
			)
			.bind(file.campaignId),
		unstage(db, key),
	]);
	return id;
}

/**
 * Makes one more still of an act with the campaign's image model. Every
 * still ends with the script's one look, cast and continuity, sees the
 * game's own art, and (for every act but the one that sets the look) sees
 * the picked still of the first generated act that has one, so the
 * storyboard reads as one film. The new still becomes the act's pick.
 */
export async function makeActStill(
	db: D1Database,
	bucket: R2Bucket,
	input: { campaignId: string; actId: string; model?: string },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ jobId: string }>> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Still generation isn't set up: add the OPENROUTER_API_KEY secret to the Worker.",
		);
	const row = await campaignRow(db, input.campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	if (!isActs(row)) return fail("validation", NOT_READY);
	const script = parseActs(row.acts);
	if (!script) return fail("validation", "Write the script first.");
	const act = script.acts.find((a) => a.id === input.actId);
	if (!act) return fail("not_found", "That act is gone. Reload the page.");
	if (act.kind !== "generated")
		return fail("validation", "This act plays the game's own footage.");
	const jobs = await jobsOf(db, input.campaignId);
	if (stillsOf(jobs, act.id).length >= MAX_ACT_STILLS)
		return fail(
			"validation",
			`That's the full set: an act keeps ${MAX_ACT_STILLS} stills at most. Pick one of these, or change the act's words.`,
		);
	// The look to match: the first generated act with a picked still, unless
	// that is this act (it sets the look).
	const lookAct = script.acts.find(
		(a) => a.kind === "generated" && pickedStill(jobs, a.id),
	);
	const lookJob =
		lookAct && lookAct.id !== act.id ? pickedStill(jobs, lookAct.id) : null;
	const look = lookJob ? await jobDataUrl(bucket, lookJob) : null;
	const manifest = (await approvedManifest(db, row.game_id))?.body ?? null;
	const art = await liveArt(db, bucket, manifest, row.game_id, MAX_ART);
	const prompt = actStillPrompt(
		script,
		act,
		{ look: Boolean(look), gameArt: art.length },
		(await campaignRules(db, input.campaignId)).rules,
	);
	const imageModel =
		input.model ?? (await campaignModels(db, input.campaignId)).imageModel;
	const references = [...(look ? [look] : []), ...art.map((a) => a.url)];
	try {
		const generated = await generateImage(
			deps.openrouterKey,
			imageModel,
			prompt,
			references.length ? references : null,
			STILL_SIZE,
			deps.fetcher,
		);
		const jobId = await storeStill(db, bucket, editor, {
			campaignId: input.campaignId,
			actId: act.id,
			model: imageModel,
			prompt,
			bytes: generated.bytes,
			mime: generated.mime,
		});
		return ok({ jobId });
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		if (isMissingSchema(error)) return fail("validation", NOT_READY);
		throw error;
	}
}

/** Changes an act's still as the person asks; the result becomes the pick. */
export async function editActStill(
	db: D1Database,
	bucket: R2Bucket,
	input: { campaignId: string; jobId: string; request: string; model?: string },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ jobId: string }>> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Changing stills needs the OPENROUTER_API_KEY secret on the Worker.",
		);
	const request = input.request.trim();
	if (!request) return fail("validation", "Say what should change.");
	const jobs = await jobsOf(db, input.campaignId);
	const source = jobs.find(
		(j) => j.id === input.jobId && j.kind === "still" && j.status === "done",
	);
	const still = source ? await jobDataUrl(bucket, source) : null;
	if (!source || !still) return fail("not_found", "That still is gone.");
	if (stillsOf(jobs, source.act_id).length >= MAX_ACT_STILLS)
		return fail(
			"validation",
			`That's the full set: an act keeps ${MAX_ACT_STILLS} stills at most. Pick one of these.`,
		);
	const prompt = actStillEditPrompt(
		request,
		(await campaignRules(db, input.campaignId)).rules,
	);
	const imageModel =
		input.model ?? (await campaignModels(db, input.campaignId)).imageModel;
	try {
		const generated = await generateImage(
			deps.openrouterKey,
			imageModel,
			prompt,
			[still],
			STILL_SIZE,
			deps.fetcher,
		);
		const jobId = await storeStill(db, bucket, editor, {
			campaignId: input.campaignId,
			actId: source.act_id,
			model: imageModel,
			prompt,
			bytes: generated.bytes,
			mime: generated.mime,
			parentJobId: source.id,
			request,
		});
		return ok({ jobId });
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
}

/** Makes a still the one its act shows; the storyboard needs approving again. */
export async function selectActStill(
	db: D1Database,
	input: { campaignId: string; jobId: string },
): Promise<Result> {
	const job = (await jobsOf(db, input.campaignId)).find(
		(j) =>
			j.id === input.jobId &&
			j.kind === "still" &&
			j.status === "done" &&
			j.object_key,
	);
	if (!job) return fail("not_found", "That still is gone.");
	if (job.selected === 1) return ok();
	await db.batch([
		db
			.prepare(
				"UPDATE campaign_act_jobs SET selected = 0 WHERE campaign_id = ? AND act_id = ? AND kind = 'still' AND aspect = ?",
			)
			.bind(input.campaignId, job.act_id, job.aspect),
		db
			.prepare("UPDATE campaign_act_jobs SET selected = 1 WHERE id = ?")
			.bind(job.id),
		db
			.prepare(
				"UPDATE campaigns SET acts_approved_at = NULL, acts_approved_by = NULL WHERE id = ?",
			)
			.bind(input.campaignId),
	]);
	return ok();
}

/**
 * Approves the storyboard, which opens the clips: every generated act has
 * a picked still and every footage act its piece of video. `approved`
 * false reopens it.
 */
export async function approveStoryboard(
	db: D1Database,
	input: { id: string; revision: number; approved: boolean },
	editor: string,
): Promise<Result> {
	const row = await campaignRow(db, input.id);
	if (!row) return fail("not_found", "Campaign not found.");
	if (!isActs(row)) return fail("validation", NOT_READY);
	const script = parseActs(row.acts);
	if (!script) return fail("validation", "Write the script first.");
	const now = nowIso();
	if (!input.approved)
		return guarded(db, input, [
			db
				.prepare(
					`UPDATE campaigns SET acts_approved_at = NULL, acts_approved_by = NULL,
						revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(now, editor, input.id),
		]);
	const footage = await footageChoices(db, row.game_id);
	const jobs = await jobsOf(db, input.id);
	const missing = script.acts.flatMap((a, i) =>
		a.kind === "generated" && !pickedStill(jobs, a.id)
			? [`Act ${i + 1} (${a.title}) has no still yet.`]
			: [],
	);
	const problems = [
		...actsProblems(
			script,
			footage.map((f) => f.motionFileId),
		),
		...missing,
	];
	if (problems.length)
		return fail("validation", "The storyboard isn't complete yet.", problems);
	return guarded(db, input, [
		db
			.prepare(
				`UPDATE campaigns SET acts_approved_at = ?, acts_approved_by = ?, revision = revision + 1,
					updated_at = ?, updated_by = ? WHERE id = ?`,
			)
			.bind(now, editor, now, editor, input.id),
	]);
}

export async function getActJobFile(db: D1Database, jobId: string) {
	try {
		return await db
			.prepare(
				"SELECT object_key, mime_type FROM campaign_act_jobs WHERE id = ? AND object_key IS NOT NULL",
			)
			.bind(jobId)
			.first<{ object_key: string; mime_type: string }>();
	} catch (error) {
		if (isMissingSchema(error)) return null;
		throw error;
	}
}

// Videos per act ---------------------------------------------------------------

/** Takes an act keeps. */
export const MAX_ACT_CLIPS = 6;
/**
 * The length asked of the video model. An act plays 1-5 s of its clip, and
 * every model in the list makes 5 s (the hook's clips are asked the same).
 */
const CLIP_SECONDS = 5;
const CLIP_TYPES: Record<string, string> = {
	"video/mp4": "mp4",
	"video/webm": "webm",
};
const MAX_CLIP_BYTES = 200 * 1024 * 1024;

const clipsOf = (jobs: ActJobRow[], actId: string) =>
	jobs.filter(
		(j) => j.act_id === actId && j.kind === "clip" && j.aspect === "tall",
	);
const isBusy = (j: ActJobRow) =>
	j.status === "queued" || j.status === "running";

/** In a failed take's reason when the model took the still for a real person. */
const REFUSES_PEOPLE = "took this still for a real person";
const NO_MODEL_TAKES_IT =
	"None of the video models would animate this still: each took it for a real person. Change the still (a wider shot, hands only, or the person seen from behind) and make the video again.";
/**
 * How often one model is asked again after such a refusal. Seedance 2.5's
 * check is hit and miss: the same still, sent the same way, is refused one
 * time and animated the next (tested on fal, 2026-11-19: 1 refusal in 6).
 */
const PEOPLE_TRIES = 3;
/**
 * Seedance 2.5's US-hosted endpoint, used when asking again: it never
 * refused in the same tests (8 of 8).
 */
const SEEDANCE = "bytedance/seedance-2.5/image-to-video";
const SEEDANCE_US = "bytedance/seedance-2.5/us/image-to-video";

/** Whether a model turned the still away as a likeness of a real person. */
export const refusedForPeople = (error: string) =>
	/likeness|real (people|person)|partner_validation|private information/i.test(
		error,
	);

/** A failure in words a designer can act on; the raw one goes to the log. */
export function clipFailure(error: string, model: string) {
	const name = modelLabel(model).split(" · ")[0];
	if (refusedForPeople(error)) return `${name} ${REFUSES_PEOPLE}.`;
	if (/content_policy|safety|moderat|flagged|sensitive|prohibited/i.test(error))
		return `${name}'s safety filter refused this act. Change the still or the act's words, or pick another video model.`;
	if (/\(402\)|balance|credits|locked/i.test(error))
		return "The fal.ai account ran out of credits. Ask an admin to top it up, then make the video again.";
	if (/\(429\)|rate limit|too many/i.test(error))
		return `${name} is busy right now. Make the video again in a minute.`;
	return `${name} couldn't make this video. Make it again, or pick another video model.`;
}

/**
 * The campaign's video model first, then the owner's first choices. The
 * list's other models are never switched to on their own.
 */
const modelOrder = (first: string) => [
	...new Set([first, ...(TOP_VIDEO_MODELS as readonly string[])]),
];

/**
 * Sends an act's still to the first model in `models` that takes it and
 * records the take as queued. A model that turns the still away at once as
 * a real person is skipped for the next one. Null when every model did.
 */
async function submitClip(
	db: D1Database,
	clip: {
		campaignId: string;
		actId: string;
		stillId: string;
		image: string;
		prompt: string;
		/** The person's direction for this take, if they gave one. */
		request?: string | null;
	},
	models: string[],
	editor: string,
	deps: AiDeps,
	/** Asking the first model again after it took the still for a person. */
	again = false,
) {
	for (const [i, model] of models.entries()) {
		let submission: fal.FalSubmission;
		try {
			submission = await fal.submit(
				deps.falKey,
				// The take keeps the model's own id, wherever it is hosted.
				again && i === 0 && model === SEEDANCE ? SEEDANCE_US : model,
				hookClipInput(model, {
					prompt: clip.prompt,
					image: clip.image,
					seconds: CLIP_SECONDS,
				}),
				deps.fetcher,
			);
		} catch (error) {
			if (error instanceof UpstreamError && refusedForPeople(error.message))
				continue;
			if (error instanceof UpstreamError) {
				console.error("act clip refused", model, error.message);
				throw new UpstreamError(clipFailure(error.message, model));
			}
			throw error;
		}
		const now = nowIso();
		await db
			.prepare(
				`INSERT INTO campaign_act_jobs (id, campaign_id, act_id, kind, aspect, model, request_id,
					status_url, response_url, status, prompt, parent_job_id, request, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, 'clip', 'tall', ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				newId(),
				clip.campaignId,
				clip.actId,
				model,
				submission.requestId,
				submission.statusUrl,
				submission.responseUrl,
				clip.prompt,
				clip.stillId,
				clip.request ?? null,
				now,
				now,
				editor,
			)
			.run();
		return model;
	}
	return null;
}

/**
 * A person's direction written out as the take's motion by the script
 * model, which sees the still: in positive, timed terms a video model
 * follows ("no spinning" alone changes nothing). Their own words when the
 * model can't be reached.
 */
async function writeDirection(
	act: ScriptAct,
	direction: string,
	still: string,
	fallbackModel: string,
	market: { market: string; rules: MarketRules },
	deps: AiDeps,
) {
	if (!deps.openrouterKey) return direction;
	for (const model of new Set([ACTS_SCRIPT_MODEL, fallbackModel])) {
		try {
			const reply = await chatJson(
				deps.openrouterKey,
				model,
				buildDirectionMessages(act, direction, still, market),
				deps.fetcher,
			);
			const raw = parseJsonReply(reply.text) as { prompt?: unknown };
			if (typeof raw?.prompt === "string" && raw.prompt.trim().length > 20)
				return raw.prompt.trim().slice(0, 1500);
		} catch (error) {
			if (!(error instanceof UpstreamError) && !(error instanceof SyntaxError))
				throw error;
		}
	}
	return direction;
}

/**
 * Starts one more video take of each given act (every generated act that
 * has none, without `actIds`) with the campaign's video model, from the
 * act's picked still. Only for an approved storyboard. An act already being
 * made is left alone.
 */
export async function startActClips(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		campaignId: string;
		actIds?: string[];
		direction?: string;
		model?: string;
	},
	editor: string,
	deps: AiDeps,
): Promise<Result<{ started: number }>> {
	if (!deps.falKey)
		return fail(
			"upstream",
			"Video generation isn't set up: add the FAL_KEY secret to the Worker.",
		);
	const row = await campaignRow(db, input.campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	if (!isActs(row)) return fail("validation", NOT_READY);
	const script = parseActs(row.acts);
	if (!script) return fail("validation", "Write the script first.");
	if (!row.acts_approved_at)
		return fail(
			"validation",
			"Approve the storyboard first: videos are made from its stills.",
		);
	const jobs = await jobsOf(db, input.campaignId);
	const generated = script.acts.filter((a) => a.kind === "generated");
	const wanted = input.actIds
		? generated.filter((a) => input.actIds?.includes(a.id))
		: generated.filter((a) => clipsOf(jobs, a.id).length === 0);
	const acts = wanted.filter((a) => !clipsOf(jobs, a.id).some(isBusy));
	if (acts.length === 0) return ok({ started: 0 });
	// A person's direction is for the one take they asked for.
	const direction =
		acts.length === 1 ? input.direction?.trim() || undefined : undefined;
	// Failed takes don't count: only videos that exist or are being made.
	const full = acts.find(
		(a) =>
			clipsOf(jobs, a.id).filter((j) => j.status !== "failed").length >=
			MAX_ACT_CLIPS,
	);
	if (full)
		return fail(
			"validation",
			`That's the full set: an act keeps ${MAX_ACT_CLIPS} videos at most. Pick one of act ${script.acts.indexOf(full) + 1}'s, or clear its videos.`,
		);
	const { videoModel, scriptModel } = await campaignModels(
		db,
		input.campaignId,
	);
	const market = await campaignRules(db, input.campaignId);
	const { rules } = market;
	// A model picked for this one take leads; the campaign's otherwise.
	const order = modelOrder(
		(acts.length === 1 ? input.model : undefined) ?? videoModel,
	);
	const outcomes = await Promise.allSettled(
		acts.map(async (act) => {
			const still = pickedStill(jobs, act.id);
			const image = still ? await jobDataUrl(bucket, still) : null;
			if (!still || !image)
				throw new UpstreamError(
					`Act ${script.acts.indexOf(act) + 1} has no still to start from.`,
				);
			const sent = await submitClip(
				db,
				{
					campaignId: input.campaignId,
					actId: act.id,
					stillId: still.id,
					image,
					prompt: direction
						? directedClipPrompt(
								await writeDirection(
									act,
									direction,
									image,
									scriptModel,
									market,
									deps,
								),
								act,
								rules,
							)
						: actClipPrompt(script, act, rules),
					request: direction ?? null,
				},
				order,
				editor,
				deps,
			);
			if (!sent) throw new UpstreamError(NO_MODEL_TAKES_IT);
		}),
	);
	const failed = outcomes.filter((o) => o.status === "rejected");
	if (failed.length === outcomes.length) {
		const reason = (failed[0] as PromiseRejectedResult).reason;
		if (reason instanceof UpstreamError)
			return fail("upstream", reason.message);
		throw reason;
	}
	return ok({ started: outcomes.length - failed.length });
}

/** Marks a take in flight as failed; false when another check already did. */
async function failJob(db: D1Database, id: string, error: string) {
	const done = await db
		.prepare(
			"UPDATE campaign_act_jobs SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status IN ('queued', 'running')",
		)
		.bind(error.slice(0, 500), nowIso(), id)
		.run();
	return (done.meta?.changes ?? 1) > 0;
}

/**
 * Checks the acts' videos being made and copies finished files into R2.
 * Called by the campaign page while any is in flight, and by the cron. A
 * video unanswered after 10 minutes is cancelled and marked failed. The
 * first finished video of an act is its pick until a person picks another.
 */
export async function refreshActJobs(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result> {
	if (!deps.falKey) return ok();
	const fetcher = deps.fetcher ?? fetch;
	const all = await jobsOf(db, campaignId);
	const active = all.filter(isBusy);
	for (const job of active) {
		if (!job.status_url || !job.response_url) {
			await failJob(db, job.id, "Lost track of this request.");
			continue;
		}
		try {
			const state = await fal.status(deps.falKey, job.status_url, fetcher);
			if (state === "queued" || state === "running") {
				if (Date.now() - Date.parse(job.created_at) > GENERATION_LIMIT_MS) {
					await fal.cancel(deps.falKey, job.status_url, fetcher);
					await failJob(db, job.id, overdueReason("video"));
				} else if (state !== job.status)
					await db
						.prepare(
							"UPDATE campaign_act_jobs SET status = ?, updated_at = ? WHERE id = ?",
						)
						.bind(state, nowIso(), job.id)
						.run();
				continue;
			}
			const outcome = await fal.result(deps.falKey, job.response_url, fetcher);
			if ("error" in outcome) {
				console.error("act clip failed", job.model, outcome.error);
				const reason = clipFailure(outcome.error, job.model);
				// Only the check that marks the take failed goes on to replace
				// it, so two checks at once never start two replacements.
				if (!(await failJob(db, job.id, reason))) continue;
				// The model took the still for a real person, which its check
				// does at random: it is asked again, then the next first choice.
				const still = refusedForPeople(outcome.error)
					? all.find((j) => j.id === job.parent_job_id)
					: null;
				const image = still ? await jobDataUrl(bucket, still) : null;
				if (!still || !image) continue;
				const refusals = all.filter(
					(j) =>
						j.kind === "clip" &&
						j.act_id === job.act_id &&
						j.parent_job_id === still.id &&
						(j.id === job.id || j.error?.includes(REFUSES_PEOPLE)),
				);
				const tries = (model: string) =>
					refusals.filter((j) => j.model === model).length;
				const again = tries(job.model) < PEOPLE_TRIES;
				const order = again
					? [job.model]
					: modelOrder(job.model).filter((m) => tries(m) === 0);
				let next: string | null = null;
				try {
					next = await submitClip(
						db,
						{
							campaignId,
							actId: job.act_id,
							stillId: still.id,
							image,
							prompt: job.prompt ?? "",
							request: job.request,
						},
						order,
						editor,
						deps,
						again,
					);
				} catch (error) {
					if (!(error instanceof UpstreamError)) throw error;
				}
				await db
					.prepare("UPDATE campaign_act_jobs SET error = ? WHERE id = ?")
					.bind(
						(next === job.model
							? `${reason} Its check is hit and miss, so it is trying again.`
							: next
								? `${reason} ${modelLabel(next).split(" · ")[0]} is making it instead.`
								: `${reason} ${NO_MODEL_TAKES_IT}`
						).slice(0, 500),
						job.id,
					)
					.run();
				continue;
			}
			const file = await fetcher(outcome.fileUrl);
			const mime = (file.headers.get("content-type") ?? "")
				.split(";")[0]
				.trim();
			const ext = CLIP_TYPES[mime];
			if (!file.ok || !ext) {
				await failJob(
					db,
					job.id,
					`Unexpected result file (${mime || file.status}).`,
				);
				continue;
			}
			const bytes = new Uint8Array(await file.arrayBuffer());
			if (bytes.byteLength === 0 || bytes.byteLength > MAX_CLIP_BYTES) {
				await failJob(db, job.id, "The result file is empty or too large.");
				continue;
			}
			const key = `campaigns/${campaignId}/acts/${newId()}.${ext}`;
			await stage(db, key, "campaign act clip pending").run();
			try {
				await bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
			} catch (error) {
				await bestEffortDelete(db, bucket, [key]);
				throw error;
			}
			await db.batch([
				db
					.prepare(
						`UPDATE campaign_act_jobs SET status = 'done', error = NULL, object_key = ?, mime_type = ?,
							byte_size = ?, selected = NOT EXISTS (SELECT 1 FROM campaign_act_jobs o
								WHERE o.campaign_id = ? AND o.act_id = ? AND o.kind = 'clip' AND o.aspect = ? AND o.selected = 1),
							updated_at = ?, updated_by = ? WHERE id = ?`,
					)
					.bind(
						key,
						mime,
						bytes.byteLength,
						campaignId,
						job.act_id,
						job.aspect,
						nowIso(),
						editor,
						job.id,
					),
				unstage(db, key),
			]);
		} catch (error) {
			if (error instanceof UpstreamError) {
				console.error("act clip check failed", job.model, error.message);
				await failJob(db, job.id, clipFailure(error.message, job.model));
				continue;
			}
			throw error;
		}
	}
	return ok();
}

/** Makes a finished video the one its act plays. */
export async function selectActClip(
	db: D1Database,
	input: { campaignId: string; jobId: string },
): Promise<Result> {
	const job = (await jobsOf(db, input.campaignId)).find(
		(j) =>
			j.id === input.jobId &&
			j.kind === "clip" &&
			j.status === "done" &&
			j.object_key,
	);
	if (!job) return fail("not_found", "That video is gone.");
	await db.batch([
		db
			.prepare(
				"UPDATE campaign_act_jobs SET selected = 0 WHERE campaign_id = ? AND act_id = ? AND kind = 'clip' AND aspect = ?",
			)
			.bind(input.campaignId, job.act_id, job.aspect),
		db
			.prepare("UPDATE campaign_act_jobs SET selected = 1 WHERE id = ?")
			.bind(job.id),
	]);
	return ok();
}

/**
 * Clears videos so they can be made again, with another model if the
 * person likes: every take of the given acts (of all acts without
 * `actIds`), or only one take with `jobId`. Videos being made are
 * cancelled. The stills and the storyboard's approval stay.
 */
export async function clearActClips(
	db: D1Database,
	bucket: R2Bucket,
	input: { campaignId: string; actIds?: string[]; jobId?: string },
	deps: Pick<AiDeps, "falKey" | "fetcher">,
): Promise<Result<{ cleared: number }>> {
	const clips = (await jobsOf(db, input.campaignId)).filter(
		(j) =>
			j.kind === "clip" &&
			(input.jobId
				? j.id === input.jobId
				: !input.actIds || input.actIds.includes(j.act_id)),
	);
	if (clips.length === 0) return ok({ cleared: 0 });
	for (const job of clips)
		if (isBusy(job) && job.status_url && deps.falKey)
			await fal.cancel(deps.falKey, job.status_url, deps.fetcher);
	const keys = clips.flatMap((j) => (j.object_key ? [j.object_key] : []));
	// Files are registered for cleanup before their rows go, so a failed
	// delete is swept later instead of leaving files nothing points at.
	await db.batch([
		...keys.map((key) => stage(db, key, "campaign act clip cleared")),
		...clips.map((j) =>
			db
				.prepare(
					"DELETE FROM campaign_act_jobs WHERE id = ? AND campaign_id = ?",
				)
				.bind(j.id, input.campaignId),
		),
	]);
	await bestEffortDelete(db, bucket, keys);
	// An act whose pick was cleared plays its newest remaining video.
	const left = (await jobsOf(db, input.campaignId)).filter(
		(j) => j.kind === "clip" && j.status === "done" && j.object_key,
	);
	const unpicked = [...new Set(left.map((j) => j.act_id))].flatMap((actId) => {
		const takes = left.filter((j) => j.act_id === actId);
		return takes.some((j) => j.selected === 1) ? [] : [takes[0].id];
	});
	if (unpicked.length)
		await db.batch(
			unpicked.map((id) =>
				db
					.prepare("UPDATE campaign_act_jobs SET selected = 1 WHERE id = ?")
					.bind(id),
			),
		);
	return ok({ cleared: clips.length });
}

/** Campaigns with an act's video in flight, for the cron. */
export async function campaignsWithActJobs(db: D1Database, limit: number) {
	try {
		const { results } = await db
			.prepare(
				"SELECT DISTINCT campaign_id FROM campaign_act_jobs WHERE status IN ('queued', 'running') LIMIT ?",
			)
			.bind(limit)
			.all<{ campaign_id: string }>();
		return results.map((r) => r.campaign_id);
	} catch (error) {
		if (isMissingSchema(error)) return [];
		throw error;
	}
}
