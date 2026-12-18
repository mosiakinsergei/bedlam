import { type ActsScript, parseActs } from "#/features/campaigns/acts";
import {
	type MakeSoundInput,
	parseSoundSettings,
	type SoundBrief,
	type SoundSettings,
	type SoundTimelineInput,
	type SoundView,
	type StoredBrief,
	soundBrief,
	VOICES,
} from "#/features/campaigns/sound";
import { hasRule } from "#/features/compliance/rules";
import type { ManifestBody } from "#/features/manifest/schema";
import { fail, ok, type Result } from "#/lib/result";
import { ACTS_SFX } from "#/render/acts-sound";
import {
	musicSections,
	type RenderAudio,
	type RenderSound,
	SFX,
	SFX_ROLES,
	type SfxRole,
} from "#/render/sound";
import { type AddSoundSpec, fileName, type RenderSpec } from "#/render/spec";
import {
	type Audio,
	composeMusic,
	type ElevenLabsDeps,
	Refused,
	soundEffect,
	speak,
} from "../ai/elevenlabs.server";
import { upload } from "../ai/fal.server";
import { channelsOf, normalizePcm } from "../ai/loudness";
import {
	type ChatMessage,
	chatJson,
	parseJsonReply,
	UpstreamError,
} from "../ai/openrouter.server";
import { bestEffortDelete, stage, unstage } from "../storage/assets.server";
import { getBuiltSlotState } from "./campaign-built-slots.server";
import type { FileRow, Renderer } from "./campaign-renders.server";
import {
	approvedManifest,
	getModels,
	manifestById,
	parseScript,
} from "./campaigns.server";
import { getMarketRules } from "./market-rules.server";
import { newId, nowIso } from "./util.server";

/**
 * A campaign's sound (DEVELOPMENT_PLAN.md phase 7). A model writes the brief
 * from the game (its world, what its characters and symbols are, what the
 * slot does); ElevenLabs, through fal.ai, makes the music (in the style of the game's own
 * recording where it accepts one), every effect and, when switched on, the
 * win title's voice. Each file is a row in `campaign_sounds`; the newest
 * finished one of each role is used. The videos place them on their own
 * events (src/render/sound.ts), so one set of sounds serves every format
 * and version.
 *
 * fal answers with the audio itself, so the request that asks for
 * the sound makes it; a request cut off midway leaves rows `running`, which
 * read as failed once they are older than any call takes.
 */

export interface SoundDeps {
	/** fal.ai's key: ElevenLabs is reached through fal. */
	falKey: string;
	openrouterKey: string;
	fetcher?: typeof fetch;
	/** Waits between fal retries; tests pass one that doesn't. */
	sleep?: (ms: number) => Promise<void>;
}

type SoundRole = "music" | "voice" | SfxRole;

interface SoundRow {
	id: string;
	role: SoundRole;
	status: "running" | "done" | "failed";
	error: string | null;
	object_key: string | null;
	mime_type: string | null;
	byte_size: number | null;
	seconds: number | null;
	created_at: string;
}

/**
 * Loudness each file is brought to (RMS of its active part, dBFS); the mix
 * levels in src/render/sound.ts are set against these.
 */
const TARGET_DB: Partial<Record<SoundRole, number>> & { effect: number } = {
	music: -18,
	ambience: -22,
	voice: -16,
	effect: -17,
};
/** Files are kept as WAV once matched; earlier MP3s are made again. */
const WAV = "audio/wav";
const matched = (row: SoundRow | undefined) => row?.mime_type === WAV;

/** ElevenLabs calls on fal at once, kept well under fal's concurrency limit. */
const CONCURRENT_CALLS = 4;

/** Runs `work` over `items`, at most `limit` at a time. */
async function pool<T>(
	items: T[],
	limit: number,
	work: (item: T) => Promise<void>,
) {
	let next = 0;
	const lane = async () => {
		while (next < items.length) await work(items[next++]);
	};
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, lane),
	);
}

/** A row still running after this long was cut off. */
const RUNNING_LIMIT_MS = 6 * 60 * 1000;
/** A recording larger than this isn't sent as the music's reference. */
const MAX_REFERENCE_BYTES = 60 * 1024 * 1024;
/** How much of the reference conditions the music (the model takes up to 30 s). */
const REFERENCE_MS = 25_000;

const notSetUp = "Sound isn't set up: add the FAL_KEY secret to the Worker.";

