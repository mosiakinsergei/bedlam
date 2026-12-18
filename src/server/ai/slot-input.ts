import {
	type EditModelId,
	SLOT_MODELS,
	type SlotModelId,
} from "#/features/campaigns/slot-models";

/**
 * Slot production requests: the same brief for every video model, written
 * with each model's way of naming its references (@Video1, "Video 1" or none)
 * and sent in the request shape it takes.
 */

export interface SlotBrief {
	game: string;
	/** The game's own words on how its reels and wins look. */
	look: string;
	/** Win banners the game shows ("SENSATIONAL!"). */
	winWords: string[];
	/** What every win amount reads ("1000 KR"), or null where no win may show. */
	winText: string | null;
	/** The market forbids money imagery. */
	noMoney: boolean;
	/** The first image sent is the game's empty reel frame. */
	hasFrame: boolean;
	/** A person's change to an earlier take, in their words. */
	request?: string | null;
}

type RefStyle = "at" | "plain" | "none";

const STYLE: Record<SlotModelId, RefStyle> = {
	"bytedance/seedance-2.5/reference-to-video": "at",
	"alibaba/wan-3.0-prime/reference-to-video": "plain",
	"minimax/h3-max/reference-to-video": "plain",
	"google/gemini-omni-flash/v1.1/edit": "none",
};

/** How many reference images a model gets: its limit, the frame first. */
export function imagesFor(model: SlotModelId, available: number) {
	const max = SLOT_MODELS.find((m) => m.id === model)?.images ?? 0;
	return Math.min(max, available);
}

export function slotPrompt(
	brief: SlotBrief,
	style: RefStyle,
	images: number,
): string {
	const video =
		style === "at" ? "@Video1" : style === "plain" ? "Video 1" : "the video";
	const image = (i: number) => (style === "at" ? `@Image${i}` : `Image ${i}`);
	const frame = brief.hasFrame && images > 0 && style !== "none";
	const first = frame ? 2 : 1;
	const symbols =
		style === "none" || images < first
			? null
			: images === first
				? image(first)
				: `${image(first)} to ${image(images)}`;
	const lines = [
		`Remake ${video} as a clean shot of the ${brief.game} slot's reels.`,
		frame
			? `The reels sit inside the game's reel frame from ${image(1)}: keep that frame exactly as drawn, with the reels filling its empty window.`
			: null,
		symbols
			? `The symbols on the reels look exactly like ${symbols}: same shapes, colours and style.`
			: null,
		`Keep the grid, the symbols and the timing of ${video}: the same reels landing on the same winning combination.`,
		"The reels really spin: each column blurs as its symbols scroll down fast, then the reels stop one after another from left to right and the grid lands.",
		`Show only the reels${frame ? " and their frame" : ""}: no buttons, balance, bet or win bars, menus, logos, text overlays, disclaimers, decorative borders or objects flying in front of the reels. The camera stays still and straight on: no tilt, rotation or zoom.`,
		// A plain backdrop so the slot can be cut out and set into the ad.
		`Place the ${frame ? "framed reels" : "reels"} alone in the middle of the picture, with a margin on every side, on a plain, flat, evenly lit neutral grey background: no sky, scenery, snow, light rays or other decoration around ${frame ? "the frame" : "them"}.`,
		brief.look.trim() || null,
		brief.request?.trim()
			? `Change from the previous take, as the person asked: "${brief.request.trim()}".`
			: null,
		brief.winText
			? winLine(brief.winText)
			: `Show no win amounts, numbers or currency anywhere, and no win banners or big-win titles${brief.winWords.length ? ` (no ${brief.winWords.map((w) => `"${w}"`).join(" or ")})` : ""}. The win shows only as the winning symbols lighting up.`,
		brief.noMoney
			? "No coins, money bags, banknotes or currency symbols: the game's own sparkles and particles instead."
			: null,
		"No sound, no added text.",
	];
	return lines.filter(Boolean).join(" ");
}

/** The one amount a winning take shows, and nothing else that reads as money. */
function winLine(text: string) {
	return `The only amount on screen is the win banner, reading exactly "${text}" in the game's own lettering. No small amounts next to the winning symbols, no counters, and no €, EUR or any other currency or number anywhere else.`;
}

/**
 * A person's edit of a finished take, as it is: everything stays but what
 * they asked for, and the market's rules still hold.
 */
