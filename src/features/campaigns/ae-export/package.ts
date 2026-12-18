import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { loadRenderFonts } from "#/render/fonts";
import type { FormatId, RenderProps } from "#/render/types";
import type { AeExportInfo } from "#/server/db/campaign-export.server";
import { measureProps } from "../preview-measure";
import { browserMeasure } from "./browser-measure";
import { prepareBuiltLayers } from "./built-layers";
import { type AeFontFile, describeAePackage } from "./describe";
import { fontNames } from "./font-name";
import { buildJsx } from "./jsx";
import {
	extensionOf,
	JSX_NAME,
	nameField,
	packageName,
	README_NAME,
} from "./naming";
import { measureOffers } from "./offer-measure";
import { buildReadme } from "./readme";
import type { AeFile, AePackage, Shade } from "./types";

/**
 * Builds the After Effects package in the browser and saves it as one ZIP.
 *
 * Why here and not in the Worker: the files already stream to the signed-in
 * browser from the same media endpoints the live preview uses (R2 stays
 * private), the text has to be measured with the brand's fonts exactly as
 * the template measures it, and a Worker would have to hold or re-stream
 * gigabytes of footage within its memory and CPU limits. Media is stored
 * in the ZIP as is (no recompression, no transcoding).
 */

/** The browser holds the ZIP in memory (or a disk-backed Blob): stay well under its limits. */
export const MAX_PACKAGE_BYTES = 2 * 1024 ** 3;

export type ExportProgress = (message: string, share: number) => void;

export async function exportAePackage(
	info: AeExportInfo,
	progress: ExportProgress,
	signal?: AbortSignal,
	campaignId?: string,
) {
	progress("Measuring the videos…", 0);
	const specs: Partial<Record<FormatId, RenderProps>> = {};
	for (const s of info.specs)
		specs[s.formatId] = await measureProps(s.props, s.trim);
	const fonts = Object.values(specs)[0]?.brand.fonts ?? [];
	await loadRenderFonts(fonts);
	await document.fonts.ready;

	// Brand fonts: their bytes go in the package; their names set the text layers.
	progress("Reading the brand fonts…", 0.05);
	const fontFiles: Record<string, AeFontFile> = {};
	const used = new Set<string>();
	for (const font of fonts) {
		const response = await fetch(font.url, {
			signal,
			credentials: "same-origin",
		});
		if (!response.ok) continue;
		const bytes = new Uint8Array(await response.arrayBuffer());
		const uploaded =
			info.fonts[font.id]?.filename ??
			`Brand-font.${extensionOf(font.url, "ttf")}`;
		const names = fontNames(bytes);
		let fileName =
			nameField(uploaded.replace(/\.[^.]+$/, "")) +
			`.${extensionOf(uploaded, extensionOf(font.url, "ttf"))}`;
		for (let i = 2; used.has(fileName.toLowerCase()); i++)
			fileName = `${nameField(uploaded.replace(/\.[^.]+$/, ""))}_${i}.${extensionOf(uploaded, "ttf")}`;
		used.add(fileName.toLowerCase());
		fontFiles[font.id] = {
			postscript:
				names?.postscript ?? nameField(uploaded.replace(/\.[^.]+$/, "")),
			label: names ? `${names.family} ${names.style}` : uploaded,
			url: font.url,
			fileName,
			...(!names && {
				note: "Its name couldn't be read from the file; pick it by hand on the text layers.",
			}),
		};
	}

	const name = packageName(info, new Date());
	// WebM footage goes in as its MOV copy once that is made (AE imports no WebM).
	const aeFootage: Record<string, { url: string }> = {};
	for (const [url, copy] of Object.entries(info.aeFootage))
		if (copy.state === "ready") aeFootage[url] = { url: copy.url };
	// The built slot goes in as layers the render container makes now.
	const builtLayers = campaignId
		? await prepareBuiltLayers(
				campaignId,
				info.channel,
				specs,
				(message) => progress(message, 0.08),
				signal,
			)
		: {};
	// The welcome offer's lines where Bedlam sets them, per format.
	const offers = await measureOffers(specs);
	const pkg = describeAePackage({
		name,
		specs,
		references: info.references,
		fonts: fontFiles,
		aeFootage,
		builtLayers,
		offers,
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

/**
 * Packs a described package (its import script, README and files) into one
 * ZIP and hands it to the browser to save as `<pkg.name>.zip`. Files that
 * can't be downloaded are listed in the package and left to placeholders.
 */
export async function savePackage(
	pkg: AePackage,
	readme: string,
	progress: ExportProgress,
	signal?: AbortSignal,
) {
	const { name } = pkg;
	progress("Packing the files…", 0.1);
	const chunks: Uint8Array[] = [];
	let written = 0;
	let failed: Error | null = null;
	const zip = new Zip((error, chunk) => {
		if (error) {
			failed = error;
			return;
		}
		written += chunk.length;
		chunks.push(chunk);
	});
	const text = (path: string, body: string) => {
		const entry = new ZipDeflate(`${name}/${path}`, { level: 6 });
		zip.add(entry);
		entry.push(strToU8(body), true);
	};
	text(JSX_NAME, `﻿${buildJsx(pkg)}`);
	text(README_NAME, readme);

	const skipped: string[] = [];
	for (const [i, file] of pkg.files.entries()) {
		if (signal?.aborted)
			throw new DOMException("Export cancelled", "AbortError");
		progress(`Packing ${file.path}…`, 0.1 + (0.88 * i) / pkg.files.length);
		try {
			await addFile(zip, `${name}/${file.path}`, file, signal, () => {
				if (written > MAX_PACKAGE_BYTES)
					throw new Error(
						"The package would be larger than 2 GB. Pick a shorter gameplay moment or export from a computer with more memory.",
					);
			});
		} catch (error) {
			if ((error as Error).name === "AbortError") throw error;
			if (written > MAX_PACKAGE_BYTES) throw error;
			skipped.push(file.path);
		}
		if (failed) throw failed;
	}
	if (skipped.length)
		text(
			"MISSING FILES.txt",
			`These files couldn't be downloaded from Bedlam and are not in the package; the import script puts magenta placeholders in their place:\r\n${skipped.join("\r\n")}\r\n`,
		);
	zip.end();
	if (failed) throw failed;
	progress("Saving…", 1);
	const blob = new Blob(chunks as BlobPart[], { type: "application/zip" });
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = `${name}.zip`;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
	return { bytes: blob.size, skipped };
}

async function addFile(
	zip: Zip,
	path: string,
	file: AeFile,
	signal: AbortSignal | undefined,
	check: () => void,
) {
	if (file.source.kind === "shade") {
		const png = await renderShade(
			file.source.shade,
			file.width ?? 2,
			file.height ?? 2,
		);
		const entry = new ZipPassThrough(path);
		zip.add(entry);
		entry.push(png, true);
		return;
	}
	if (file.source.kind === "png") {
		const png = await redrawAsPng(
			file.source.url,
			signal,
			file.width,
			file.height,
		);
		const entry = new ZipPassThrough(path);
		zip.add(entry);
		entry.push(png, true);
		return;
	}
	const response = await fetch(file.source.url, {
		signal,
		credentials: "same-origin",
	});
	if (!response.ok || !response.body) throw new Error(`${response.status}`);
	// Media is already compressed: stored as is, streamed chunk by chunk.
	const entry = new ZipPassThrough(path);
	zip.add(entry);
	const reader = response.body.getReader();
	// The entry is always closed, so a failed download leaves a valid ZIP.
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			entry.push(value);
			check();
		}
	} finally {
		entry.push(new Uint8Array(0), true);
	}
}

/**
 * An image After Effects can't import (WebP, AVIF, or one from a media route
 * without an extension, SVG included), as PNG bytes, alpha kept.
 */
async function redrawAsPng(
	url: string,
	signal: AbortSignal | undefined,
	width?: number,
	height?: number,
) {
	const response = await fetch(url, { signal, credentials: "same-origin" });
	if (!response.ok) throw new Error(`${response.status}`);
	const source = await response.blob();
	const canvas = document.createElement("canvas");
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("No canvas");
	try {
		const bitmap = await createImageBitmap(source);
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		ctx.drawImage(bitmap, 0, 0);
		bitmap.close();
	} catch {
		// SVG: createImageBitmap won't decode it, an <img> will.
		const objectUrl = URL.createObjectURL(source);
		try {
			const img = new Image();
			img.src = objectUrl;
			await img.decode();
			canvas.width = Math.round(width || img.naturalWidth || 1024);
			canvas.height = Math.round(height || img.naturalHeight || 1024);
			ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
		} finally {
			URL.revokeObjectURL(objectUrl);
		}
	}
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, "image/png"),
	);
	if (!blob) throw new Error("No PNG");
	return new Uint8Array(await blob.arrayBuffer());
}

