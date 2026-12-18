import type { ActsAdProps } from "#/render/acts-timing";
import { loadRenderFonts } from "#/render/fonts";
import type { FormatId } from "#/render/types";
import { browserMeasure } from "./browser-measure";
import type { AeFontFile } from "./describe";
import { describeActsPackage } from "./describe-acts";
import { fontNames } from "./font-name";
import { extensionOf, nameField, packageName } from "./naming";
import { type ExportProgress, savePackage } from "./package";
import { buildReadme } from "./readme";

/**
 * Saves a video in acts as an After Effects package, in the browser: reads
 * the brand fonts' names, measures the acts' videos, describes the comps
 * (describe-acts.ts) and packs them with their files, the import script
 * and a README, as the slot videos' export does.
 */

function videoSize(url: string, signal?: AbortSignal) {
	return new Promise<{ width: number; height: number }>((resolve) => {
		const video = document.createElement("video");
		video.preload = "metadata";
		video.muted = true;
		const done = () =>
			resolve({ width: video.videoWidth, height: video.videoHeight });
		video.onloadedmetadata = done;
		// A video that won't load is placed as the stills are; the README lists it.
		video.onerror = () => resolve({ width: 0, height: 0 });
		signal?.addEventListener("abort", () => resolve({ width: 0, height: 0 }));
		video.src = url;
	});
}

export async function exportActsPackage(
	input: {
		/** Each format's props, measured as the preview has them. */
		specs: { formatId: FormatId; props: ActsAdProps }[];
		names: { brand: string; market: string; game: string; channel: string };
	},
	progress: ExportProgress,
	signal?: AbortSignal,
) {
	progress("Reading the brand fonts…", 0);
	const specs: Partial<Record<FormatId, ActsAdProps>> = {};
	for (const s of input.specs) specs[s.formatId] = s.props;
	const first = input.specs[0]?.props;
	const fonts = first?.brand.fonts ?? [];
	await loadRenderFonts(fonts);
	await document.fonts.ready;
	const fontFiles: Record<string, AeFontFile> = {};
	const used = new Set<string>();
	for (const [i, font] of fonts.entries()) {
		const response = await fetch(font.url, {
			signal,
			credentials: "same-origin",
		});
		if (!response.ok) continue;
		const names = fontNames(new Uint8Array(await response.arrayBuffer()));
		const stem = nameField(
			names ? `${names.family}-${names.style}` : `Brand-font-${i + 1}`,
		);
		let fileName = `${stem}.${extensionOf(font.url, "ttf")}`;
		for (let n = 2; used.has(fileName.toLowerCase()); n++)
			fileName = `${stem}_${n}.${extensionOf(font.url, "ttf")}`;
		used.add(fileName.toLowerCase());
		fontFiles[font.id] = {
			postscript: names?.postscript ?? stem,
			label: names ? `${names.family} ${names.style}` : stem,
			url: font.url,
			fileName,
			...(!names && {
				note: "Its name couldn't be read from the file; pick it by hand on the text layers.",
			}),
		};
	}

	progress("Measuring the acts' videos…", 0.05);
	const videos: Record<string, { width: number; height: number }> = {};
	for (const shot of first?.acts ?? [])
		if (shot.media.kind === "video" && !videos[shot.media.url])
			videos[shot.media.url] = await videoSize(shot.media.url, signal);

	const name = packageName(input.names, new Date());
	const pkg = describeActsPackage({
		name,
		specs,
		videos,
		fonts: fontFiles,
		measure: browserMeasure,
	});
	const { bytes, skipped } = await savePackage(
		pkg,
		buildReadme(pkg),
		progress,
		signal,
	);
	return { name, bytes, skipped, formats: pkg.formats.length };
}