export function editPrompt(brief: SlotBrief, request: string) {
	return [
		`Edit this video of the ${brief.game} slot.`,
		"Keep everything else exactly as it is: the frame, the symbols, the grid, the motion and its timing, the framing and the plain background.",
		`Change only this: ${request.trim()}`,
		brief.winText
			? winLine(brief.winText)
			: "Show no win amounts, numbers, currency or win banners anywhere.",
		brief.noMoney
			? "No coins, money bags, banknotes or currency symbols."
			: null,
		"No sound, no added text.",
	]
		.filter(Boolean)
		.join(" ");
}

/** An edit request in the shape each edit model takes, on the take's video. */
export function editInput(
	model: EditModelId,
	brief: SlotBrief,
	take: { videoUrl: string; request: string },
): { prompt: string; input: Record<string, unknown> } {
	const prompt = editPrompt(brief, take.request);
	switch (model) {
		case "bytedance/seedance-2.5/reference-to-video":
			return {
				prompt,
				input: {
					prompt,
					task: "editing",
					video_urls: [take.videoUrl],
					resolution: "1080p",
					bitrate_mode: "high",
					generate_audio: false,
				},
			};
		case "google/gemini-omni-flash/v1.1/edit":
			return {
				prompt,
				input: { prompt, video_url: take.videoUrl, resolution: "1080p" },
			};
	}
}

/**
 * One model's request: the trimmed source video, its reference images (the
 * frame first) and the prompt, at the best quality the model offers, without
 * sound. `seconds` is the source fragment's length.
 */
export function slotInput(
	model: SlotModelId,
	brief: SlotBrief,
	source: { videoUrl: string; imageUrls: string[]; seconds: number },
): {
	prompt: string;
	input: Record<string, unknown>;
	/**
	 * Simpler requests to try, in order, when the model refuses this one as
	 * invalid without saying why (Seedance 2.5 on 2026-10-15).
	 */
	fallbacks?: Record<string, unknown>[];
} {
	const style = STYLE[model];
	const count =
		style === "none" ? 0 : imagesFor(model, source.imageUrls.length);
	const images = source.imageUrls.slice(0, count);
	const prompt = slotPrompt(brief, style, count);
	const { videoUrl, seconds } = source;
	const whole = (min: number, max: number) =>
		Math.min(max, Math.max(min, Math.ceil(seconds)));
	switch (model) {
		case "bytedance/seedance-2.5/reference-to-video": {
			const editing = {
				prompt,
				// Editing keeps the source's framing and length.
				task: "editing",
				video_urls: [videoUrl],
				image_urls: images,
				resolution: "1080p",
				bitrate_mode: "high",
				generate_audio: false,
			};
			// Without images the prompt mustn't name any.
			const bare = slotPrompt(brief, "at", 0);
			return {
				prompt,
				input: editing,
				fallbacks: [
					{ ...editing, prompt: bare, image_urls: [] },
					{
						prompt: bare,
						task: "reference",
						video_urls: [videoUrl],
						resolution: "1080p",
						generate_audio: false,
					},
				],
			};
		}
		case "alibaba/wan-3.0-prime/reference-to-video":
			return {
				prompt,
				input: {
					prompt,
					reference_video_urls: [videoUrl],
					reference_image_urls: images,
					duration: whole(2, 15),
					aspect_ratio: "adaptive",
					resolution: "1080p",
					audio: false,
				},
			};
		case "minimax/h3-max/reference-to-video":
			return {
				prompt,
				input: {
					prompt,
					reference_video_urls: [videoUrl],
					reference_image_urls: images,
					duration: Math.min(15, Math.max(2, Math.round(seconds * 10) / 10)),
					aspect_ratio: "adaptive",
					resolution: "1080P",
					prompt_expansion_mode: "disabled",
				},
			};
		case "google/gemini-omni-flash/v1.1/edit":
			return {
				prompt,
				input: { prompt, video_url: videoUrl, resolution: "1080p" },
			};
	}
}

/** "1000 KR" from the market's pattern ("{amount}kr") and separators. */
export function winText(
	amount: number,
	locale: { pattern: string | null; thousands: string } | null,
) {
	const grouped = String(Math.round(amount)).replace(
		/\B(?=(\d{3})+(?!\d))/g,
		locale?.thousands ?? "",
	);
	const pattern = locale?.pattern?.includes("{amount}")
		? locale.pattern
		: "{amount}";
	const [before, after] = pattern
		.split("{amount}")
		.map((s) => s.trim().toUpperCase());
	return [before, grouped, after].filter(Boolean).join(" ");
}
