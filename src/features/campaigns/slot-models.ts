/**
 * The video models that remake a game's reels from a promotional video.
 * Every model that takes the source video runs on each campaign, one take
 * each, and people pick the best (owner, 2026-10-15: results matter, not
 * cost). Models that take no source video (Veo 3.1) are left out, Kling O3
 * was dropped for garbling the win amount, and Luma (Ray 2, then Ray 3.2)
 * for takes that had nothing to do with the game (owner, 2026-10-15). Picks are
 * recorded so the weaker models can be dropped later.
 *
 * `images`: how many reference images (frame and symbols) it takes; 0 means
 * it only sees the video and the prompt. `minSeconds`: the shortest source
 * it accepts, when longer than the moment's own.
 */
export const SLOT_MODELS = [
	{
		id: "bytedance/seedance-2.5/reference-to-video",
		name: "Seedance 2.5",
		provider: "ByteDance",
		images: 8,
		// It makes 4 to 30 seconds, and editing keeps the source's length.
		minSeconds: 4.2,
	},
	{
		id: "alibaba/wan-3.0-prime/reference-to-video",
		name: "Wan 3.0 Prime",
		provider: "Alibaba",
		images: 8,
	},
	{
		id: "minimax/h3-max/reference-to-video",
		name: "MiniMax H3 Max",
		provider: "MiniMax",
		images: 8,
	},
	{
		id: "google/gemini-omni-flash/v1.1/edit",
		name: "Gemini Omni Flash",
		provider: "Google",
		images: 0,
	},
] as const;

export type SlotModelId = (typeof SLOT_MODELS)[number]["id"];

/**
 * The models that edit a finished take as it is, for small fixes (an amount
 * still in euros, reels that don't spin): a person's edit runs on each, and
 * they pick the best result (owner, 2026-10-15).
 */
export const EDIT_MODELS = [
	"bytedance/seedance-2.5/reference-to-video",
	"google/gemini-omni-flash/v1.1/edit",
] as const satisfies readonly SlotModelId[];
export type EditModelId = (typeof EDIT_MODELS)[number];

/** The game's own flat recording, shown as recorded. */
export const RECORDING = "recording";

/** Models no longer run, still named on the takes they made. */
const RETIRED: Record<string, string> = {
	"fal-ai/kling-video/o3/pro/video-to-video/edit": "Kling O3 Pro edit",
	"fal-ai/kling-video/o3/pro/video-to-video/reference":
		"Kling O3 Pro reference",
	"fal-ai/luma-dream-machine/ray-2/modify": "Luma Ray 2",
	"luma/agent/ray/v3.2/video-to-video": "Luma Ray 3.2",
};

/** "Seedance 2.5", "Flat recording", or the id for a model not listed. */
export function slotModelLabel(id: string) {
	if (id === RECORDING) return "Flat recording";
	return SLOT_MODELS.find((m) => m.id === id)?.name ?? RETIRED[id] ?? id;
}

/** The shortest source fragment a model accepts, in seconds. */
export function minSourceSeconds(id: SlotModelId): number {
	const model = SLOT_MODELS.find((m) => m.id === id);
	return model && "minSeconds" in model ? model.minSeconds : 0;
}

export const isSlotModel = (id: string): id is SlotModelId =>
	SLOT_MODELS.some((m) => m.id === id);
