import { describe, expect, it } from "vitest";
import { VIDEO_MODELS } from "#/features/campaigns/ai-models";
import { END_USER_ID, withEndUser } from "./fal.server";
import { imageInfo } from "./image-info";
import { imageRequestFields } from "./openrouter.server";
import { hookClipInput } from "./video-input";

describe("image requests", () => {
	it("keeps OpenAI's pixel size and sends even one reference as input_references", () => {
		expect(
			imageRequestFields(
				"openai/gpt-image-2.5-sunburst",
				"1024x1536",
				"data:a",
			),
		).toEqual({
			size: "1024x1536",
			input_references: [{ type: "image_url", image_url: { url: "data:a" } }],
		});
		expect(
			imageRequestFields("openai/gpt-image-2.5-sunburst", "1024x1536", null),
		).toEqual({ size: "1024x1536" });
		expect(
			imageRequestFields("openai/gpt-image-2.5-sunburst", "1536x1024", [
				"data:a",
				"data:b",
			]),
		).toMatchObject({ size: "1536x1024", input_references: [{}, {}] });
	});

	it("sends other models an aspect ratio, a resolution and references", () => {
		expect(
			imageRequestFields(
				"google/gemini-nano-banana-2.1",
				"1024x1536",
				"data:a",
			),
		).toEqual({
			aspect_ratio: "2:3",
			resolution: "2K",
			input_references: [{ type: "image_url", image_url: { url: "data:a" } }],
		});
		expect(
			imageRequestFields("bytedance-seed/seedream-5-0-pro", "1536x1024", null),
		).toEqual({ aspect_ratio: "3:2", resolution: "2K" });
	});
});

describe("hook clip requests", () => {
	const clip = { prompt: "p", image: "data:i", seconds: 5 };

	it("gives every listed model a 1080p clip of the asked length", () => {
		for (const { id } of VIDEO_MODELS) {
			const input = hookClipInput(id, clip);
			expect(input.prompt).toBe("p");
			expect(input.image_url ?? input.start_image_url).toBe("data:i");
			expect(input.generate_audio ?? false).toBe(false);
		}
	});

	it("uses each model's own names and values", () => {
		expect(hookClipInput("fal-ai/veo3.1/image-to-video", clip)).toMatchObject({
			duration: "6s",
			resolution: "1080p",
		});
		expect(
			hookClipInput("fal-ai/kling-video/v3/pro/image-to-video", clip),
		).toMatchObject({ start_image_url: "data:i", duration: "5" });
		expect(hookClipInput("minimax/h3-max/image-to-video", clip)).toMatchObject({
			duration: 5,
			resolution: "1080P",
			prompt_expansion_mode: "disabled",
		});
		expect(
			hookClipInput("bytedance/seedance-2.5/image-to-video", {
				...clip,
				seconds: 6,
			}),
		).toMatchObject({ duration: "6", resolution: "1080p" });
		expect(
			hookClipInput("blackforestlabs/flux-3-max/image-to-video", clip),
		).toMatchObject({
			image_url: "data:i",
			duration: 5,
			resolution: "1080p",
			reasoning_level: "low",
			generate_audio: false,
		});
	});

	it("tells Seedance who the request is for, and no one else", () => {
		// Without it Seedance 2.5 refuses stills with lifelike people
		// (tested on fal, 2026-11-17).
		const input = { prompt: "p" };
		for (const model of [
			"bytedance/seedance-2.5/image-to-video",
			"bytedance/seedance-2.5/reference-to-video",
		])
			expect(withEndUser(model, input)).toEqual({
				prompt: "p",
				end_user_id: END_USER_ID,
			});
		expect(withEndUser("fal-ai/veo3.1/image-to-video", input)).toBe(input);
		expect(
			withEndUser("bytedance/seedance-2.5/image-to-video", {
				end_user_id: "x",
			}),
		).toEqual({ end_user_id: "x" });
		// An opaque id: no address or name of anyone.
		expect(END_USER_ID).not.toMatch(/@/);
	});
});

describe("generated image headers", () => {
	it("reads PNG, JPEG and WebP sizes", () => {
		const png = new Uint8Array(24);
		png.set([0x89, 0x50, 0x4e, 0x47]);
		new DataView(png.buffer).setUint32(16, 1024);
		new DataView(png.buffer).setUint32(20, 1536);
		expect(imageInfo(png)).toEqual({
			mime: "image/png",
			width: 1024,
			height: 1536,
		});

		// SOI, an APP0 segment of 4 bytes, then SOF0 with 1536 high, 1024 wide.
		const jpeg = new Uint8Array([
			0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11,
			0x08, 0x06, 0x00, 0x04, 0x00, 0x03,
		]);
		expect(imageInfo(jpeg)).toEqual({
			mime: "image/jpeg",
			width: 1024,
			height: 1536,
		});

		const webp = new Uint8Array(30);
		webp.set([..."RIFF"].map((c) => c.charCodeAt(0)));
		webp.set(
			[..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
			8,
		);
		// Width and height minus one, 24-bit little-endian.
		webp.set([0xff, 0x03, 0x00, 0xff, 0x05, 0x00], 24);
		expect(imageInfo(webp)).toEqual({
			mime: "image/webp",
			width: 1024,
			height: 1536,
		});

		expect(imageInfo(new Uint8Array([1, 2, 3, 4]))).toBeNull();
	});
});
