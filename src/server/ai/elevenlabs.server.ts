/**
 * ElevenLabs through fal.ai for campaign sound (DEVELOPMENT_PLAN.md phase 7):
 * music from a composition plan (optionally in the style of the game's own
 * recording), sound effects and the win title's voice.
 * Each call waits for fal's answer, then fetches the audio from fal's CDN,
 * so nothing is polled. The fal key never leaves the Worker.
 */
import { detailText, isFalUrl } from "./fal.server";
import { UpstreamError } from "./openrouter.server";

const RUN = "https://fal.run";
export const MUSIC_MODEL = "elevenlabs/music/v2.5";
/** The newest effects model first; the older one if it refuses a request. */
export const SFX_MODELS = [
	{ id: "elevenlabs/sound-effects/v3", maxSeconds: 30 },
	{ id: "fal-ai/elevenlabs/sound-effects/v2", maxSeconds: 22 },
] as const;
/** The newest voice model first; the older one if it refuses a request. */
export const VOICE_MODELS = [
	"elevenlabs/tts/eleven-v4",
	"fal-ai/elevenlabs/tts/eleven-v3",
] as const;
/** Largest audio file kept from one call. */
const MAX_AUDIO_BYTES = 40 * 1024 * 1024;

/**
 * Raw PCM: 16-bit little-endian at 44.1 kHz (stereo for music and effects),
 * so its loudness can be measured and matched (../ai/loudness.ts).
 */
export interface Audio {
	bytes: Uint8Array;
	mime: string;
}
const PCM = "pcm_44100";

export interface ElevenLabsDeps {
	/** The fal.ai key. */
	key: string;
	fetcher?: typeof fetch;
	/** Waits between retries; tests pass one that doesn't. */
	sleep?: (ms: number) => Promise<void>;
}

/**
 * Tries a call again when fal is busy: the account's concurrency or rate
 * limit (429), or a server error. Waits longer each time.
 */
const RETRY_WAITS_MS = [2000, 5000, 10000, 20000];

async function send(
	deps: ElevenLabsDeps,
	call: () => Promise<Response>,
): Promise<Response> {
	const sleep =
		deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
	for (let attempt = 0; ; attempt++) {
		const response = await call();
		const busy = response.status === 429 || response.status >= 500;
		if (!busy || attempt >= RETRY_WAITS_MS.length) return response;
		await response.body?.cancel();
		const wait = RETRY_WAITS_MS[attempt];
		await sleep(wait + Math.floor(Math.random() * 500));
	}
}

/** fal's reason for a refusal, short enough to show. */
async function reason(response: Response) {
	const body = (await response.json().catch(() => null)) as {
		detail?: unknown;
	} | null;
	const text =
		typeof body?.detail === "string"
			? body.detail
			: body?.detail
				? detailText(body.detail)
				: "";
	return `ElevenLabs on fal.ai answered ${response.status}${text ? `: ${text.slice(0, 300)}` : "."}`;
}

/** Thrown for a refusal of this request (4xx other than auth and rate limits). */
export class Refused extends UpstreamError {}

async function audioCall(
	deps: ElevenLabsDeps,
	model: string,
	input: Record<string, unknown>,
): Promise<Audio> {
	const fetcher = deps.fetcher ?? fetch;
	const response = await send(deps, () =>
		fetcher(`${RUN}/${model}`, {
			method: "POST",
			headers: {
				authorization: `Key ${deps.key}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ ...input, output_format: PCM }),
		}),
	);
	if (!response.ok) {
		const message = await reason(response);
		const refused =
			response.status >= 400 &&
			response.status < 500 &&
			![401, 403, 429].includes(response.status);
		throw refused ? new Refused(message) : new UpstreamError(message);
	}
	const body = (await response.json().catch(() => null)) as {
		audio?: { url?: unknown };
	} | null;
	const url = body?.audio?.url;
	if (typeof url !== "string" || !isFalUrl(url))
		throw new UpstreamError("ElevenLabs on fal.ai finished without audio.");
	const file = await fetcher(url);
	if (!file.ok)
		throw new UpstreamError(
			`Fetching the audio from fal.ai failed (${file.status}).`,
		);
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (bytes.byteLength === 0 || bytes.byteLength > MAX_AUDIO_BYTES)
		throw new UpstreamError("ElevenLabs returned an empty or oversized file.");
	return { bytes, mime: "audio/pcm" };
}

/** One section of the music: its length and what it should feel like. */
export interface MusicChunk {
	text: string;
	durationMs: number;
	styles: string[];
	avoid: string[];
}

/** The music model's limits on a section. */
const SECTION_MIN_MS = 3000;
const SECTION_MAX_MS = 120_000;

/**
 * Instrumental music in sections of exact lengths. With `reference` (a file
 * on fal's CDN), the first section is conditioned on that recording's
 * style, which carries through the whole piece.
 */
export function composeMusic(
	deps: ElevenLabsDeps,
	chunks: MusicChunk[],
	reference: { audioUrl: string; startMs: number; endMs: number } | null,
) {
	return audioCall(deps, MUSIC_MODEL, {
		composition_plan: {
			chunks: chunks.map((c, i) => ({
				text: c.text,
				duration_ms: Math.min(
					SECTION_MAX_MS,
					Math.max(SECTION_MIN_MS, c.durationMs),
				),
				positive_styles: c.styles.slice(0, 50),
				negative_styles: c.avoid.slice(0, 50),
				context_adherence: "high",
				...(i === 0 &&
					reference && {
						audio_reference: {
							audio_url: reference.audioUrl,
							start_ms: reference.startMs,
							end_ms: reference.endMs,
							strength: "medium",
						},
					}),
			})),
		},
	});
}

/** One sound effect of an exact length; `loop` makes it repeat seamlessly. */
export async function soundEffect(
	deps: ElevenLabsDeps,
	input: { text: string; seconds: number; loop?: boolean },
): Promise<Audio> {
	let last: unknown = null;
	for (const model of SFX_MODELS) {
		try {
			return await audioCall(deps, model.id, {
				text: input.text.slice(0, 450),
				duration_seconds: Math.min(
					model.maxSeconds,
					Math.max(0.5, input.seconds),
				),
				prompt_influence: 0.6,
				loop: Boolean(input.loop),
			});
		} catch (error) {
			last = error;
			if (!(error instanceof Refused)) throw error;
		}
	}
	throw last;
}

/**
 * Speech in one of ElevenLabs's own voices (by name), whose audio tags
 * ("[excited]") set the delivery: v4, else v3 if v4 refuses the request.
 */
export async function speak(
	deps: ElevenLabsDeps,
	voice: string,
	text: string,
): Promise<Audio> {
	let last: unknown = null;
	for (const model of VOICE_MODELS) {
		try {
			return await audioCall(deps, model, { text, voice });
		} catch (error) {
			last = error;
			if (!(error instanceof Refused)) throw error;
		}
	}
	throw last;
}
