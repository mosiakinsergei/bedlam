/**
 * The models that paint a Resizer video out to a wider format (owner,
 * 2026-10-28: "research these and keep two options for production, so
 * designers could choose"). Both run by default and the person picks a
 * result per format; cost never decides. Read from their fal.ai pages on
 * 2026-10-28; not yet watched on a real designer video.
 *
 * Dropped: Luma Ray 3.2 Reframe (10 s source limit), Wan 2.1 VACE Long
 * Reframe (720p at most), H3 Max Extend Video (adds time, not width),
 * Scale Video (plain ffmpeg; crops are done in the render).
 *
 * YouTube (owner, 2026-11-10): painting 9:16 out to 16:9 or 21:9 failed on
 * every model (the new two thirds of the frame were weak however the upload
 * was placed). YouTube now has a branded panel down one side, so the video
 * only covers the other side, and every model is asked for 1:1: the upload
 * is over half of the frame. Older 16:9 and 21:9 results still list.
 */

export type VideoFormat = "portrait" | "square" | "youtube";

export interface VideoModel {
	id: string;
	name: string;
	/** What it does well, for the picker. */
	note: string;
	/** Longest source it takes, in seconds. */
	maxSeconds: number;
	/** The shape asked of it per format; the render crops the rest. */
	aspect: Record<VideoFormat, "1:1" | "4:5" | "16:9" | "21:9">;
	/** Its input besides the video, for the video's length in seconds. */
	input: (aspect: string, seconds: number) => Record<string, unknown>;
}

const PROMPT =
	"Continue the scene naturally beyond its edges in exactly the same style, lighting, colours and motion. No new text, letters, logos, numbers, buttons or UI.";

export const VIDEO_MODELS: readonly VideoModel[] = [
	{
		id: "minimax/h3-max/reframe-video",
		name: "MiniMax H3 Max",
		note: "Up to 5 minutes, follows a prompt; 1080p from 768p.",
		maxSeconds: 300,
		// No 4:5: 1:1, cropped at the sides, keeps the whole upload.
		aspect: { portrait: "1:1", square: "1:1", youtube: "1:1" },
		input: (aspect) => ({
			aspect_ratio: aspect,
			resolution: "1080p",
			prompt: PROMPT,
		}),
	},
	{
		id: "fal-ai/ltx-2.3/reframe",
		name: "LTX 2.3",
		note: "Native 1080p and a true 4:5; up to 60 seconds.",
		maxSeconds: 60,
		aspect: { portrait: "4:5", square: "1:1", youtube: "1:1" },
		input: (aspect) => ({ aspect_ratio: aspect, resolution: "1080p" }),
	},
	{
		id: "fal-ai/ltx-2.3-quality/outpaint",
		name: "LTX 2.3 Outpaint",
		note: "Follows a prompt and moves the new sides with the scene; up to 20 seconds.",
		// 481 frames at 24 fps.
		maxSeconds: 20,
		// No 4:5: 1:1, cropped at the sides, keeps the whole upload.
		aspect: { portrait: "1:1", square: "1:1", youtube: "1:1" },
		input: (aspect, seconds) => ({
			prompt: PROMPT,
			aspect_ratio: aspect,
			output_resolution: "1080p",
			num_frames: ltxFrames(seconds),
			frames_per_second: 24,
			num_inference_steps: 30,
			video_quality: "maximum",
			generate_audio: false,
		}),
	},
];

/** LTX lengths are 8n + 1 frames, 9 to 481, at 24 fps. */
export function ltxFrames(seconds: number) {
	const n = Math.ceil((seconds * 24 - 1) / 8);
	return Math.min(481, Math.max(9, 8 * n + 1));
}

export const VIDEO_MODEL_IDS = VIDEO_MODELS.map((m) => m.id);
export const videoModelName = (id: string) =>
	VIDEO_MODELS.find((m) => m.id === id)?.name ?? id;

const ratio = (aspect: string) => {
	const [w, h] = aspect.split(":").map(Number);
	return w && h ? w / h : 1;
};

/**
 * Where the upload sits inside the model's frame, as shares of it: both
 * models fit the source inside the new canvas, centred, and paint the rest.
 * The render draws the original there, over the model's output.
 */
export function sourceRect(
	source: { width: number; height: number },
	aspect: string,
): [number, number, number, number] {
	const out = ratio(aspect);
	const src = source.width / Math.max(1, source.height);
	if (src <= out) {
		const w = src / out;
		return [(1 - w) / 2, 0, w, 1];
	}
	const h = out / src;
	return [0, (1 - h) / 2, 1, h];
}

/** x, y, width, height. */
type Box = [number, number, number, number];

/**
 * Where the upload is on the canvas: the art placed by `tweaks`, and the
 * upload's share of the art (`inArt`; the whole art when it is the upload).
 */
export function sourceOnCanvas(
	art: { width: number; height: number },
	format: { width: number; height: number },
	tweaks: { artX?: number; artY?: number; artScale?: number },
	inArt: Box,
): Box {
	const W = format.width;
	const H = format.height;
	const cover = Math.max(W / art.width, H / art.height);
	const dw = art.width * cover * (tweaks.artScale ?? 1);
	const dh = art.height * cover * (tweaks.artScale ?? 1);
	const at = (canvas: number, size: number, move: number) => {
		const lo = Math.min(0, canvas - size);
		const hi = Math.max(0, canvas - size);
		return Math.min(hi, Math.max(lo, (canvas - size) / 2 + move * (hi - lo)));
	};
	const x = at(W, dw, tweaks.artX ?? 0);
	const y = at(H, dh, tweaks.artY ?? 0);
	return [x + inArt[0] * dw, y + inArt[1] * dh, inArt[2] * dw, inArt[3] * dh];
}

/**
 * The art's place and size (the static ad's tweaks) that put the upload,
 * at `inArt` of the art, as near `target` on the canvas as the art allows:
 * the same height, its centre where the target's is, clamped so a
 * painted-out frame never uncovers an edge it could cover.
 */
export function placeSource(
	art: { width: number; height: number },
	format: { width: number; height: number },
	inArt: Box,
	target: Box,
): { artX: number; artY: number; artScale: number } {
	const W = format.width;
	const H = format.height;
	const cover = Math.max(W / art.width, H / art.height);
	const scale = Math.min(
		2.5,
		Math.max(0.3, target[3] / inArt[3] / (art.height * cover)),
	);
	const dw = art.width * cover * scale;
	const dh = art.height * cover * scale;
	const move = (canvas: number, size: number, edge: number) => {
		const span = Math.abs(canvas - size);
		if (span < 0.5) return 0;
		const m = (edge - (canvas - size) / 2) / span;
		return Math.min(0.5, Math.max(-0.5, m));
	};
	const round = (v: number) => Math.round(v * 1000) / 1000;
	return {
		artScale: round(scale),
		artX: round(
			move(W, dw, target[0] + target[2] / 2 - (inArt[0] + inArt[2] / 2) * dw),
		),
		artY: round(
			move(H, dh, target[1] + target[3] / 2 - (inArt[1] + inArt[3] / 2) * dh),
		),
	};
}

/** The pixel size of the model's 1080p frame for an aspect. */
export function outputSize(aspect: string): [number, number] {
	const r = ratio(aspect);
	return r >= 1 ? [Math.round(1080 * r), 1080] : [1080, Math.round(1080 / r)];
}
