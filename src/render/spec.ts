import type { FormatId, RenderProps } from "./types";

/**
 * What the app queues for one video and the render container consumes. URLs
 * in `props` are `file:<name>` references to `files`; the container copies
 * those objects out of R2, serves them to the renderer and fills in sizes
 * that are 0 (images and the hook clip are measured there).
 */
export interface RenderSpec {
	formatId: FormatId;
	props: RenderProps;
	files: Record<string, RenderFile>;
	/** Images (file names) whose transparent padding the container trims. */
	trim: string[];
	/** Download name for the finished MP4. */
	filename: string;
	/**
	 * Files the browser reads from their own media route in the preview
	 * instead of the render-preview proxy (the built slot's art), by name.
	 */
	browserUrls?: Record<string, string>;
}

/**
 * Sound laid on a video already rendered: the props it was rendered from
 * with the campaign's sound, and `video`, the finished MP4 (a name in
 * `files`). The container renders the sound alone (SlotAdSound) and puts it
 * in a copy of the MP4; the picture is copied as it is.
 */
export interface AddSoundSpec extends Omit<RenderSpec, "browserUrls"> {
	kind: "add-sound";
	video: string;
}

export interface RenderFile {
	/** Object key in the private media bucket. */
	key: string;
	mime: string;
	bytes: number;
}

export const FILE_PREFIX = "file:";

const EXT_BY_MIME: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/svg+xml": "svg",
	"video/mp4": "mp4",
	"video/webm": "webm",
	"audio/mpeg": "mp3",
	"audio/wav": "wav",
	"audio/mp4": "m4a",
	"font/ttf": "ttf",
	"font/otf": "otf",
	"font/woff": "woff",
	"font/woff2": "woff2",
};

/**
 * A file name the container can store and serve with the right type, stable
 * for one object key. The extension follows the stored type.
 */
export function fileName(key: string, mime: string) {
	const ext =
		EXT_BY_MIME[mime] ??
		/\.([a-z0-9]{1,5})$/i.exec(key)?.[1]?.toLowerCase() ??
		"bin";
	let hash = 0;
	for (const c of key) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
	const stem = key
		.replace(/\.[a-z0-9]{1,5}$/i, "")
		.replace(/[^a-z0-9]+/gi, "-");
	return `${stem.slice(-60)}-${(hash >>> 0).toString(36)}.${ext}`;
}