async function campaignRow(db: D1Database, campaignId: string) {
	return db
		.prepare(
			`SELECT c.id, c.game_id, c.market_id, c.manifest_id, c.script, c.sound_settings,
				c.video_kind, c.acts, g.name AS game_name
			FROM campaigns c JOIN games g ON g.id = c.game_id WHERE c.id = ?`,
		)
		.bind(campaignId)
		.first<{
			id: string;
			game_id: string;
			market_id: string;
			manifest_id: string | null;
			script: string | null;
			sound_settings: string | null;
			video_kind: string | null;
			acts: string | null;
			game_name: string;
		}>();
}

async function soundRows(db: D1Database, campaignId: string) {
	const { results } = await db
		.prepare(
			`SELECT id, role, status, error, object_key, mime_type, byte_size, seconds, created_at
			FROM campaign_sounds WHERE campaign_id = ? ORDER BY created_at DESC, id`,
		)
		.bind(campaignId)
		.all<SoundRow>();
	const now = Date.now();
	return results.map((r) =>
		r.status === "running" && now - Date.parse(r.created_at) > RUNNING_LIMIT_MS
			? { ...r, status: "failed" as const, error: "Making it was interrupted." }
			: r,
	);
}

/** The newest finished file of each role. */
function current(rows: SoundRow[]) {
	const out = new Map<SoundRole, SoundRow>();
	for (const r of rows)
		if (r.status === "done" && r.object_key && !out.has(r.role))
			out.set(r.role, r);
	return out;
}

/** What the editor shows; the brief (the prompts) only for admins. */
export async function getSoundView(
	db: D1Database,
	campaignId: string,
	isAdmin: boolean,
): Promise<SoundView> {
	const row = await db
		.prepare("SELECT sound_settings FROM campaigns WHERE id = ?")
		.bind(campaignId)
		.first<{ sound_settings: string | null }>();
	const settings = parseSoundSettings(row?.sound_settings);
	const rows = await soundRows(db, campaignId);
	const done = current(rows);
	// Failures since each role's last success, newest first.
	const errors = [
		...new Set(
			rows
				.filter((r) => {
					if (r.status !== "failed" || !r.error) return false;
					const last = done.get(r.role);
					return !last || last.created_at < r.created_at;
				})
				.map((r) => `${labelOf(r.role)}: ${r.error}`),
		),
	].slice(0, 4);
	const music = done.get("music");
	return {
		off: Boolean(settings.off),
		voice: Boolean(settings.voice),
		making: rows.some((r) => r.status === "running"),
		music: {
			ready: Boolean(music),
			summary: settings.brief?.music.summary ?? null,
			seconds: music ? (settings.musicSeconds ?? music.seconds) : null,
		},
		fx: SFX_ROLES.filter((r) => done.has(r)),
		voiceReady: done.has("voice"),
		// Made before loudness matching: made again as missing.
		stale: [...done.values()].some((r) => !matched(r)),
		errors,
		reference: settings.reference
			? {
					used: settings.reference.used,
					note: settings.reference.note ?? null,
				}
			: null,
		brief: isAdmin ? (settings.brief ?? null) : null,
	};
}

const labelOf = (role: SoundRole) =>
	role === "music" ? "Music" : role === "voice" ? "Voice" : SFX[role].label;

/** The campaign's sound as render input, or null for a silent video. */
export async function soundForRender(
	db: D1Database,
	campaignId: string,
	ref: (row: Pick<FileRow, "object_key" | "mime_type" | "byte_size">) => string,
): Promise<RenderSound | null> {
	const row = await db
		.prepare("SELECT sound_settings FROM campaigns WHERE id = ?")
		.bind(campaignId)
		.first<{ sound_settings: string | null }>();
	const settings = parseSoundSettings(row?.sound_settings);
	if (settings.off) return null;
	const done = current(await soundRows(db, campaignId));
	if (done.size === 0) return null;
	const audio = (r: SoundRow | undefined): RenderAudio | null =>
		r?.object_key
			? {
					url: ref({
						object_key: r.object_key,
						mime_type: r.mime_type ?? "audio/mpeg",
						byte_size: r.byte_size ?? 0,
					}),
					seconds: r.seconds ?? 0,
				}
			: null;
	const fx: RenderSound["fx"] = {};
	for (const role of SFX_ROLES) {
		const file = audio(done.get(role));
		if (file) fx[role] = file;
	}
	return {
		music: audio(done.get("music")),
		fx,
		voice: settings.voice ? audio(done.get("voice")) : null,
	};
}

/** The switches: sound off (silent videos) and the win title's voice. */
export async function setSoundSwitches(
	db: D1Database,
	input: { id: string; off?: boolean; voice?: boolean },
): Promise<Result> {
	const row = await db
		.prepare("SELECT sound_settings FROM campaigns WHERE id = ?")
		.bind(input.id)
		.first<{ sound_settings: string | null }>();
	if (!row) return fail("not_found", "Campaign not found.");
	const settings = parseSoundSettings(row.sound_settings);
	await saveSettings(db, input.id, {
		...settings,
		...(input.off !== undefined && { off: input.off }),
		...(input.voice !== undefined && { voice: input.voice }),
	});
	return ok();
}

