import { describe, expect, it } from "vitest";
import {
	composeMusic,
	MUSIC_MODEL,
	Refused,
	SFX_MODELS,
	soundEffect,
	speak,
	VOICE_MODELS,
} from "./elevenlabs.server";
import { UpstreamError } from "./openrouter.server";

const FILE = "https://v3.fal.media/files/sound.pcm";
const done = () => Response.json({ audio: { url: FILE } });

/** fal.run answering as asked, and fal's CDN serving the audio. */
function fake(
	answer: (url: string, body: Record<string, unknown>) => Response,
	file: () => Response = () => new Response(new Uint8Array([1, 2, 3])),
) {
	const calls: {
		url: string;
		body: Record<string, unknown>;
		auth: string | null;
	}[] = [];
	const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		if (url === FILE) return file();
		const body = JSON.parse(String(init?.body ?? "{}"));
		calls.push({
			url,
			body,
			auth: new Headers(init?.headers).get("authorization"),
		});
		return answer(url, body);
	}) as typeof fetch;
	return { calls, deps: { key: "k", fetcher, sleep: async () => {} } };
}

describe("ElevenLabs on fal", () => {
	it("makes an effect of the asked length with the newest model, as PCM", async () => {
		const { calls, deps } = fake(() => done());
		const made = await soundEffect(deps, {
			text: "swoosh",
			seconds: 0.2,
			loop: true,
		});
		expect(made.bytes).toHaveLength(3);
		expect(calls[0].url).toBe(`https://fal.run/${SFX_MODELS[0].id}`);
		expect(calls[0].auth).toBe("Key k");
		expect(calls[0].body).toMatchObject({
			text: "swoosh",
			duration_seconds: 0.5,
			loop: true,
			output_format: "pcm_44100",
		});
	});

	it("tries the older effects model, within its length, when the newest refuses", async () => {
		const { calls, deps } = fake((url) =>
			url.endsWith(SFX_MODELS[0].id)
				? Response.json({ detail: "unsupported" }, { status: 422 })
				: done(),
		);
		await soundEffect(deps, { text: "reel spin", seconds: 28 });
		expect(calls.map((c) => c.url.replace("https://fal.run/", ""))).toEqual(
			SFX_MODELS.map((m) => m.id),
		);
		expect(calls[0].body.duration_seconds).toBe(28);
		expect(calls[1].body.duration_seconds).toBe(22);
	});

	it("doesn't retry a bad key, and says why", async () => {
		const { calls, deps } = fake(() =>
			Response.json({ detail: "Invalid key" }, { status: 401 }),
		);
		const failed = soundEffect(deps, { text: "x", seconds: 1 });
		await expect(failed).rejects.toThrow(
			"ElevenLabs on fal.ai answered 401: Invalid key",
		);
		await expect(failed).rejects.not.toBeInstanceOf(Refused);
		expect(calls).toHaveLength(1);
	});

	it("retries when fal is busy", async () => {
		let busy = 2;
		const { calls, deps } = fake(() =>
			busy-- > 0 ? new Response(null, { status: 429 }) : done(),
		);
		await speak(deps, "George", "hi");
		expect(calls).toHaveLength(3);
	});

	it("conditions only the first section of the music on the reference", async () => {
		const { calls, deps } = fake(() => done());
		await composeMusic(
			deps,
			[
				{
					text: "[Intro]",
					durationMs: 2500,
					styles: ["epic"],
					avoid: ["vocals"],
				},
				{ text: "[Win]", durationMs: 4000, styles: ["epic"], avoid: [] },
			],
			{
				audioUrl: "https://v3.fal.media/files/ref.mp4",
				startMs: 0,
				endMs: 25000,
			},
		);
		expect(calls[0].url).toBe(`https://fal.run/${MUSIC_MODEL}`);
		expect(calls[0].body.output_format).toBe("pcm_44100");
		const plan = calls[0].body.composition_plan as {
			chunks: Record<string, unknown>[];
		};
		expect(plan.chunks[0]).toMatchObject({
			text: "[Intro]",
			duration_ms: 3000,
			positive_styles: ["epic"],
			negative_styles: ["vocals"],
			audio_reference: {
				audio_url: "https://v3.fal.media/files/ref.mp4",
				start_ms: 0,
				end_ms: 25000,
				strength: "medium",
			},
		});
		expect(plan.chunks[1].audio_reference).toBeUndefined();
	});

	it("speaks with the newest voice model in the named voice, else the older one", async () => {
		const { calls, deps } = fake((url) =>
			url.endsWith(VOICE_MODELS[0])
				? Response.json({ detail: "unsupported" }, { status: 422 })
				: done(),
		);
		await speak(deps, "George", "[excited] Big Win!");
		expect(calls.map((c) => c.url)).toEqual(
			VOICE_MODELS.map((m) => `https://fal.run/${m}`),
		);
		expect(calls[0].body).toEqual({
			text: "[excited] Big Win!",
			voice: "George",
			output_format: "pcm_44100",
		});
	});

	it("only fetches audio from fal's own hosts", async () => {
		const { deps } = fake(() =>
			Response.json({ audio: { url: "https://example.com/a.pcm" } }),
		);
		await expect(speak(deps, "George", "hi")).rejects.toThrow(/without audio/);
	});

	it("rejects an empty file", async () => {
		const { deps } = fake(
			() => done(),
			() => new Response(new Uint8Array(0)),
		);
		await expect(speak(deps, "George", "hi")).rejects.toBeInstanceOf(
			UpstreamError,
		);
	});
});
