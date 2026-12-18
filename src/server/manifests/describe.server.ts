import {
	type AssetDescription,
	assetDescription,
	DESCRIPTION_JSON_SCHEMA,
	describeIssues,
	descriptionProblems,
	type GameProfile,
	gameProfile,
	normalizeDescription,
	normalizeProfile,
	PROFILE_JSON_SCHEMA,
} from "#/features/manifest/describe";
import {
	ASSET_ROLES,
	FRAMINGS,
	POSES,
	USE_IN,
} from "#/features/manifest/schema";
import { fail, ok, type Result } from "#/lib/result";
import {
	type ChatMessage,
	chatJson,
	parseJsonReply,
	UpstreamError,
} from "../ai/openrouter.server";
import { toDataUrl } from "../campaigns/prompt.server";

/**
 * The vision model that looks at a game's images and writes their manifest
 * entries and the game's profile. The game, its profile and what is already
 * described go with every image, so answers fit the rest of the library.
 */

export interface DescribeDeps {
	openrouterKey: string;
	model: string;
	/** The Images binding, for shrinking big originals. Optional in tests. */
	images?: ImagesBinding | null;
	fetcher?: typeof fetch;
}

export interface GameContext {
	name: string;
	provider: string;
	profile: GameProfile | null;
	/** What the library already has, so the model reuses subjects and avoids repeats. */
	described: { file: string; role: string; subject: string }[];
}

/** Longest side sent to the model; enough to read symbols and lettering. */
const MAX_SIDE = 1024;
/** Originals up to this size go as they are when they can't be shrunk. */
const MAX_DIRECT_BYTES = 6 * 1024 * 1024;
const DIRECT_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
/** Transparent pixels are flattened onto this, so the model can see them. */
export const MATTE = "#FF00FF";

/** Whether the file format carries an alpha channel at all; null when unknown. */
export function hasAlphaChannel(
	bytes: Uint8Array,
	mime: string,
): boolean | null {
	if (mime === "image/jpeg") return false;
	if (mime === "image/svg+xml") return true;
	if (mime === "image/png") {
		// IHDR colour type: 4 grey+alpha, 6 RGBA. Palette images may carry tRNS.
		const colourType = bytes[25];
		if (colourType === 4 || colourType === 6) return true;
		for (let i = 8; i + 8 <= bytes.length; ) {
			const length =
				((bytes[i] << 24) |
					(bytes[i + 1] << 16) |
					(bytes[i + 2] << 8) |
					bytes[i + 3]) >>>
				0;
			const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
			if (type === "tRNS") return true;
			if (type === "IDAT" || type === "IEND") return false;
			i += 12 + length;
		}
		return false;
	}
	if (mime === "image/webp") {
		const chunk = String.fromCharCode(...bytes.subarray(12, 16));
		if (chunk === "VP8L") return true;
		if (chunk === "VP8X") return (bytes[20] & 0x10) !== 0;
		return false;
	}
	return null;
}

export interface PreparedImage {
	url: string;
	alphaChannel: boolean | null;
	/** True when transparency shows as the magenta matte. */
	matted: boolean;
}

/**
 * Shrinks the image to a JPEG on a magenta matte through the Images binding,
 * or sends a small original as it is. Null when there is nothing a model can
 * read (an SVG or PSD without a preview image, or a huge original).
 */
export async function prepareImage(
	bytes: Uint8Array,
	mime: string,
	images: ImagesBinding | null | undefined,
): Promise<PreparedImage | null> {
	const alphaChannel = hasAlphaChannel(bytes, mime);
	if (
		mime === "image/svg+xml" ||
		mime === "image/vnd.adobe.photoshop" ||
		mime === "image/tiff"
	)
		return null;
	if (images) {
		try {
			const result = await images
				.input(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream())
				.transform({ width: MAX_SIDE, height: MAX_SIDE, fit: "scale-down" })
				.output({ format: "image/jpeg", quality: 85, background: MATTE });
			const out = new Uint8Array(
				await new Response(result.image()).arrayBuffer(),
			);
			return {
				url: toDataUrl(out, "image/jpeg"),
				alphaChannel,
				matted: alphaChannel !== false,
			};
		} catch {
			// Fall through to the original when it is small enough.
		}
	}
	if (DIRECT_TYPES.has(mime) && bytes.byteLength <= MAX_DIRECT_BYTES)
		return { url: toDataUrl(bytes, mime), alphaChannel, matted: false };
	return null;
}

const list = (values: readonly string[]) => values.join(", ");

