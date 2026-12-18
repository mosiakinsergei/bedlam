import arimo700 from "@fontsource/arimo/files/arimo-latin-700-normal.woff2";
import barlow400 from "@fontsource/barlow/files/barlow-latin-400-normal.woff2";
import barlow700 from "@fontsource/barlow/files/barlow-latin-700-normal.woff2";
import cinzel900 from "@fontsource/cinzel/files/cinzel-latin-900-normal.woff2";
import lilita400 from "@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2";
import { useEffect, useState } from "react";
import { cancelRender, continueRender, delayRender } from "remotion";
import { isVariableFont } from "./font-axes";
import { registerImageFont } from "./image-font";
import type { RenderFont } from "./types";

/**
 * Used for styles without an uploaded font, such as disclaimers. Bundled with
 * the templates so renders never fetch fonts from the network.
 */
export const FALLBACK_FONT = "BedlamFallback";

/**
 * The warning box's face (./warning-box): Arimo Bold, the open face with
 * Helvetica Bold's metrics, since Helvetica itself can't be bundled.
 */
export const WARNING_FONT = "BedlamWarning";

/** Display faces for game-style win amounts (bundled, open licence). */
export const GAME_FONTS = {
	rounded: "BedlamGameRounded",
	serif: "BedlamGameSerif",
} as const;

export const brandFontFamily = (fontFileId: string) =>
	`brand-font-${fontFileId}`;

/**
 * A brand font's face: a variable font with its whole weight range, so each
 * style's weight is its own instance; a static one as it always was. If the
 * file can't be read here, the browser loads it by URL as before.
 */
async function brandFace(f: RenderFont) {
	const family = brandFontFamily(f.id);
	try {
		const response = await fetch(f.url);
		if (!response.ok) throw new Error(String(response.status));
		const bytes = new Uint8Array(await response.arrayBuffer());
		// An image font's pictures, drawn by the templates (image-font.ts).
		registerImageFont(f.id, bytes);
		return new FontFace(
			family,
			bytes,
			isVariableFont(bytes) ? { weight: "1 1000" } : {},
		);
	} catch {
		return new FontFace(family, `url("${f.url}")`);
	}
}

/**
 * Adds the fallback, game and brand faces to the document, so text can be
 * measured the way the template draws it (also used by the After Effects
 * export, outside a render).
 */
export async function loadRenderFonts(fonts: RenderFont[]) {
	const faces = [
		new FontFace(FALLBACK_FONT, `url("${barlow400}")`, { weight: "400" }),
		new FontFace(FALLBACK_FONT, `url("${barlow700}")`, { weight: "700" }),
		new FontFace(WARNING_FONT, `url("${arimo700}")`, { weight: "700" }),
		new FontFace(GAME_FONTS.rounded, `url("${lilita400}")`),
		new FontFace(GAME_FONTS.serif, `url("${cinzel900}")`, { weight: "900" }),
	];
	await Promise.all([
		...faces.map(async (face) => {
			await face.load();
			document.fonts.add(face);
		}),
		...fonts.map(async (f) => {
			const face = await brandFace(f);
			await face.load();
			document.fonts.add(face);
		}),
	]);
}

/**
 * Loads the fallback and the brand's fonts before the first frame renders.
 * Returns whether they are ready: text must not be measured before then,
 * because measureText caches the fallback metrics it would get.
 */
export function useBrandFonts(fonts: RenderFont[]) {
	const [handle] = useState(() => delayRender("Loading fonts"));
	const [ready, setReady] = useState(false);
	useEffect(() => {
		loadRenderFonts(fonts)
			.then(() => {
				setReady(true);
				continueRender(handle);
			})
			.catch((error) => cancelRender(error));
	}, [fonts, handle]);
	return ready;
}
