import type { CampaignInput } from "#/features/campaigns/schemas";
import { fail, ok, type Result } from "#/lib/result";
import { ART_SIZE } from "#/render/static";
import * as fal from "../ai/fal.server";
import { imageInfo } from "../ai/image-info";
import { UpstreamError } from "../ai/openrouter.server";
import { shrinkPng } from "../storage/png";
import {
	type AiDeps,
	createCampaign,
	OWN_ART_MODEL,
	storeJobFile,
} from "./campaigns.server";
import { EXPAND_MODEL, storeImage } from "./static-campaigns.server";

/**
 * A person's own art, uploaded in New campaign (owner, 2026-10-15:
 * designers often have the static art already and only need it animated).
 * It becomes the picked opening still, which the hook clip animates and the
 * closing shots and 1200×628 version are made from, and the picked static
 * art. Only for new campaigns.
 */

/** Opening stills and static art are 2:3, like the AI's (`ART_SIZE`). */
const [CANVAS_W, CANVAS_H] = ART_SIZE.split("x").map(Number) as [
	number,
	number,
];
/** How far from 2:3 art may be and still be used as it is. */
const RATIO_TOLERANCE = 0.02;
/** Image models take references up to about this size. */
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;
/** Longest side kept from a PNG larger than the models take. */
const MAX_SIDE = 2048;

export const OWN_ART_PROMPT = "The designer's own art.";
const EXTEND_PROMPT =
	"Extend the scene naturally above and below, or to the sides, in exactly the same art style, lighting and colours. No text, letters, logos, numbers or UI.";

type Prepared = {
	bytes: Uint8Array;
	mime: "image/png" | "image/jpeg" | "image/webp";
	width: number;
	height: number;
	extended: boolean;
};

/**
 * Checks the upload by its bytes (PNG, JPEG or WebP only) and makes it a 2:3
 * image the models take: as it is when it already is 2:3 (a large PNG
 * shrunk), otherwise extended to 2:3 by Bria Expand, which keeps the art
 * itself untouched and paints the scene out around it.
 */
export async function prepareOwnArt(
	bytes: Uint8Array,
	filename: string,
	deps: AiDeps,
): Promise<Result<Prepared>> {
	if (bytes.byteLength === 0)
		return fail("validation", `${filename} is empty.`);
	const info = imageInfo(bytes);
	if (!info)
		return fail(
			"validation",
			`${filename} isn't a PNG, JPEG or WebP image. Export the art as one of those.`,
		);
	if (!info.width || !info.height)
		return fail("validation", `${filename}: the image size can't be read.`);
	const ratio = info.width / info.height;
	const target = CANVAS_W / CANVAS_H;
	if (Math.abs(ratio - target) / target <= RATIO_TOLERANCE) {
		if (info.mime === "image/png") {
			const smaller = await shrinkPng(bytes, MAX_SIDE);
			if (smaller)
				return ok({
					bytes: smaller.bytes,
					mime: "image/png",
					width: smaller.width,
					height: smaller.height,
					extended: false,
				});
		}
		if (bytes.byteLength > MAX_REFERENCE_BYTES)
			return fail(
				"validation",
				`${filename} is too large for the AI (over 8 MB). Save it smaller, or as a PNG.`,
			);
		return ok({
			bytes,
			mime: info.mime,
			width: info.width,
			height: info.height,
			extended: false,
		});
	}
	if (!deps.falKey)
		return fail(
			"upstream",
			"Extending the art to 2:3 needs the FAL_KEY secret on the Worker. Upload a 2:3 image instead.",
		);
	// Fit the art inside the 2:3 canvas, centred, and paint out the rest.
	const scale = Math.min(CANVAS_W / info.width, CANVAS_H / info.height);
	const size: [number, number] = [
		Math.round(info.width * scale),
		Math.round(info.height * scale),
	];
	try {
		const source = await fal.upload(
			deps.falKey,
			bytes.slice().buffer,
			info.mime,
			`own-art.${info.mime.split("/")[1]}`,
			deps.fetcher,
		);
		const fileUrl = await fal.run(
			deps.falKey,
			EXPAND_MODEL,
			{
				image_url: source,
				canvas_size: [CANVAS_W, CANVAS_H],
				original_image_size: size,
				original_image_location: [
					Math.round((CANVAS_W - size[0]) / 2),
					Math.round((CANVAS_H - size[1]) / 2),
				],
				prompt: EXTEND_PROMPT,
				negative_prompt: "text, letters, logo, watermark, frame, border",
			},
			deps.fetcher,
		);
		const file = await (deps.fetcher ?? fetch)(fileUrl);
		if (!file.ok)
			throw new UpstreamError(
				`Fetching the extended art failed (${file.status}).`,
			);
		const extended = new Uint8Array(await file.arrayBuffer());
		const out = imageInfo(extended);
		if (!out || out.mime === "image/webp")
			throw new UpstreamError("Bria Expand returned an unexpected file.");
		return ok({
			bytes: extended,
			mime: out.mime,
			width: out.width ?? CANVAS_W,
			height: out.height ?? CANVAS_H,
			extended: true,
		});
	} catch (error) {
		if (error instanceof UpstreamError)
			return fail(
				"upstream",
				`Extending the art to 2:3 failed: ${error.message} Try again, or upload a 2:3 image.`,
			);
		throw error;
	}
}

/**
 * Creates the campaign with the person's own art. The art is checked and
 * extended first, so a file that can't be used never leaves a campaign
 * behind; both copies are staged in R2 before their rows are written.
 */
export async function createWithOwnArt(
	db: D1Database,
	bucket: R2Bucket,
	input: CampaignInput,
	art: { filename: string; bytes: Uint8Array },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ id: string }>> {
	const prepared = await prepareOwnArt(art.bytes, art.filename, deps);
	if (!prepared.ok) return prepared;
	const created = await createCampaign(
		db,
		// Own art leads the static ads; what leads AI art doesn't apply.
		{
			...input,
			focus: input.startsWith === "static" ? "character" : input.focus,
			slotAssetId: undefined,
		},
		editor,
	);
	if (!created.ok) return created;
	const { bytes, mime, width, height, extended } = prepared.value;
	const prompt = extended
		? `${OWN_ART_PROMPT} Extended to 2:3 by ${EXPAND_MODEL}: ${EXTEND_PROMPT}`
		: OWN_ART_PROMPT;
	await storeJobFile(db, bucket, created.value.id, editor, {
		kind: "character_image",
		model: OWN_ART_MODEL,
		prompt,
		bytes,
		mime,
		select: true,
	});
	await storeImage(db, bucket, created.value.id, editor, {
		shape: "tall",
		source: "concept",
		model: OWN_ART_MODEL,
		prompt,
		bytes,
		mime,
		width,
		height,
		select: true,
	});
	return created;
}
