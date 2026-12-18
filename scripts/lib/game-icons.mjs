// Square game logo/thumbnail renders. Images are fitted inside the square like
// CSS `object-fit: contain`: never cropped, padded with transparency.
import sharp from "sharp";
import { OVERRIDES, slugify } from "./games-csv.mjs";

/**
 * Pixel sizes: `thumb` for the sidebar, library cards and search (shown at
 * 20–56 CSS px, so 128 stays sharp at 2×); `logo` for the game page header.
 */
export const ICON_SIZES = { logo: 384, thumb: 128 };

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/** Renders `input` into a size×size square without cropping. */
export async function renderSquare(input, size, format) {
	const image = sharp(input, { animated: false })
		.rotate() // honour EXIF orientation before fitting
		.resize(size, size, { fit: "contain", background: TRANSPARENT, kernel: "lanczos3" })
		.ensureAlpha();
	if (format === "png") return image.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
	if (format === "webp") return image.webp({ quality: 90, alphaQuality: 100, effort: 6 }).toBuffer();
	throw new Error(`Unsupported format ${format}`);
}

/**
 * Maps verified/manifest.json rows (exact CSV game names) to imported game
 * slugs, applying the same renames as the CSV import.
 */
export function planIcons(manifest, games) {
	const slugs = new Set(games.map((g) => g.slug));
	const items = [];
	const unmatched = [];
	for (const row of manifest) {
		const name = OVERRIDES[row.game]?.name ?? row.game;
		const slug = slugify(name);
		if (!slugs.has(slug)) {
			unmatched.push(row.game);
			continue;
		}
		items.push({ slug, game: name, file: row.file, sha256: row.sha256 });
	}
	return { items, unmatched };
}

const q = (v) => `'${String(v).replaceAll("'", "''")}'`;
const isImportKey = (key) => typeof key === "string" && /^icons\/[^/]+\/import-/.test(key);

/**
 * Decides what to upload and which games to link. Keys are content-addressed
 * (`import-<sha12>-thumb|logo.webp`), so re-runs are no-ops. Thumbnails an
 * admin uploaded in the app are never replaced.
 */
export function planIconImport(items, games) {
	const bySlug = new Map(games.map((g) => [g.slug, g]));
	const plan = { uploads: [], sql: [], linked: [], keptAdmin: [], unchanged: [], missingGames: [] };
	for (const item of items) {
		const game = bySlug.get(item.slug);
		if (!game) {
			plan.missingGames.push(item.slug);
			continue;
		}
		if (game.icon_key && !isImportKey(game.icon_key)) {
			plan.keptAdmin.push(item.slug);
			continue;
		}
		const thumbKey = `icons/${game.id}/import-${item.thumb.sha256.slice(0, 12)}-thumb.webp`;
		const logoKey = `icons/${game.id}/import-${item.logo.sha256.slice(0, 12)}-logo.webp`;
		if (game.icon_key === thumbKey && game.logo_key === logoKey) {
			plan.unchanged.push(item.slug);
			continue;
		}
		plan.uploads.push({ key: thumbKey, file: item.thumb.file }, { key: logoKey, file: item.logo.file });
		const now = new Date().toISOString();
		for (const old of [game.icon_key, game.logo_key]) {
			if (old && old !== thumbKey && old !== logoKey) {
				plan.sql.push(
					`INSERT OR IGNORE INTO storage_orphans (object_key, reason, created_at) VALUES (${q(old)}, 'icon import replaced', ${q(now)})`,
				);
			}
		}
		plan.sql.push(
			`UPDATE games SET icon_key = ${q(thumbKey)}, icon_content_type = 'image/webp', logo_key = ${q(logoKey)}, logo_content_type = 'image/webp' WHERE id = ${q(game.id)} AND (icon_key IS NULL OR icon_key LIKE 'icons/%/import-%')`,
		);
		plan.linked.push(item.slug);
	}
	return plan;
}
