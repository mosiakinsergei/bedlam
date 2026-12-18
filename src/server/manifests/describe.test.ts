import { describe, expect, it } from "vitest";
import {
	groupFor,
	normalizeDescription,
	normalizeProfile,
} from "#/features/manifest/describe";
import {
	checkDescription,
	describeImage,
	hasAlphaChannel,
	prepareImage,
	writeProfile,
} from "./describe.server";

function png(colourType: number, chunks: string[] = []) {
	const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	const chunk = (type: string, data: number[]) => [
		0,
		0,
		0,
		data.length,
		...[...type].map((c) => c.charCodeAt(0)),
		...data,
		0,
		0,
		0,
		0,
	];
	bytes.push(
		...chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, colourType, 0, 0, 0]),
	);
	for (const c of chunks) bytes.push(...chunk(c, [0]));
	bytes.push(...chunk("IDAT", [0]));
	return new Uint8Array(bytes);
}

const reply = {
	label: "Horus symbol",
	role: "symbol",
	subject: "Horus Falcon",
	tier: "high",
	pose: null,
	framing: "object",
	alpha: true,
	palette: ["Royal Blue", "gold", "gold", "red", "green"],
	can_do: [" glows when part of a win ", ""],
	must_not: ["recolour"],
	use_in: ["win_module", "hook", "nonsense"],
	value: 5,
	description: "A jewelled Horus falcon.",
	notes: null,
};

function openRouter(answers: unknown[]) {
	const calls: { body: Record<string, unknown> }[] = [];
	const fetcher = (async (_url: string, init: RequestInit) => {
		calls.push({ body: JSON.parse(String(init.body)) });
		const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
		return new Response(
			JSON.stringify({
				model: "google/gemini-3.8-flash",
				choices: [{ message: { content: JSON.stringify(answer) } }],
			}),
			{ headers: { "content-type": "application/json" } },
		);
	}) as typeof fetch;
	return { fetcher, calls };
}

describe("alpha detection", () => {
	it("reads PNG colour types and transparency chunks", () => {
		expect(hasAlphaChannel(png(6), "image/png")).toBe(true);
		expect(hasAlphaChannel(png(2), "image/png")).toBe(false);
		expect(hasAlphaChannel(png(3, ["tRNS"]), "image/png")).toBe(true);
		expect(hasAlphaChannel(new Uint8Array([0xff, 0xd8]), "image/jpeg")).toBe(
			false,
		);
		expect(hasAlphaChannel(new Uint8Array(4), "image/gif")).toBeNull();
	});
});

describe("model replies", () => {
	it("tidies a reply into a valid manifest entry", () => {
		const { label, description } = normalizeDescription(reply);
		expect(label).toBe("Horus symbol");
		expect(description).toEqual({
			role: "symbol",
			subject: "horus-falcon",
			tier: "high",
			framing: "object",
			alpha: true,
			palette: ["royal-blue", "gold", "red", "green"],
			can_do: ["glows when part of a win"],
			must_not: ["recolour"],
			use_in: ["win_module", "hook"],
			description: "A jewelled Horus falcon.",
		});
		expect(groupFor({ role: "multiplier" }, "assets")).toBe("props");
		expect(groupFor(null, "logo")).toBe("logos");
		expect(groupFor(null, "assets")).toBe("other");
	});

	it("forces alpha off for formats without transparency and requires multiplier values", () => {
		const opaque = checkDescription(reply, false);
		expect(opaque.ok && opaque.value.description.alpha).toBe(false);
		const multiplier = checkDescription(
			{ ...reply, role: "multiplier", value: null },
			null,
		);
		expect(multiplier).toMatchObject({ ok: false, message: /multiplier/ });
	});

	it("keeps a valid win style and drops a malformed one", () => {
		const base = {
			description: "A tomb.",
			theme: ["Egypt"],
			mechanic: "5x3",
			features: [],
			max_win_x: null,
		};
		expect(
			normalizeProfile({
				...base,
				win_style: {
					font: "serif",
					gradient: ["#fff6d0", "#9c6a1a"],
					stroke: "#2a1606",
					glow: "#ffb84d99",
				},
			}),
		).toMatchObject({
			theme: ["egypt"],
			win_style: { gradient: ["#FFF6D0", "#9C6A1A"], glow: "#FFB84D99" },
		});
		expect(
			normalizeProfile({ ...base, win_style: { font: "comic", gradient: [] } }),
		).not.toHaveProperty("win_style");
	});
});

