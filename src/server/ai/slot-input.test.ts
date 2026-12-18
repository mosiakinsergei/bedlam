import { describe, expect, it } from "vitest";
import { SLOT_MODELS } from "#/features/campaigns/slot-models";
import { detailText } from "./fal.server";
import {
	editInput,
	editPrompt,
	type SlotBrief,
	slotInput,
	slotPrompt,
	winText,
} from "./slot-input";

const brief = (over: Partial<SlotBrief> = {}): SlotBrief => ({
	game: "Sugar Rush",
	look: "A 7x7 candy grid; winning clusters are outlined in yellow.",
	winWords: ["SENSATIONAL!"],
	winText: "1000 KR",
	noMoney: false,
	hasFrame: true,
	...over,
});
const source = {
	videoUrl: "https://v3.fal.media/files/source.mp4",
	imageUrls: [1, 2, 3, 4, 5].map((i) => `https://v3.fal.media/files/${i}.png`),
	seconds: 3.6,
};

describe("slot prompts follow the market", () => {
	it("Sweden PSMM: every amount reads the campaign's win in kronor", () => {
		const prompt = slotPrompt(brief(), "at", 4);
		expect(prompt).toContain('reading exactly "1000 KR"');
		expect(prompt).not.toContain("no win banners");
	});

	it("Denmark OSMM: the smaller amount", () => {
		expect(
			slotPrompt(
				brief({
					winText: winText(100, { pattern: "{amount}kr", thousands: "." }),
				}),
				"at",
				4,
			),
		).toContain('reading exactly "100 KR"');
	});

	it("Denmark PSMM: no amounts and no SENSATIONAL! banner", () => {
		const prompt = slotPrompt(brief({ winText: null }), "at", 4);
		expect(prompt).toContain("Show no win amounts, numbers or currency");
		expect(prompt).toContain(
			'no win banners or big-win titles (no "SENSATIONAL!")',
		);
		expect(prompt).not.toContain("reading exactly");
	});

	it("no money imagery where the market forbids it", () => {
		expect(slotPrompt(brief({ noMoney: true }), "at", 4)).toContain(
			"No coins, money bags",
		);
	});

	it("names references the way each model reads them", () => {
		const at = slotPrompt(brief(), "at", 4);
		expect(at).toContain("Remake @Video1");
		expect(at).toContain("reel frame from @Image1");
		expect(at).toContain("@Image2 to @Image4");
		const plain = slotPrompt(brief(), "plain", 3);
		expect(plain).toContain("Remake Video 1");
		expect(plain).toContain("Image 2 to Image 3");
		const none = slotPrompt(brief(), "none", 0);
		expect(none).toContain("Remake the video");
		expect(none).not.toContain("Image");
	});

	it("without a frame, the first image is a symbol", () => {
		const prompt = slotPrompt(brief({ hasFrame: false }), "at", 2);
		expect(prompt).not.toContain("reel frame");
		expect(prompt).toContain("@Image1 to @Image2");
	});
});

describe("slot prompts for cutting out and changes", () => {
	it("asks for the slot alone on a plain backdrop", () => {
		expect(slotPrompt(brief(), "at", 4)).toContain(
			"plain, flat, evenly lit neutral grey background",
		);
	});

	it("adds a person's change before the market's win rule", () => {
		const prompt = slotPrompt(
			brief({ request: "Make the win banner smaller." }),
			"plain",
			3,
		);
		const change = prompt.indexOf(
			'as the person asked: "Make the win banner smaller."',
		);
		expect(change).toBeGreaterThan(0);
		expect(prompt.indexOf('reading exactly "1000 KR"')).toBeGreaterThan(change);
	});

	it("asks for reels that really spin, and no euros left on the reels", () => {
		const prompt = slotPrompt(brief(), "at", 4);
		expect(prompt).toContain("The reels really spin");
		expect(prompt).toContain("No small amounts next to the winning symbols");
		expect(prompt).toContain("no €, EUR");
	});

	it("an edit keeps the take and changes only what was asked, within the market's rules", () => {
		const prompt = editPrompt(brief(), "The reels should spin.");
		expect(prompt).toContain("Keep everything else exactly as it is");
		expect(prompt).toContain("Change only this: The reels should spin.");
		expect(prompt).toContain('reading exactly "1000 KR"');
		expect(
			editInput("bytedance/seedance-2.5/reference-to-video", brief(), {
				videoUrl: "https://v3.fal.media/take.mp4",
				request: "x",
			}).input,
		).toMatchObject({
			task: "editing",
			video_urls: ["https://v3.fal.media/take.mp4"],
		});
	});

	it("Kling is no longer a slot model", () => {
		expect(SLOT_MODELS.some((m) => m.id.includes("kling"))).toBe(false);
	});
});

describe("slot requests", () => {
	it("every model gets the source video, no sound, and at most its images", () => {
		for (const model of SLOT_MODELS) {
			const { input } = slotInput(model.id, brief(), source);
			const json = JSON.stringify(input);
			expect(json).toContain(source.videoUrl);
			const images = [
				...((input.image_urls as string[] | undefined) ?? []),
				...((input.reference_image_urls as string[] | undefined) ?? []),
			];
			expect(images.length).toBeLessThanOrEqual(model.images);
			expect(images[0] ?? source.imageUrls[0]).toBe(source.imageUrls[0]);
			for (const key of ["generate_audio", "audio", "keep_audio"])
				if (key in input) expect(input[key]).toBe(false);
		}
	});

	it("uses each model's own parameters", () => {
		const seedance = slotInput(
			"bytedance/seedance-2.5/reference-to-video",
			brief(),
			source,
		).input;
		expect(seedance).toMatchObject({
			task: "editing",
			video_urls: [source.videoUrl],
		});
		const wan = slotInput(
			"alibaba/wan-3.0-prime/reference-to-video",
			brief(),
			source,
		).input;
		expect(wan).toMatchObject({
			duration: 4,
			reference_video_urls: [source.videoUrl],
		});
		const minimax = slotInput(
			"minimax/h3-max/reference-to-video",
			brief(),
			source,
		).input;
		expect(minimax).toMatchObject({
			duration: 3.6,
			prompt_expansion_mode: "disabled",
		});
		const gemini = slotInput(
			"google/gemini-omni-flash/v1.1/edit",
			brief(),
			source,
		).input;
		expect(Object.keys(gemini).sort()).toEqual([
			"prompt",
			"resolution",
			"video_url",
		]);
	});
});

describe("win text", () => {
	it("formats the amount in the market's currency", () => {
		expect(winText(1000, { pattern: "{amount}kr", thousands: "" })).toBe(
			"1000 KR",
		);
		expect(winText(25000, { pattern: "{amount}kr", thousands: "." })).toBe(
			"25.000 KR",
		);
		expect(winText(500, { pattern: "€{amount}", thousands: "," })).toBe(
			"€ 500",
		);
		expect(winText(1100, null)).toBe("1100");
	});
});

describe("fal's error detail", () => {
	it("keeps what fal received, without the prompt or file URLs", () => {
		const text = detailText([
			{
				msg: "Invalid parameters in input.",
				input: {
					prompt: "Remake @Video1…",
					video_urls: ["https://v3.fal.media/a.mp4"],
					image_urls: ["x", "y"],
					duration: "auto",
					task: "editing",
				},
			},
		]);
		expect(text).toContain("Invalid parameters");
		expect(text).toContain('"duration":"auto"');
		expect(text).toContain('"image_urls":"2 files"');
		expect(text).not.toContain("Remake");
		expect(text).not.toContain("v3.fal.media");
	});
});