/** Not a content edit: the campaign's revision stays, so autosaves never clash with it. */
async function saveSettings(
	db: D1Database,
	campaignId: string,
	settings: SoundSettings,
) {
	await db
		.prepare("UPDATE campaigns SET sound_settings = ? WHERE id = ?")
		.bind(JSON.stringify(settings), campaignId)
		.run();
}

/** What the brief model reads about the game and this campaign's video. */
interface SoundContext {
	game: string;
	theme: string[];
	description: string;
	mechanic: string;
	features: string[];
	/** The game's characters, symbols and props, by subject. */
	subjects: string[];
	hook: { concept: string; action: string; character: string } | null;
	slot: {
		kind: "built" | "footage";
		mode: string | null;
		characters: string[];
		winTitle: string | null;
	};
	noMoney: boolean;
	/**
	 * A video in acts (live casino): its idea and what happens act by act,
	 * in place of the hook and the slot.
	 */
	acts?: { concept: string; look: string; shots: string[] } | null;
}

async function soundContext(
	db: D1Database,
	campaign: NonNullable<Awaited<ReturnType<typeof campaignRow>>>,
): Promise<SoundContext | null> {
	const manifest: ManifestBody | null =
		(await approvedManifest(db, campaign.game_id))?.body ??
		(await manifestById(db, campaign.manifest_id));
	const acts = campaign.video_kind === "acts" ? parseActs(campaign.acts) : null;
	// A video in acts is written for games without described files too.
	if (!manifest && acts) {
		const rules = await getMarketRules(db, campaign.market_id);
		return {
			game: campaign.game_name,
			theme: ["live casino"],
			description: acts.concept,
			mechanic: "A live casino game, hosted in a studio.",
			features: [],
			subjects: acts.cast.map((c) => `${c.name}: ${c.look.slice(0, 140)}`),
			hook: null,
			slot: { kind: "footage", mode: null, characters: [], winTitle: null },
			noMoney:
				hasRule(rules, "no_money_imagery") || hasRule(rules, "no_real_money"),
			acts: actsBrief(acts),
		};
	}
	if (!manifest) return null;
	const script = parseScript(campaign.script);
	const seen = new Set<string>();
	const subjects = manifest.assets
		.filter((a) =>
			["character", "symbol", "prop", "multiplier"].includes(a.role),
		)
		.filter((a) => !seen.has(a.subject) && Boolean(seen.add(a.subject)))
		.slice(0, 24)
		.map(
			(a) =>
				`${a.subject} (${a.role}${a.tier ? `, ${a.tier}` : ""}): ${a.description.slice(0, 140)}`,
		);
	const heroAsset =
		script?.hook.character.source === "asset"
			? manifest.assets.find(
					(a) =>
						script.hook.character.source === "asset" &&
						a.assetId === script.hook.character.assetId,
				)
			: undefined;
	const hookCharacter = !script
		? ""
		: script.hook.character.source === "generated"
			? script.hook.character.description
			: heroAsset
				? `${heroAsset.subject}: ${heroAsset.description.slice(0, 200)}`
				: "the game's hero";
	const built = await getBuiltSlotState(db, campaign.id);
	const spec =
		built?.method === "built" ? (built.built?.inVideo ?? null) : null;
	const rules = await getMarketRules(db, campaign.market_id);
	return {
		game: campaign.game_name,
		theme: manifest.game.theme,
		description: manifest.game.description,
		mechanic: manifest.game.mechanic,
		features: manifest.game.features,
		subjects,
		hook: script
			? {
					concept: script.concept,
					action: script.hook.action,
					character: hookCharacter,
				}
			: null,
		slot: spec
			? {
					kind: "built",
					mode: spec.reels.mode,
					characters: spec.characters.map((c) =>
						c.id.replace(/^.*\//, "").replace(/\.[a-z0-9]+$/i, ""),
					),
					winTitle: spec.win.show ? spec.win.title : null,
				}
			: { kind: "footage", mode: null, characters: [], winTitle: null },
		noMoney:
			hasRule(rules, "no_money_imagery") || hasRule(rules, "no_real_money"),
		acts: acts ? actsBrief(acts) : null,
	};
}

/** What the sound brief reads of a video in acts. */
function actsBrief(acts: ActsScript) {
	return {
		concept: acts.concept,
		look: acts.style,
		shots: acts.acts.map(
			(a, i) => `${i + 1}. ${a.title} (${a.seconds} s): ${a.what}`,
		),
	};
}

function briefMessages(
	context: SoundContext,
	timeline: SoundTimelineInput,
	previous: StoredBrief | null,
	change: { part: "music" | "fx"; note: string } | null,
): ChatMessage[] {
	const fxList = SFX_ROLES.map(
		(r) =>
			`- "${r}" (${SFX[r].seconds} s${SFX[r].loop ? ", seamless loop" : ""}): ${SFX[r].brief}`,
	).join("\n");
	const voices = VOICES.map((v) => `- "${v.id}": ${v.name}, ${v.style}`).join(
		"\n",
	);
	const kind = context.acts
		? "You are the sound designer of short vertical video ads for live casino games. Each ad: a few fast, realistic shots of one round of the game in its studio (a presenter, the wheel or table, the result), cut like a trailer, then a closing shot with the game logo. Effects the ad doesn't use (reels, win counters) still get a prompt in the JSON, but keep those to a few plain words."
		: "You are the sound designer of short vertical video ads for online slot games. Each ad: a hook (a character from the game doing something), the slot spinning to a big win, then a closing shot with the game logo.";
	const system = `${kind} You write the brief that ElevenLabs's music and sound-effect models make the ad's sound from.

The sound must belong to THIS game's world: base the music's genre, instruments and mood on the game's theme (an Egyptian tomb adventure gets adventurous Egyptian orchestral music with ouds and hand drums; a space gem slot gets ambient, cosmic synths; a fishing slot gets a bright, playful country/bluegrass feel). Every effect is themed too, and anything a game element does sounds like what that element really is (a monster truck revs, beeps and its tyres screech; a fish splashes with bubbles; a god's lightning cracks).

Rules:
- Music is instrumental: no vocals, no singing, no lyrics. Never name real songs, artists, bands, composers or franchises (the model refuses them); describe genre, instruments, tempo and mood instead.
- ${context.acts ? 'The music follows the video: it opens with the first shot (section "intro"), builds anticipation through the round ("build"), peaks as the result lands ("win") and resolves confidently under the logo ("outro"). A live studio show: polished, glamorous, energetic, never slot-machine jingles.' : "The music follows the video: an intro under the hook, a build of anticipation while the reels spin, a peak at the big win, a confident resolve under the logo."}
- It's an ad, not a film: the music is fully present from its very first beat, with rhythm and energy from second one. No quiet, sparse or ambient intro, no slow fade-in, no long silence anywhere.
- Effects are sound only: no music in them (except the big win's short fanfare stinger) and no voices. Describe the sound's sources, texture and energy concretely in English, in at most 300 characters each.
- Nothing clean or sterile: every effect is real, physical and a little rough, like a film's foley and a trailer's sound design layered together. Ask for texture (grit, debris, dust, rattles, friction, cracks, crunch), weight (low-end thump, body), room or air, and analogue saturation; name the real materials (carved stone grinding on stone, rusty iron, splintering wood, splashing water). No thin synth beeps.
- Transitions and copy sounds are present but short; the winning combination, the win phrase and the big win are unmistakably exciting.
- ${context.noMoney ? "This market forbids money imagery: the coin shower is gems and sparkles, never coins or cash." : "The coin shower is gold coins."}
- The voice says the win title on screen; pick the voice from the list that fits the game's world, and an ElevenLabs v3 audio tag for its delivery (such as excited, shouting, dramatic, triumphant, laughs), without brackets.

The effects:
${fxList}

The voices:
${voices}

Answer with JSON only:
{"music":{"summary":"one line a designer reads","styles":["3 to 12 short style tags"],"avoid":["styles to avoid"],"sections":{"intro":"…","build":"…","win":"…","outro":"…"}},"fx":{${SFX_ROLES.map((r) => `"${r}":"…"`).join(",")}},"voice":{"voiceId":"…","delivery":"…"}}`;
	const game = [
		`Game: ${context.game}`,
		`Theme: ${context.theme.join(", ")}`,
		`About the game: ${context.description}`,
		`Mechanic: ${context.mechanic}`,
		context.features.length ? `Features: ${context.features.join(", ")}` : "",
		`What is in the game:\n${context.subjects.map((s) => `- ${s}`).join("\n")}`,
		context.hook
			? `The hook: ${context.hook.concept}\nThe hook's character: ${context.hook.character}\nWhat it does: ${context.hook.action}`
			: "",
		...(context.acts
			? [
					`The idea: ${context.acts.concept}`,
					`The look: ${context.acts.look}`,
					`The shots, in order:\n${context.acts.shots.join("\n")}`,
					`Timing: the first shot runs 0–${timeline.cut1.toFixed(1)} s, the round builds until its result${timeline.win !== null ? ` at ${timeline.win.toFixed(1)} s` : ""}, the logo closes from ${timeline.cut2.toFixed(1)} s to ${timeline.total.toFixed(1)} s. The "ambience" is the studio's own room tone and crowd-free buzz; "whoosh" and "impact" land on the cuts; "burst" and "coins" on the result; "logo_in" on the logo.`,
				]
			: [
					context.slot.kind === "built"
						? `The slot in the ad: the game's own reels (${context.slot.mode ?? "spinning"} mode)${context.slot.characters.length ? `, with these elements animating: ${context.slot.characters.join(", ")}` : ""}${context.slot.winTitle ? `; the win screen says "${context.slot.winTitle}"` : ""}.`
						: "The slot in the ad: a recording of the game's reels spinning to a win.",
					`Timing: the hook runs 0–${timeline.cut1.toFixed(1)} s, the slot until ${timeline.cut2.toFixed(1)} s${timeline.win !== null ? ` with the big win at ${timeline.win.toFixed(1)} s` : ""}, the closing shot until ${timeline.total.toFixed(1)} s.`,
				]),
	]
		.filter(Boolean)
		.join("\n\n");
	const messages: ChatMessage[] = [
		{ role: "system", content: system },
		{ role: "user", content: game },
	];
	if (previous && change) {
		messages.push(
			{ role: "assistant", content: JSON.stringify(previous) },
			{
				role: "user",
				content: `Change only the ${change.part === "music" ? "music" : "effects (fx)"}, as the designer asks: "${change.note}". Keep everything else exactly as it is and answer with the whole JSON again.`,
			},
		);
	}
	return messages;
}

async function writeBrief(
	deps: SoundDeps,
	model: string,
	messages: ChatMessage[],
): Promise<SoundBrief> {
	let problem = "";
	for (let attempt = 0; attempt < 2; attempt++) {
		const reply = await chatJson(
			deps.openrouterKey,
			model,
			problem
				? [
						...messages,
						{
							role: "user",
							content: `That JSON didn't fit (${problem}). Answer again with the exact shape.`,
						},
					]
				: messages,
			deps.fetcher,
		);
		let raw: unknown = null;
		try {
			raw = parseJsonReply(reply.text);
		} catch {
			problem = "not valid JSON";
			continue;
		}
		const parsed = soundBrief.safeParse(raw);
		if (parsed.success) return parsed.data;
		problem = parsed.error.issues
			.slice(0, 3)
			.map((i) => `${i.path.join(".")}: ${i.message}`)
			.join("; ");
	}
	throw new UpstreamError(
		"The model didn't write a usable sound brief. Try again.",
	);
}

/**
 * The game's recording the music takes its style from: a soundtrack from
 * its package first, then a gameplay video (with the game's own music and
 * sounds), the smallest that isn't too large to send.
 */
async function referenceFiles(db: D1Database, gameId: string) {
	const { results } = await db
		.prepare(
			`SELECT id, object_key, mime_type, byte_size, original_filename FROM motion_files
			WHERE game_id = ? AND byte_size <= ?
				AND (mime_type LIKE 'audio/%' OR (kind IN ('raw', 'edited') AND mime_type IN ('video/mp4', 'video/quicktime')))
			ORDER BY CASE WHEN mime_type LIKE 'audio/%' THEN 0 WHEN kind = 'raw' THEN 1 ELSE 2 END,
				byte_size
			LIMIT ?`,
		)
		.bind(gameId, MAX_REFERENCE_BYTES, REFERENCE_TRIES)
		.all<{
			id: string;
			object_key: string;
			mime_type: string;
			byte_size: number;
			original_filename: string;
		}>();
	return results;
}
/** Recordings looked at for the reference. */
const REFERENCE_TRIES = 4;

/**
 * Puts the game's recording on fal's CDN for the music to take its style
 * from. It goes up each time music is made (fal's files don't last); a
 * recording refused once (copyright) is remembered with its reason.
 */
async function musicReference(
	db: D1Database,
	bucket: R2Bucket,
	gameId: string,
	settings: SoundSettings,
	deps: ElevenLabsDeps,
): Promise<{
	reference: { audioUrl: string; startMs: number; endMs: number } | null;
	record: SoundSettings["reference"];
}> {
	const known = settings.reference;
	// A recording refused once (copyright) isn't sent again.
	// (A length refusal, or the music plan's line limit wrongly put down to the
	// recording before 2026-10-29, tries again.)
	if (
		known &&
		!known.used &&
		!/duration|200 characters/i.test(known.note ?? "")
	)
		return { reference: null, record: known };
	// The recording that was used before, else the best one.
	const files = await referenceFiles(db, gameId);
	const file =
		files.find((f) => known?.used && f.id === known.motionFileId) ?? files[0];
	if (!file) return { reference: null, record: known };
	const object = await bucket.get(file.object_key);
	if (!object) return { reference: null, record: known };
	let audioUrl: string;
	try {
		audioUrl = await upload(
			deps.key,
			{ body: object.body, size: object.size },
			file.mime_type,
			file.original_filename,
			deps.fetcher,
		);
	} catch (error) {
		// Not sent this time: the music follows the written style.
		if (!(error instanceof UpstreamError)) throw error;
		return { reference: null, record: known };
	}
	return {
		reference: { audioUrl, startMs: 0, endMs: REFERENCE_MS },
		record: { motionFileId: file.id, used: true },
	};
}

/** ElevenLabs's music plan takes lines of at most 200 characters. */
const MUSIC_LINE = 190;

/** Words in lines short enough for the music plan, a long word cut. */
export function musicLines(text: string): string[] {
	const lines: string[] = [];
	let line = "";
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const piece = word.slice(0, MUSIC_LINE);
		if (line && line.length + 1 + piece.length > MUSIC_LINE) {
			lines.push(line);
			line = piece;
		} else line = line ? `${line} ${piece}` : piece;
	}
	if (line) lines.push(line);
	return lines;
}