const DESCRIBE_SYSTEM = `You catalogue artwork from online slot games for an ad production team. For one image from a game's library you write the manifest entry that tells designers and the ad automation what the image is and how it may be used.

Fields:
- label: a short readable name people see on the card, e.g. "Horus symbol", "Game logo (stacked)", "Temple background".
- role: one of ${list(ASSET_ROLES)}. character = a mascot or hero figure outside the reels; symbol = a reel symbol tile; multiplier = artwork showing a multiplier value; prop = an object or effect outside the reels (coins, chests, gems); logo = the game's own logo or wordmark; background = scenery without UI; frame = the reel frame or grid surround; win_screen = big/mega win banners or counters; panel = UI panels and buttons; key_art = a finished promotional composition.
- subject: the thing shown, as lowercase words joined by dashes, e.g. "horus", "game-logo-stacked", "temple-hall". Reuse a subject already in the library when it is the same thing in another pose or version.
- tier: for symbols only, high, low or special (wild, scatter, bonus); otherwise null.
- pose: ${list(POSES)}, or null when it doesn't apply.
- framing: ${list(FRAMINGS)}, or null.
- alpha: true when the artwork is a cut-out on a transparent background.
- palette: 1 to 4 colour words for the artwork itself, e.g. "gold", "royal-blue", "deep-brown". Never list the matte or background fill.
- can_do: up to 12 short animations or treatments that suit this artwork in an ad, e.g. "glows when part of a win", "slow push-in", "light sweep across the letters".
- must_not: up to 12 short things to avoid, e.g. "recolour", "stretch or skew", "redraw or restyle the artwork", "cover any letters".
- use_in: where it fits in a slot ad, any of ${list(USE_IN)}. hook = the opening seconds; gameplay_overlay = on top of reel footage; win_module = around a win; transition = between scenes; packshot = the closing frame with the logo.
- value: for multiplier artwork, the number shown (e.g. 100 for "x100"); otherwise null.
- description: one or two plain sentences on what is shown, as a designer would describe it to a colleague. Mention text that appears on the artwork.
- notes: anything a designer must know before using it (cropped edges, baked-in background, a frame around a symbol), or null.

Describe only what is visible. Don't invent features, names or numbers.`;

export function describeMessages(
	game: GameContext,
	file: { filename: string; width: number | null; height: number | null },
	image: PreparedImage,
): ChatMessage[] {
	const lines = [
		`Game: ${game.name} by ${game.provider}.`,
		game.profile
			? `Profile: ${game.profile.description} Theme: ${game.profile.theme.join(", ")}.`
			: null,
		game.described.length > 0
			? `Already in the library:\n${game.described
					.slice(0, 80)
					.map((d) => `- ${d.file}: ${d.role}, ${d.subject}`)
					.join("\n")}`
			: "Nothing else from this game is described yet.",
		`This file: ${file.filename}${file.width && file.height ? `, ${file.width}x${file.height}px` : ""}.`,
		image.matted
			? `Transparent areas are shown as solid magenta (${MATTE}). If magenta surrounds the artwork it is a cut-out (alpha true); leave magenta out of the palette.`
			: image.alphaChannel === false
				? "The file has no transparency (alpha false)."
				: null,
	].filter(Boolean);
	return [
		{ role: "system", content: DESCRIBE_SYSTEM },
		{
			role: "user",
			content: [
				{ type: "text", text: lines.join("\n\n") },
				{ type: "image_url", image_url: { url: image.url } },
			],
		},
	];
}

async function ask<T>(
	deps: DescribeDeps,
	messages: ChatMessage[],
	schema: { name: string; schema: object },
	check: (raw: unknown) => Result<T>,
): Promise<Result<T & { model: string }>> {
	let lastError = "";
	for (let attempt = 0; attempt < 2; attempt++) {
		const turn: ChatMessage[] =
			attempt === 0
				? messages
				: [
						...messages,
						{
							role: "user",
							content: `Your last answer didn't fit: ${lastError} Answer again with corrected JSON.`,
						},
					];
		let reply: { text: string; model: string };
		try {
			reply = await chatJson(
				deps.openrouterKey,
				deps.model,
				turn,
				deps.fetcher ?? fetch,
				schema,
			);
		} catch (error) {
			if (error instanceof UpstreamError)
				return fail("upstream", error.message);
			throw error;
		}
		let raw: unknown;
		try {
			raw = parseJsonReply(reply.text);
		} catch {
			lastError = "it wasn't valid JSON.";
			continue;
		}
		const checked = check(raw);
		if (checked.ok)
			return { ...checked, value: { ...checked.value, model: reply.model } };
		lastError = [checked.message, ...(checked.details ?? [])].join(" ");
	}
	return fail(
		"upstream",
		`The model's answer didn't fit the manifest: ${lastError}`,
	);
}

