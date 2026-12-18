import { useEffect, useState } from "react";
import { imageFont, registerImageFont } from "#/render/image-font";
import type { BrandFileView } from "./types";

/** CSS family name for an uploaded font, so previews can use it. */
export const fontFamilyFor = (fileId: string) => `brand-font-${fileId}`;

const FORMATS: Record<string, string> = {
	"font/otf": "opentype",
	"font/ttf": "truetype",
	"font/woff": "woff",
	"font/woff2": "woff2",
};

/** Declares @font-face rules for a brand's uploaded fonts (same-origin URLs only). */
export function BrandFontFaces({ files }: { files: BrandFileView[] }) {
	const css = files
		.filter((f) => f.kind === "font" && f.previewUrl?.startsWith("/media/"))
		.map(
			(f) =>
				`@font-face{font-family:"${fontFamilyFor(f.id)}";src:url("${f.previewUrl}") format("${FORMATS[f.mimeType] ?? "opentype"}");font-display:swap;}`,
		)
		.join("\n");
	// biome-ignore lint/security/noDangerouslySetInnerHtml: generated from server ids and same-origin URLs only.
	return css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null;
}

/**
 * Reads the brand's fonts for image fonts (DN Gold, DN Silver), whose
 * pictures the previews draw themselves; re-renders once one is ready.
 */
export function useImageFonts(files: BrandFileView[]) {
	const [, setReady] = useState(0);
	useEffect(() => {
		let live = true;
		for (const f of files) {
			const url = f.previewUrl;
			if (f.kind !== "font" || !url?.startsWith("/media/") || imageFont(f.id))
				continue;
			fetch(url)
				.then((r) => (r.ok ? r.arrayBuffer() : null))
				.then((b) => (b ? registerImageFont(f.id, new Uint8Array(b)) : false))
				.then((isImage) => {
					if (live && isImage) setReady((n) => n + 1);
				})
				.catch(() => undefined);
		}
		return () => {
			live = false;
		};
	}, [files]);
}