export function musicChunks(brief: SoundBrief, timeline: SoundTimelineInput) {
	const avoid = [...brief.music.avoid, "vocals", "singing", "lyrics", "speech"];
	const words: Record<string, string> = {
		intro: "Intro",
		build: "Build-up",
		win: "Big win",
		outro: "Outro",
	};
	return musicSections(timeline).map((s, i) => ({
		text: [
			`[${words[s.name]}]`,
			...(i === 0
				? ["{starts at full energy on the first beat, no fade-in}"]
				: []),
			...musicLines(`{instrumental: ${brief.music.sections[s.name]}}`),
		].join("\n"),
		durationMs: Math.round(s.seconds * 1000),
		styles: brief.music.styles,
		avoid,
	}));
}

/** Title case for the voice: "BIG WIN" is said, not spelled. */
const sayable = (title: string) =>
	title
		.toLowerCase()
		.replace(/(^|\s)\S/g, (c) => c.toUpperCase())
		.trim();

/**
 * Makes the campaign's sound, or a part of it again: the brief (rewritten
 * for a part when the person says what to change), then every file at
 * once. Each file is its own row, so one failing never loses the others.
 */
export async function makeSound(
	db: D1Database,
	bucket: R2Bucket,
	input: MakeSoundInput,
	editor: string,
	deps: SoundDeps,
): Promise<Result<SoundView>> {
	if (!deps.falKey) return fail("upstream", notSetUp);
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"The sound brief needs the script model: add the OPENROUTER_API_KEY secret to the Worker.",
		);
	const campaign = await campaignRow(db, input.id);
	if (!campaign) return fail("not_found", "Campaign not found.");
	const rows = await soundRows(db, input.id);
	if (rows.some((r) => r.status === "running"))
		return fail("validation", "The sound is already being made.");
	let settings = parseSoundSettings(campaign.sound_settings);
	const context = await soundContext(db, campaign);
	if (!context)
		return fail(
			"validation",
			"This game's pictures haven't been described by the AI yet. Open the game page to describe them.",
		);
	const winTitle = context.slot.winTitle;
	// A video in acts uses the effects its cut has a place for.
	const effects: readonly SfxRole[] = context.acts ? ACTS_SFX : SFX_ROLES;
	const everything: SoundRole[] = [
		"music",
		...effects,
		...(settings.voice && winTitle ? ["voice" as const] : []),
	];
	const made = current(rows);
	const roles: SoundRole[] =
		input.part === "all"
			? everything
			: input.part === "missing"
				? everything.filter((r) => !matched(made.get(r)))
				: input.part === "music"
					? ["music"]
					: input.part === "fx"
						? [...effects]
						: ["voice"];
	if (roles.length === 0) return ok(await getSoundView(db, input.id, false));
	if (input.part === "voice" && !winTitle)
		return fail(
			"validation",
			"Only a slot with a win title on screen has a voice to say it.",
		);

	// The brief: written once, rewritten for a part when the person asks.
	const note = input.note?.trim() || null;
	// A brief from before an effect was added has no prompt for it.
	const unbriefed = roles.some(
		(r) => r !== "music" && r !== "voice" && !settings.brief?.fx[r],
	);
	const rewrite =
		!settings.brief ||
		unbriefed ||
		(note !== null && (input.part === "music" || input.part === "fx"));
	if (rewrite) {
		const { scriptModel } = await getModels(db);
		try {
			const brief = await writeBrief(
				deps,
				scriptModel,
				briefMessages(
					context,
					input.timeline,
					settings.brief ?? null,
					settings.brief &&
						note &&
						(input.part === "music" || input.part === "fx")
						? { part: input.part, note }
						: null,
				),
			);
			const changing = note && (input.part === "music" || input.part === "fx");
			const old = settings.brief;
			settings = {
				...settings,
				// Filling in missing prompts keeps everything already asked.
				brief:
					old && !changing
						? {
								...brief,
								music: old.music,
								voice: old.voice,
								fx: { ...brief.fx, ...old.fx },
							}
						: brief,
				...(input.part === "music" && note && { musicNote: note }),
				...(input.part === "fx" && note && { fxNote: note }),
			};
		} catch (error) {
			if (error instanceof UpstreamError)
				return fail("upstream", error.message);
			throw error;
		}
	}
	const brief = settings.brief as SoundBrief;
	// The hook's sound runs as long as the hook does.
	const hookSeconds =
		Math.round(Math.min(6, Math.max(1, input.timeline.cut1)) * 10) / 10;
	const now = nowIso();
	const ids = new Map(roles.map((r) => [r, newId()]));
	await db.batch(
		roles.map((role) =>
			db
				.prepare(
					`INSERT INTO campaign_sounds (id, campaign_id, role, status, created_at, created_by, updated_at)
					VALUES (?, ?, ?, 'running', ?, ?, ?)`,
				)
				.bind(ids.get(role), input.id, role, now, editor, now),
		),
	);
	const eleven: ElevenLabsDeps = {
		key: deps.falKey,
		fetcher: deps.fetcher,
		sleep: deps.sleep,
	};

	const make = async (
		role: SoundRole,
	): Promise<{ audio: Audio; seconds: number | null; request: unknown }> => {
		if (role === "music") {
			const { reference, record } = await musicReference(
				db,
				bucket,
				campaign.game_id,
				settings,
				eleven,
			);
			settings = { ...settings, reference: record };
			const chunks = musicChunks(brief, input.timeline);
			const request = { chunks, reference: Boolean(reference) };
			try {
				return {
					audio: await composeMusic(eleven, chunks, reference),
					seconds: input.timeline.total,
					request,
				};
			} catch (error) {
				// A reference the music model won't take: the written style
				// alone. Only blamed on the reference when that then works.
				if (!(reference && error instanceof Refused)) throw error;
				const audio = await composeMusic(eleven, chunks, null);
				settings = {
					...settings,
					reference: {
						motionFileId: record?.motionFileId ?? "",
						used: false,
						note: `The music model didn't accept the game's recording as a reference (${error.message.slice(0, 200)}); the music follows the written style.`,
					},
				};
				return {
					audio,
					seconds: input.timeline.total,
					request: { chunks, reference: false },
				};
			}
		}
		if (role === "voice") {
			const text = `[${brief.voice.delivery}] ${sayable(winTitle ?? "")}!`;
			// fal takes ElevenLabs's premade voices by name.
			const voice =
				VOICES.find((v) => v.id === brief.voice.voiceId)?.name ??
				VOICES[0].name;
			return {
				audio: await speak(eleven, voice, text),
				seconds: null,
				request: { voiceId: brief.voice.voiceId, text },
			};
		}
		const sfx = SFX[role];
		const text = brief.fx[role];
		const seconds = role === "hook_action" ? hookSeconds : sfx.seconds;
		return {
			audio: await soundEffect(eleven, { text, seconds, loop: sfx.loop }),
			seconds,
			request: { text, seconds, loop: Boolean(sfx.loop) },
		};
	};

	const store = async (role: SoundRole) => {
		const id = ids.get(role) as string;
		try {
			const { audio, seconds, request } = await make(role);
			// Every file at its role's loudness, whatever level it came back at.
			const channels =
				role === "voice" ? 1 : channelsOf(audio.bytes.byteLength, seconds);
			const { wav, gainDb, levelDb } = normalizePcm(
				audio.bytes,
				channels,
				TARGET_DB[role] ?? TARGET_DB.effect,
			);
			const key = `campaigns/${input.id}/sound/${id}.wav`;
			await stage(db, key, "campaign sound pending").run();
			try {
				await bucket.put(key, wav, {
					httpMetadata: { contentType: WAV },
				});
			} catch (error) {
				await bestEffortDelete(db, bucket, [key]);
				throw error;
			}
			await db.batch([
				db
					.prepare(
						`UPDATE campaign_sounds SET status = 'done', object_key = ?, mime_type = ?, byte_size = ?,
							seconds = ?, request = ?, updated_at = ? WHERE id = ?`,
					)
					.bind(
						key,
						WAV,
						wav.byteLength,
						seconds,
						JSON.stringify({ ...(request as object), levelDb, gainDb }),
						nowIso(),
						id,
					),
				unstage(db, key),
			]);
		} catch (error) {
			const message =
				error instanceof UpstreamError
					? error.message
					: "Making it failed. Try again.";
			if (!(error instanceof UpstreamError))
				console.error("sound failed", role, error);
			await db
				.prepare(
					"UPDATE campaign_sounds SET status = 'failed', error = ?, updated_at = ? WHERE id = ?",
				)
				.bind(message.slice(0, 500), nowIso(), id)
				.run();
		}
	};
	// The plan allows a few requests at once (5 on ours): the music, the
	// longest, starts first and the rest follow as calls finish.
	await pool(roles, CONCURRENT_CALLS, store);
	if (roles.includes("music"))
		settings = { ...settings, musicSeconds: input.timeline.total };
	await saveSettings(db, input.id, settings);
	return ok(await getSoundView(db, input.id, false));
}

