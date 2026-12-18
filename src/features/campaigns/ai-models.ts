import { z } from "zod";

/**
 * The image and video models a campaign can use: the top model of each
 * leading provider, not the providers' whole catalogues (owner decision,
 * 2026-10-14). Admins pick the defaults; anyone can switch a campaign.
 */
export const IMAGE_MODELS = [
	{
		id: "openai/gpt-image-2.5-sunburst",
		name: "GPT Image 2.5",
		provider: "OpenAI",
	},
	{
		id: "google/gemini-nano-banana-2.1",
		name: "Nano Banana 2.1",
		provider: "Google",
	},
	{
		id: "black-forest-labs/flux-3-image",
		name: "FLUX.3",
		provider: "Black Forest Labs",
	},
	{
		id: "bytedance-seed/seedream-5-0-pro",
		name: "Seedream 5.0 Pro",
		provider: "ByteDance",
	},
] as const;

export const VIDEO_MODELS = [
	{
		id: "bytedance/seedance-2.5/image-to-video",
		name: "Seedance 2.5",
		provider: "ByteDance",
	},
	// Black Forest Labs' fastest video model, post-trained by fal: about
	// real time (owner asked for it, 2026-11-17). fal's id, BFL's name.
	{
		id: "blackforestlabs/flux-3-max/image-to-video",
		name: "FLUX 3 Max",
		provider: "Black Forest Labs",
	},
	{
		id: "fal-ai/kling-video/v3/pro/image-to-video",
		name: "Kling 3.0 Pro",
		provider: "Kling",
	},
	// Not first choices: for a person who wants one for a campaign or a take.
	{ id: "fal-ai/veo3.1/image-to-video", name: "Veo 3.1", provider: "Google" },
	{
		id: "minimax/h3-max/image-to-video",
		name: "MiniMax H3 Max",
		provider: "MiniMax",
	},
] as const;

/**
 * The video models tried on their own, in this order (owner, 2026-11-19):
 * the first choices. The others in the list are for a person who picks one
 * for a campaign or a take.
 */
export const TOP_VIDEO_MODELS: readonly (typeof VIDEO_MODELS)[number]["id"][] =
	[
		"bytedance/seedance-2.5/image-to-video",
		"blackforestlabs/flux-3-max/image-to-video",
		"fal-ai/kling-video/v3/pro/image-to-video",
	];

export type ImageModelId = (typeof IMAGE_MODELS)[number]["id"];
export type VideoModelId = (typeof VIDEO_MODELS)[number]["id"];

const ids = <T extends readonly { id: string }[]>(list: T) =>
	list.map((m) => m.id) as [T[number]["id"], ...T[number]["id"][]];

export const imageModelId = z.enum(ids(IMAGE_MODELS));
export const videoModelId = z.enum(ids(VIDEO_MODELS));

/** "GPT Image 2.5 · OpenAI", or the id itself for a model not listed. */
export function modelLabel(id: string) {
	const model = [...IMAGE_MODELS, ...VIDEO_MODELS].find((m) => m.id === id);
	return model ? `${model.name} · ${model.provider}` : id;
}

/** What a campaign generates with, its own picks (null: the default) and the defaults. */
export interface CampaignModels {
	image: string;
	video: string;
	own: { image: ImageModelId | null; video: VideoModelId | null };
	defaults: { image: string; video: string };
}
