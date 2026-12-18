import anton from "@fontsource/anton/files/anton-latin-400-normal.woff2";
import antonExt from "@fontsource/anton/files/anton-latin-ext-400-normal.woff2";
import audiowide from "@fontsource/audiowide/files/audiowide-latin-400-normal.woff2";
import audiowideExt from "@fontsource/audiowide/files/audiowide-latin-ext-400-normal.woff2";
import bangers from "@fontsource/bangers/files/bangers-latin-400-normal.woff2";
import bangersExt from "@fontsource/bangers/files/bangers-latin-ext-400-normal.woff2";
import bebasNeue from "@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2";
import bebasNeueExt from "@fontsource/bebas-neue/files/bebas-neue-latin-ext-400-normal.woff2";
import bowlbyOne from "@fontsource/bowlby-one/files/bowlby-one-latin-400-normal.woff2";
import chewy from "@fontsource/chewy/files/chewy-latin-400-normal.woff2";
import cinzel from "@fontsource/cinzel/files/cinzel-latin-900-normal.woff2";
import cinzelExt from "@fontsource/cinzel/files/cinzel-latin-ext-900-normal.woff2";
import cinzelDecorative from "@fontsource/cinzel-decorative/files/cinzel-decorative-latin-900-normal.woff2";
import cinzelDecorativeExt from "@fontsource/cinzel-decorative/files/cinzel-decorative-latin-ext-900-normal.woff2";
import creepster from "@fontsource/creepster/files/creepster-latin-400-normal.woff2";
import lilitaOne from "@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2";
import lilitaOneExt from "@fontsource/lilita-one/files/lilita-one-latin-ext-400-normal.woff2";
import luckiestGuy from "@fontsource/luckiest-guy/files/luckiest-guy-latin-400-normal.woff2";
import luckiestGuyExt from "@fontsource/luckiest-guy/files/luckiest-guy-latin-ext-400-normal.woff2";
import orbitron from "@fontsource/orbitron/files/orbitron-latin-900-normal.woff2";
import russoOne from "@fontsource/russo-one/files/russo-one-latin-400-normal.woff2";
import russoOneExt from "@fontsource/russo-one/files/russo-one-latin-ext-400-normal.woff2";
import rye from "@fontsource/rye/files/rye-latin-400-normal.woff2";
import ryeExt from "@fontsource/rye/files/rye-latin-ext-400-normal.woff2";
import sigmarOne from "@fontsource/sigmar-one/files/sigmar-one-latin-400-normal.woff2";
import sigmarOneExt from "@fontsource/sigmar-one/files/sigmar-one-latin-ext-400-normal.woff2";
import titanOne from "@fontsource/titan-one/files/titan-one-latin-400-normal.woff2";
import titanOneExt from "@fontsource/titan-one/files/titan-one-latin-ext-400-normal.woff2";

/**
 * The display faces the built slot letters its win titles and amounts with
 * (engine/gen.ts FONTS), bundled so the editor and the render container
 * never fetch fonts from the network. Latin and Latin Extended (Romanian,
 * Nordic, Spanish diacritics).
 */
const LATIN =
	"U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const LATIN_EXT =
	"U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";

const FACES: [family: string, url: string, weight: string, range: string][] = [
	["Lilita One", lilitaOne, "400", LATIN],
	["Lilita One", lilitaOneExt, "400", LATIN_EXT],
	["Luckiest Guy", luckiestGuy, "400", LATIN],
	["Luckiest Guy", luckiestGuyExt, "400", LATIN_EXT],
	["Titan One", titanOne, "400", LATIN],
	["Titan One", titanOneExt, "400", LATIN_EXT],
	["Bangers", bangers, "400", LATIN],
	["Bangers", bangersExt, "400", LATIN_EXT],
	["Cinzel Decorative", cinzelDecorative, "900", LATIN],
	["Cinzel Decorative", cinzelDecorativeExt, "900", LATIN_EXT],
	["Cinzel", cinzel, "900", LATIN],
	["Cinzel", cinzelExt, "900", LATIN_EXT],
	["Anton", anton, "400", LATIN],
	["Anton", antonExt, "400", LATIN_EXT],
	["Bebas Neue", bebasNeue, "400", LATIN],
	["Bebas Neue", bebasNeueExt, "400", LATIN_EXT],
	["Bowlby One", bowlbyOne, "400", LATIN],
	["Creepster", creepster, "400", LATIN],
	["Chewy", chewy, "400", LATIN],
	// Futuristic faces (owner, 2026-10-26: Money Train 5's win lettering).
	["Orbitron", orbitron, "900", LATIN],
	["Audiowide", audiowide, "400", LATIN],
	["Audiowide", audiowideExt, "400", LATIN_EXT],
	["Russo One", russoOne, "400", LATIN],
	["Russo One", russoOneExt, "400", LATIN_EXT],
	["Rye", rye, "400", LATIN],
	["Rye", ryeExt, "400", LATIN_EXT],
	["Sigmar One", sigmarOne, "400", LATIN],
	["Sigmar One", sigmarOneExt, "400", LATIN_EXT],
];

let loading: Promise<void> | null = null;

/** Adds every face to the document once; later calls wait for the same load. */
export function loadSlotFonts(): Promise<void> {
	loading ??= Promise.all(
		FACES.map(async ([family, url, weight, unicodeRange]) => {
			const face = new FontFace(family, `url("${url}")`, {
				weight,
				unicodeRange,
			});
			await face.load();
			document.fonts.add(face);
		}),
	).then(() => undefined);
	return loading;
}