describe("describing an image", () => {
	const game = {
		name: "Legacy of Dead",
		provider: "Play'n GO",
		profile: null,
		described: [{ file: "logo.png", role: "logo", subject: "game-logo" }],
	};
	const file = {
		filename: "horus.png",
		width: 512,
		height: 512,
		bytes: png(6),
		mime: "image/png",
	};

	it("sends the game context, the image and a strict schema, and returns the entry", async () => {
		const { fetcher, calls } = openRouter([reply]);
		const result = await describeImage(
			{ openrouterKey: "k", model: "google/gemini-3.8-flash", fetcher },
			game,
			file,
		);
		expect(result).toMatchObject({
			ok: true,
			value: { label: "Horus symbol", model: "google/gemini-3.8-flash" },
		});
		const body = calls[0].body as {
			response_format: { type: string; json_schema: { strict: boolean } };
			messages: { content: unknown }[];
		};
		expect(body.response_format).toMatchObject({
			type: "json_schema",
			json_schema: { strict: true },
		});
		const text = JSON.stringify(body.messages[1].content);
		expect(text).toContain("Legacy of Dead by Play'n GO");
		expect(text).toContain("logo.png: logo, game-logo");
		expect(text).toContain("data:image/png;base64,");
	});

	it("asks once more when the answer doesn't fit, then gives up", async () => {
		const bad = { ...reply, description: "" };
		const retry = openRouter([bad, reply]);
		expect(
			await describeImage(
				{ openrouterKey: "k", model: "m", fetcher: retry.fetcher },
				game,
				file,
			),
		).toMatchObject({ ok: true });
		expect(retry.calls).toHaveLength(2);
		const fails = openRouter([bad]);
		expect(
			await describeImage(
				{ openrouterKey: "k", model: "m", fetcher: fails.fetcher },
				game,
				file,
			),
		).toMatchObject({ ok: false, code: "upstream" });
	});

	it("explains files the model can't read and a missing key", async () => {
		expect(
			await prepareImage(new Uint8Array(10), "image/vnd.adobe.photoshop", null),
		).toBeNull();
		expect(
			await describeImage({ openrouterKey: "k", model: "m" }, game, {
				...file,
				mime: "image/svg+xml",
			}),
		).toMatchObject({ ok: false, code: "validation" });
		expect(
			await describeImage({ openrouterKey: "", model: "m" }, game, file),
		).toMatchObject({
			ok: false,
			code: "upstream",
		});
	});

	it("writes a profile from the library", async () => {
		const { fetcher, calls } = openRouter([
			{
				description: "Egyptian tomb slot.",
				theme: ["egypt", "tomb"],
				mechanic: "5 reels x 3 rows, 10 paylines",
				features: ["Free spins with an expanding symbol"],
				max_win_x: 5000,
				win_style: null,
			},
		]);
		const result = await writeProfile(
			{ openrouterKey: "k", model: "m", fetcher },
			{ name: "Legacy of Dead", provider: "Play'n GO" },
			[
				{
					file: "horus.png",
					role: "symbol",
					subject: "horus",
					description: "Falcon.",
				},
			],
			["data:image/jpeg;base64,AAAA"],
		);
		expect(result).toMatchObject({
			ok: true,
			value: { profile: { theme: ["egypt", "tomb"], max_win_x: 5000 } },
		});
		expect(JSON.stringify(calls[0].body)).toContain(
			"symbol horus (horus.png): Falcon.",
		);
	});
});
