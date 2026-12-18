import { z } from "zod";
import { idSchema, revisionSchema } from "#/features/admin/schemas";
import { CHANNELS, ZONE_CHANNELS } from "#/features/automation/formats";
import { imageModelId, videoModelId } from "./ai-models";

/** Reuse: the campaign, made again for this brand, market and channel. */
export const reuseInput = z.object({
	id: idSchema,
	brandId: idSchema,
	marketId: idSchema,
	channel: z.enum(CHANNELS),
});

export const campaignInput = z.object({
	gameId: idSchema,
	brandId: idSchema,
	marketId: idSchema,
	/**
	 * OSMM or PSMM; left out to decide later, in the campaign or before files
	 * are made (owner, 2026-10-22). The editors preview OSMM until then.
	 */
	channel: z.enum(CHANNELS).optional(),
	/**
	 * Shown in the win popup without currency, e.g. 1000 for DK. Static
	 * campaigns leave it out and get the market's suggested amount.
	 */
	winAmount: z.coerce
		.number()
		.int("Use a whole number")
		.positive("Use a positive number")
		.max(1_000_000_000)
		.optional(),
	brief: z.string().trim().max(2000).default(""),
	/** What the person set out to make; the campaign opens on that tab. */
	startsWith: z.enum(["static", "video"]).default("video"),
	/** What leads static art. */
	focus: z.enum(["character", "slot"]).optional(),
	/** The character a person picked to lead the ad; the AI chooses without. */
	heroAssetId: idSchema.optional(),
	/** Slot-led static art: the slot image it is built on. */
	slotAssetId: idSchema.optional(),
});
export type CampaignInput = Omit<
	z.infer<typeof campaignInput>,
	"startsWith"
> & { startsWith?: "static" | "video" };

/** The text layout and disclaimer a campaign shows and makes files with. */
export const channelInput = z.object({
	id: idSchema,
	/** PGM only for a campaign that has the YouTube version. */
	channel: z.enum(ZONE_CHANNELS),
});

export const campaignUpdate = z.object({
	id: idSchema,
	revision: revisionSchema,
	winAmount: campaignInput.shape.winAmount,
	brief: z.string().trim().max(2000).optional(),
});

/** OpenRouter ids look like "openai/gpt-5"; fal ids like "fal-ai/x/y". */
const modelId = z
	.string()
	.trim()
	.min(3)
	.max(200)
	.regex(/^[a-z0-9-]+(\/[a-z0-9.:_-]+)+$/i, "Use the provider's model id");

export const modelsInput = z.object({
	revision: revisionSchema,
	scriptModel: modelId,
	imageModel: imageModelId,
	videoModel: videoModelId,
	upscaleModel: z
		.union([modelId, z.literal(""), z.null()])
		.transform((v) => v || null),
	visionModel: modelId,
	slotModel: modelId,
});
export type ModelsInput = z.infer<typeof modelsInput>;

/** A campaign's own models; null goes back to the admin default. */
export const campaignModelsInput = z.object({
	id: idSchema,
	image: imageModelId.nullable(),
	video: videoModelId.nullable(),
});

export interface AutomationModels {
	scriptModel: string;
	imageModel: string;
	videoModel: string;
	upscaleModel: string | null;
	visionModel: string;
	/** Turns a designer's prompt into the built slot's scene spec. */
	slotModel: string;
	revision: number;
}