export function checkDescription(
	raw: unknown,
	alphaChannel: boolean | null,
): Result<{ label: string; description: AssetDescription }> {
	const { label, description } = normalizeDescription(raw);
	if (alphaChannel === false && description && typeof description === "object")
		(description as { alpha: boolean }).alpha = false;
	const parsed = assetDescription.safeParse(description);
	if (!parsed.success)
		return fail(
			"validation",
			"Invalid description.",
			describeIssues(parsed.error),
		);
	const problems = descriptionProblems(parsed.data);
	if (problems.length > 0) return fail("validation", problems[0]);
	return ok({ label, description: parsed.data });
}

/** One image's manifest entry, not saved. */
export async function describeImage(
	deps: DescribeDeps,
	game: GameContext,
	file: {
		filename: string;
		width: number | null;
		height: number | null;
		bytes: Uint8Array;
		mime: string;
	},
): Promise<
	Result<{ label: string; description: AssetDescription; model: string }>
> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Descriptions aren't set up: add the OPENROUTER_API_KEY secret to the Worker.",
		);
	const image = await prepareImage(file.bytes, file.mime, deps.images);
	if (!image)
		return fail(
			"validation",
			"The model can't read this file. Add a PNG or JPEG preview image, or describe it by hand.",
		);
	return ask(
		deps,
		describeMessages(game, file, image),
		{ name: "asset_description", schema: DESCRIPTION_JSON_SCHEMA },
		(raw) => checkDescription(raw, image.alphaChannel),
	);
}

const PROFILE_SYSTEM = `You write the profile of an online slot or live casino game for an ad production team. It tells script writers and image models what the game is.

Fields:
- description: two to four plain sentences: the setting, the main characters or symbols, and the look (colours, lighting, art style).
- theme: 1 to 6 single words or dashed words, e.g. "egypt", "tomb", "treasure".
- mechanic: the reel layout and how wins pay, e.g. "5 reels x 3 rows, 10 fixed paylines", "6x5 scatter pays with tumbles". If you can't tell from the images or what you reliably know about this game, say what is visible and keep it short.
- features: up to 12 short lines on bonus features (free spins, multipliers, buy feature), only ones you are confident the game has.
- max_win_x: the game's maximum win as a multiple of the bet if you reliably know it, else null.
- win_style: how the game draws win amounts so an ad counter can match it: font "rounded" for cartoon and candy looks, "serif" for myth and ancient themes, "brand" when neither fits; gradient of 2 to 4 hex colours top to bottom; stroke and glow as hex colours (glow may carry alpha, e.g. #FFB84D99). Null if the images give no hint.

Base it on the images and the descriptions given and on what you reliably know about this game. Don't invent features.`;

/** A game profile from its described assets and a few key images, not saved. */
export async function writeProfile(
	deps: DescribeDeps,
	game: { name: string; provider: string },
	described: {
		file: string;
		role: string;
		subject: string;
		description: string;
	}[],
	keyImages: string[],
	facts: string[] = [],
): Promise<Result<{ profile: GameProfile; model: string }>> {
	if (!deps.openrouterKey)
		return fail(
			"upstream",
			"Profiles aren't set up: add the OPENROUTER_API_KEY secret to the Worker.",
		);
	const text = [
		`Game: ${game.name} by ${game.provider}.`,
		described.length > 0
			? `Its library:\n${described
					.slice(0, 120)
					.map((d) => `- ${d.role} ${d.subject} (${d.file}): ${d.description}`)
					.join("\n")}`
			: "No library images are described yet.",
		...(facts.length > 0
			? [
					`Facts from the game's pack (the provider's documents, checked by people; trust them over memory):\n${facts.join("\n")}`,
				]
			: []),
	].join("\n\n");
	return ask(
		deps,
		[
			{ role: "system", content: PROFILE_SYSTEM },
			{
				role: "user",
				content: [
					{ type: "text", text },
					...keyImages.map((url) => ({
						type: "image_url" as const,
						image_url: { url },
					})),
				],
			},
		],
		{ name: "game_profile", schema: PROFILE_JSON_SCHEMA },
		(raw) => {
			const parsed = gameProfile.safeParse(normalizeProfile(raw));
			return parsed.success
				? ok({ profile: parsed.data })
				: fail("validation", "Invalid profile.", describeIssues(parsed.error));
		},
	);
}
