import type { ActsAdProps } from "#/render/acts-timing";
import type { StaticProps } from "#/render/static";
import type { Rect, RenderImage, RenderProps } from "#/render/types";

/**
 * The browser's stand-in for what the render container measures: image
 * sizes, the transparent padding of logos and symbols, and the hook clip's
 * size and length. Results are shared between formats by URL.
 */
const images = new Map<
	string,
	Promise<{ w: number; h: number; trim: Rect | null }>
>();
const videos = new Map<string, Promise<{ w: number; h: number; s: number }>>();

function loadImage(url: string, trim: boolean) {
	const key = `${trim ? "t" : "s"}:${url}`;
	let found = images.get(key);
	if (!found) {
		found = new Promise((resolve, reject) => {
			const img = new Image();
			img.onload = () => {
				const w = img.naturalWidth;
				const h = img.naturalHeight;
				resolve({ w, h, trim: trim ? opaqueBox(img, w, h) : null });
			};
			img.onerror = () => reject(new Error(`Couldn't load ${url}`));
			img.src = url;
		});
		images.set(key, found);
	}
	return found;
}

/** The box around non-transparent pixels, read from a scaled-down copy. */
function opaqueBox(img: HTMLImageElement, w: number, h: number): Rect | null {
	const k = Math.min(1, 400 / Math.max(w, h));
	const cw = Math.max(1, Math.round(w * k));
	const ch = Math.max(1, Math.round(h * k));
	const canvas = document.createElement("canvas");
	canvas.width = cw;
	canvas.height = ch;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return null;
	ctx.drawImage(img, 0, 0, cw, ch);
	const { data } = ctx.getImageData(0, 0, cw, ch);
	let x0 = cw;
	let y0 = ch;
	let x1 = -1;
	let y1 = -1;
	for (let y = 0; y < ch; y++)
		for (let x = 0; x < cw; x++)
			if (data[(y * cw + x) * 4 + 3] > 8) {
				if (x < x0) x0 = x;
				if (x > x1) x1 = x;
				if (y < y0) y0 = y;
				if (y > y1) y1 = y;
			}
	if (x1 < 0) return null;
	const left = Math.floor(x0 / k);
	const top = Math.floor(y0 / k);
	return [
		left,
		top,
		Math.min(w - left, Math.ceil((x1 + 1) / k) - left),
		Math.min(h - top, Math.ceil((y1 + 1) / k) - top),
	];
}

function loadVideo(url: string) {
	let found = videos.get(url);
	if (!found) {
		found = new Promise((resolve, reject) => {
			const video = document.createElement("video");
			video.preload = "metadata";
			video.muted = true;
			video.onloadedmetadata = () =>
				resolve({
					w: video.videoWidth,
					h: video.videoHeight,
					s: video.duration,
				});
			video.onerror = () => reject(new Error(`Couldn't load ${url}`));
			video.src = url;
		});
		videos.set(url, found);
	}
	return found;
}

/** A copy of `props` with every size and trim the template needs filled in. */
export async function measureProps(
	props: RenderProps,
	trim: string[],
): Promise<RenderProps> {
	const out = structuredClone(props);
	const trims = new Set(trim);
	await fillImages(
		[
			out.brand.logo,
			out.game.logo,
			out.game.background,
			out.game.packHero,
			...(out.game.symbols ?? []),
			out.hook.image,
			out.packshot,
			out.disclaimer.badge,
			...(out.disclaimer.badges ?? []),
			out.aiLabel,
		],
		trims,
	);
	const clip = out.hook.clip;
	if (clip && (!clip.seconds || !clip.width)) {
		const m = await loadVideo(clip.url);
		clip.width = m.w;
		clip.height = m.h;
		clip.seconds = m.s;
	}
	return out;
}

/** Fills in each image's size, and its trim when its URL is in `trims`. */
async function fillImages(
	images: (RenderImage | null | undefined)[],
	trims: Set<string>,
) {
	await Promise.all(
		images
			.filter((i): i is RenderImage => Boolean(i))
			.map(async (image) => {
				const wantTrim = trims.has(image.url) && !image.trim;
				if (image.width && image.height && !wantTrim) return;
				const m = await loadImage(image.url, wantTrim);
				if (!image.width || !image.height) {
					image.width = m.w;
					image.height = m.h;
				}
				if (wantTrim && m.trim) image.trim = m.trim;
			}),
	);
}

/** The same for a static ad's props. */
export async function measureStatic(
	props: StaticProps,
	trim: string[],
): Promise<StaticProps> {
	const out = structuredClone(props);
	await fillImages(
		[
			out.brand.logo,
			out.art,
			out.gameLogo,
			out.disclaimer.badge,
			...(out.disclaimer.badges ?? []),
			out.aiLabel,
		],
		new Set(trim),
	);
	return out;
}

/** The same for a video in acts. */
export async function measureActs(
	props: ActsAdProps,
	trim: string[],
): Promise<ActsAdProps> {
	const out = structuredClone(props);
	await fillImages(
		[
			out.brand.logo,
			out.closing.logo,
			out.closing.background,
			out.disclaimer.badge,
			...(out.disclaimer.badges ?? []),
			out.aiLabel,
		],
		new Set(trim),
	);
	return out;
}