/**
 * Lays the campaign's sound on its finished videos that have none: each is
 * queued as a render of its own (kind "add-sound") from the props it was
 * rendered from, so its picture stays exactly as approved.
 */
export async function addSoundToRenders(
	db: D1Database,
	campaignId: string,
	renderIds: string[],
	editor: string,
	renderer: Renderer | null,
): Promise<Result<{ queued: number }>> {
	if (!renderer)
		return fail(
			"upstream",
			"Rendering isn't set up: deploy the render Worker (render/) and bind it as RENDERER.",
		);
	const { results } = await db
		.prepare(
			`SELECT id, format_id, spec, object_key, byte_size FROM campaign_renders
			WHERE campaign_id = ? AND status = 'done' AND object_key IS NOT NULL
				AND id IN (SELECT value FROM json_each(?))`,
		)
		.bind(campaignId, JSON.stringify(renderIds))
		.all<{
			id: string;
			format_id: string;
			spec: string;
			object_key: string;
			byte_size: number | null;
		}>();
	if (results.length === 0)
		return fail("not_found", "Those videos aren't ready.");
	const files: RenderSpec["files"] = {};
	const ref = (
		row: Pick<FileRow, "object_key" | "mime_type" | "byte_size">,
	) => {
		const name = fileName(row.object_key, row.mime_type);
		files[name] = {
			key: row.object_key,
			mime: row.mime_type,
			bytes: row.byte_size,
		};
		return `file:${name}`;
	};
	const sound = await soundForRender(db, campaignId, ref);
	if (!sound)
		return fail(
			"validation",
			"The campaign has no sound yet, or it is switched off.",
		);
	const soundFiles = { ...files };
	const batchId = newId();
	const now = Date.now();
	const inserts: D1PreparedStatement[] = [];
	for (const [n, row] of results.entries()) {
		const old = JSON.parse(row.spec) as RenderSpec | AddSoundSpec;
		if (old.props.sound) continue;
		const video = fileName(row.object_key, "video/mp4");
		// The hook clip sets where the slot starts: the container measures it.
		const clip = old.props.hook.clip?.url.replace(/^file:/, "");
		const spec: AddSoundSpec = {
			kind: "add-sound",
			formatId: old.formatId,
			props: { ...old.props, sound },
			files: {
				...soundFiles,
				...(clip && old.files[clip] && { [clip]: old.files[clip] }),
				[video]: {
					key: row.object_key,
					mime: "video/mp4",
					bytes: row.byte_size ?? 0,
				},
			},
			trim: [],
			filename: old.filename,
			video,
		};
		const at = new Date(now + n).toISOString();
		inserts.push(
			db
				.prepare(
					`INSERT INTO campaign_renders (id, campaign_id, batch_id, format_id, status, spec,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
				)
				.bind(
					newId(),
					campaignId,
					batchId,
					row.format_id,
					JSON.stringify(spec),
					at,
					at,
					editor,
				),
		);
	}
	if (inserts.length === 0)
		return fail("validation", "Those videos already have sound.");
	await db.batch(inserts);
	try {
		await renderer.start(campaignId);
	} catch (error) {
		await db
			.prepare(
				"UPDATE campaign_renders SET status = 'failed', error = ?, updated_at = ? WHERE batch_id = ? AND status = 'queued'",
			)
			.bind("The render Worker couldn't be reached.", nowIso(), batchId)
			.run();
		console.error("render start failed", error);
		return fail("upstream", "The render Worker couldn't be reached.");
	}
	return ok({ queued: inserts.length });
}
