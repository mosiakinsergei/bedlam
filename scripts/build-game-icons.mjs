// Renders square logo and thumbnail versions of the verified game images.
//
//   node scripts/build-game-icons.mjs
//
// Reads games-lists/images/verified/manifest.json and writes, per game slug:
//   games-lists/images/icons/<slug>/thumb.webp  128×128 (sidebar, library cards, search)
//   games-lists/images/icons/<slug>/logo.webp   384×384 (game page header)
// plus games-lists/images/icons/manifest.json. Originals are never modified.
// Images are fitted like CSS object-fit: contain (no cropping, transparent padding).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ICON_SIZES, planIcons, renderSquare } from "./lib/game-icons.mjs";
import { buildImport } from "./lib/games-csv.mjs";

const SOURCE = "games-lists/images/verified";
const OUT = "games-lists/images/icons";
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const manifest = JSON.parse(readFileSync(join(SOURCE, "manifest.json"), "utf8"));
const { games } = buildImport(readFileSync("games-lists/master-games-by-market.csv", "utf8"));
const plan = planIcons(manifest, games);
if (plan.unmatched.length > 0) {
	console.warn(`Skipped ${plan.unmatched.length} image(s) with no matching game: ${plan.unmatched.join(", ")}`);
}

rmSync(OUT, { recursive: true, force: true });
const out = [];
for (const item of plan.items) {
	const source = readFileSync(join(SOURCE, item.file));
	if (sha(source) !== item.sha256) throw new Error(`${item.file}: checksum differs from manifest`);
	const logo = await renderSquare(source, ICON_SIZES.logo, "webp");
	const thumb = await renderSquare(source, ICON_SIZES.thumb, "webp");
	mkdirSync(join(OUT, item.slug), { recursive: true });
	writeFileSync(join(OUT, item.slug, "logo.webp"), logo);
	writeFileSync(join(OUT, item.slug, "thumb.webp"), thumb);
	out.push({
		slug: item.slug,
		game: item.game,
		source: item.file,
		logo: { file: `${item.slug}/logo.webp`, size: ICON_SIZES.logo, bytes: logo.length, sha256: sha(logo) },
		thumb: { file: `${item.slug}/thumb.webp`, size: ICON_SIZES.thumb, bytes: thumb.length, sha256: sha(thumb) },
	});
}
writeFileSync(join(OUT, "manifest.json"), `${JSON.stringify(out, null, 2)}\n`);
const total = out.reduce((n, i) => n + i.logo.bytes + i.thumb.bytes, 0);
console.log(`Rendered ${out.length} logos (${ICON_SIZES.logo}px) and thumbnails (${ICON_SIZES.thumb}px) into ${OUT} · ${(total / 1024 / 1024).toFixed(1)} MB`);