/** A CSS gradient drawn on a canvas, as PNG bytes. */
async function renderShade(shade: Shade, width: number, height: number) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("No canvas");
	const k = width / shade.width;
	const g = shade.gradient;
	if (g.kind === "linear") {
		// CSS angles: 180deg runs top to bottom, 90deg left to right.
		const a = (g.angle * Math.PI) / 180;
		const dx = Math.sin(a);
		const dy = -Math.cos(a);
		const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
		const cx = width / 2;
		const cy = height / 2;
		const grad = ctx.createLinearGradient(
			cx - dx * half,
			cy - dy * half,
			cx + dx * half,
			cy + dy * half,
		);
		for (const s of g.stops)
			grad.addColorStop(Math.min(1, Math.max(0, s.at)), s.color);
		ctx.fillStyle = grad;
		ctx.fillRect(0, 0, width, height);
	} else {
		const [rx, ry] = [g.radius[0] * k, g.radius[1] * k];
		ctx.translate(g.centre[0] * k, g.centre[1] * k);
		ctx.scale(1, ry / rx);
		const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
		for (const s of g.stops)
			grad.addColorStop(Math.min(1, Math.max(0, s.at)), s.color);
		ctx.fillStyle = grad;
		ctx.fillRect(
			-width,
			-height * (rx / ry),
			width * 2,
			height * 2 * (rx / ry),
		);
	}
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, "image/png"),
	);
	if (!blob) throw new Error("No PNG");
	return new Uint8Array(await blob.arrayBuffer());
}
