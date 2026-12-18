import type { VideoModelId } from "#/features/campaigns/ai-models";

/**
 * A hook clip request in the shape each fal.ai image-to-video model takes:
 * the same prompt, opening frame and length, at 1080p without sound (the
 * ads get their own sound), whatever the model calls those settings.
 * Models not in the list get the Seedance shape, as before.
 */
export function hookClipInput(
	model: VideoModelId | string,
	clip: { prompt: string; image: string; seconds: number },
): Record<string, unknown> {
	const { prompt, image, seconds } = clip;
	switch (model) {
		case "fal-ai/veo3.1/image-to-video":
			return {
				prompt,
				image_url: image,
				// Veo makes 4, 6 or 8 seconds.
				duration: seconds <= 4 ? "4s" : seconds <= 6 ? "6s" : "8s",
				resolution: "1080p",
				aspect_ratio: "auto",
				generate_audio: false,
			};
		case "fal-ai/kling-video/v3/pro/image-to-video":
			return {
				prompt,
				start_image_url: image,
				duration: String(seconds),
				generate_audio: false,
			};
		case "blackforestlabs/flux-3-max/image-to-video":
			return {
				prompt,
				image_url: image,
				// Whole seconds, 5 to 20.
				duration: Math.min(20, Math.max(5, Math.round(seconds))),
				// Made at 720p and upscaled by the model itself.
				resolution: "1080p",
				aspect_ratio: "auto",
				generate_audio: false,
				// Our prompts are already directed; don't let it expand them.
				reasoning_level: "low",
			};
		case "minimax/h3-max/image-to-video":
			return {
				prompt,
				image_url: image,
				duration: seconds,
				resolution: "1080P",
				// Our prompts are already timed beat by beat; don't rewrite them.
				prompt_expansion_mode: "disabled",
			};
		default:
			return {
				prompt,
				image_url: image,
				duration: String(seconds),
				resolution: "1080p",
				generate_audio: false,
			};
	}
}
