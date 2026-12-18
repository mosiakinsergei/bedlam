import type { GameSlotSetup, SlotMethod } from "#/features/slot-studio/method";
import type { Json, SlotCatalog } from "#/render/built-slot";
import { approvedManifest } from "./campaigns.server";

/**
 * A game's built slot as the editor and the renderer load it: the setup the
 * package import stored (game_slot_setups), with every file the catalog
 * names resolved to an authenticated same-origin URL. The catalog names
 * files by package path (<provider>/<slug>/<path>), so re-imports, which
 * give files new ids, keep working, and art borrowed from a sibling game
 * resolves to that game's file.
 */
export interface GameSlot {
	gameId: string;
	setup: GameSlotSetup & {
		mechanic: string | null;
		closeness: "good" | "ok" | "weak" | null;
	};
	/** Null when the built slot isn't available for the game. */
	built: {
		catalog: SlotCatalog;
		defaultSpec: Json;
		look: Json;
		/** Catalog path → URL. A path missing here isn't in the library. */
		files: Record<string, string>;
		/** `${base}/${sheet}` → URL, for animation atlases. */
		atlases: Record<string, string>;
	} | null;
}

interface SetupRow {
	game_id: string;
	default_method: SlotMethod;
	confidence: GameSlotSetup["confidence"];
	method_reason: string | null;
	built_available: number;
	mechanic_class: string | null;
	closeness: "good" | "ok" | "weak" | null;
	catalog: string | null;
	default_spec: string | null;
	look: string | null;
	/** The game's own UI (0052); absent before that migration. */
	hud?: string | null;
}

/** Every file path a catalog entry names. */
export function catalogPaths(catalog: SlotCatalog): string[] {
	const out = new Set<string>();
	const add = (src: unknown) => {
		if (typeof src === "string" && src) out.add(src);
	};
	for (const group of [
		catalog.symbols,
		catalog.characters,
		catalog.backgrounds,
		catalog.winScreens ?? [],
	])
		for (const e of group) add(e.src);
	for (const e of catalog.effects ?? []) if (typeof e === "object") add(e.src);
	add(catalog.frame?.src);
	add(catalog.frame?.reelsBg);
	add(catalog.logo?.src);
	return [...out];
}

/** "<provider>/<slug>/<package path>" → slug and package path. */
export function splitCatalogPath(src: string) {
	const [, slug, ...rest] = src.split("/");
	return slug && rest.length ? { slug, path: rest.join("/") } : null;
}

/** A stored file the built slot loads. */
export interface SlotFileRow {
	object_key: string;
	mime_type: string;
	byte_size: number;
}
type AssetFile = SlotFileRow & { id: string; revision: number };
type AtlasFile = SlotFileRow & { game_id: string; path: string };

/** Where the browser fetches each file: the authenticated media routes. */
const mediaUrls = {
	asset: (row: AssetFile) =>
		`/media/${row.id}?variant=original&v=${row.revision}`,
	atlas: (row: AtlasFile) =>
		`/media/slot-files/${row.game_id}?path=${encodeURIComponent(row.path)}`,
};

/**
 * The game's built slot. `urls` names where each file is read from: the
 * media routes by default, or a render's input files (copied into the
 * render container by name) when a render spec is built.
 */
export async function getGameSlot(
	db: D1Database,
	gameId: string,
	urls: {
		asset: (row: AssetFile) => string;
		atlas: (row: AtlasFile) => string;
	} = mediaUrls,
): Promise<GameSlot | null> {
	const row = await db
		.prepare("SELECT * FROM game_slot_setups WHERE game_id = ?")
		.bind(gameId)
		.first<SetupRow>();
	if (!row) return null;
	const setup = {
		defaultMethod: row.default_method,
		confidence: row.confidence,
		reason: row.method_reason,
		builtAvailable: row.built_available === 1 && row.catalog !== null,
		mechanic: row.mechanic_class,
		closeness: row.closeness,
	};
	if (!setup.builtAvailable || !row.catalog)
		return { gameId, setup, built: null };

	const catalog = JSON.parse(row.catalog) as SlotCatalog;
	const look = row.look ? JSON.parse(row.look) : null;
	// The engine reads the learned look off the catalog (Slot Lab's server did this).
	if (look?.look) catalog.look = look.look;
	// A spec without its own list of the game's UI takes this one (on by default).
	if (row.hud) catalog.hud = JSON.parse(row.hud);

	const wanted = catalogPaths(catalog)
		.map((src) => ({ src, at: splitCatalogPath(src) }))
		.filter(
			(w): w is { src: string; at: { slug: string; path: string } } =>
				w.at !== null,
		);
	const files: Record<string, string> = {};
	const slugs = [...new Set(wanted.map((w) => w.at.slug))];
	if (wanted.length) {
		const { results } = await db
			.prepare(
				`SELECT a.id, a.revision, a.package_path, a.object_key, a.mime_type, a.byte_size, g.slug FROM assets a JOIN games g ON g.id = a.game_id
				WHERE g.slug IN (${slugs.map(() => "?").join(", ")}) AND a.package_path IS NOT NULL`,
			)
			.bind(...slugs)
			.all<AssetFile & { package_path: string; slug: string }>();
		const byPath = new Map(
			results.map((r) => [`${r.slug}/${r.package_path}`, r]),
		);
		for (const w of wanted) {
			const hit = byPath.get(`${w.at.slug}/${w.at.path}`);
			if (hit) files[w.src] = urls.asset(hit);
		}
	}

	// Every logo of the game, so the builder can pick one (spec.logo.file);
	// the catalog's own logo stays the default.
	const logos = await gameLogos(db, gameId, catalog);
	if (logos.length) {
		catalog.logos = logos.map((l) => l.entry);
		for (const l of logos) files[l.entry.src] = urls.asset(l.row);
	}

	// Atlases: data/anim/<slug>/<sheet> → that game's game_slot_files row.
	const atlases: Record<string, string> = {};
	const animated = catalog.animated ?? [];
	const animSlugs = [
		...new Set(animated.map((a) => a.base.split("/").at(-1) ?? "")),
	].filter(Boolean);
	if (animSlugs.length) {
		const { results } = await db
			.prepare(
				`SELECT f.game_id, f.path, f.object_key, f.mime_type, f.byte_size, g.slug FROM game_slot_files f JOIN games g ON g.id = f.game_id
				WHERE g.slug IN (${animSlugs.map(() => "?").join(", ")})`,
			)
			.bind(...animSlugs)
			.all<AtlasFile & { slug: string }>();
		const have = new Map(results.map((r) => [`${r.slug}/${r.path}`, r]));
		for (const a of animated) {
			const slug = a.base.split("/").at(-1) ?? "";
			for (const sheet of a.sheets) {
				const file = have.get(`${slug}/${sheet}`);
				if (file) atlases[`${a.base}/${sheet}`] = urls.atlas(file);
			}
		}
	}

	return {
		gameId,
		setup,
		built: {
			catalog,
			defaultSpec: row.default_spec ? JSON.parse(row.default_spec) : null,
			look,
			files,
			atlases,
		},
	};
}

/** Logo files the engine can draw. */
const DRAWABLE = ["image/png", "image/webp", "image/jpeg", "image/avif"];

/**
 * The game's logos: those its approved manifest describes as logos and the
 * package's logo/ folder, in display order. `src` is "asset:<id>", resolved
 * through `files` like any catalog path; `isDefault` marks the one the
 * catalog picked at import.
 */
async function gameLogos(db: D1Database, gameId: string, catalog: SlotCatalog) {
	const manifest = await approvedManifest(db, gameId);
	const described = (manifest?.body.assets ?? [])
		.filter((a) => a.role === "logo")
		.map((a) => a.assetId);
	const { results } = await db
		.prepare(
			`SELECT a.id, a.revision, a.package_path, a.display_label, a.width, a.height,
				a.object_key, a.mime_type, a.byte_size, g.slug
			FROM assets a JOIN games g ON g.id = a.game_id
			WHERE a.game_id = ? AND a.download_only = 0
				AND a.mime_type IN (${DRAWABLE.map(() => "?").join(", ")})
				AND (a.id IN (SELECT value FROM json_each(?)) OR a.package_path LIKE 'logo/%')
			ORDER BY a.display_order, a.id`,
		)
		.bind(gameId, ...DRAWABLE, JSON.stringify(described))
		.all<
			AssetFile & {
				package_path: string | null;
				display_label: string;
				width: number | null;
				height: number | null;
				slug: string;
			}
		>();
	const defaultPath = catalog.logo?.src
		? splitCatalogPath(catalog.logo.src)
		: null;
	return results.map((row) => ({
		row,
		entry: {
			id: row.id,
			src: `asset:${row.id}`,
			label: row.display_label,
			width: row.width,
			height: row.height,
			preview: `/media/${row.id}?variant=preview&v=${row.revision}`,
			isDefault:
				defaultPath !== null &&
				row.slug === defaultPath.slug &&
				row.package_path === defaultPath.path,
		},
	}));
}

/** The stored object of one prepared file of a game's built slot. */
export async function getSlotFile(
	db: D1Database,
	gameId: string,
	path: string,
) {
	return db
		.prepare(
			"SELECT object_key, mime_type, byte_size FROM game_slot_files WHERE game_id = ? AND path = ?",
		)
		.bind(gameId, path)
		.first<{ object_key: string; mime_type: string; byte_size: number }>();
}

/**
 * The vision model's description of every file the catalog's games have, by
 * package path, as the scene director reads them:
 * "label (role/tier, subject): description".
 */
export async function slotDescriber(
	db: D1Database,
	catalog: SlotCatalog,
): Promise<(slug: string, packagePath: string) => string | null> {
	const slugs = [
		...new Set(
			[
				catalog.slug,
				...catalogPaths(catalog).map((p) => splitCatalogPath(p)?.slug),
			].filter((s): s is string => Boolean(s)),
		),
	];
	const { results } = await db
		.prepare(
			`SELECT g.slug, a.package_path, a.display_label, d.body FROM assets a
			JOIN games g ON g.id = a.game_id JOIN asset_descriptions d ON d.asset_id = a.id
			WHERE g.slug IN (${slugs.map(() => "?").join(", ")}) AND a.package_path IS NOT NULL`,
		)
		.bind(...slugs)
		.all<{
			slug: string;
			package_path: string;
			display_label: string;
			body: string;
		}>();
	const lines = new Map<string, string>();
	for (const r of results) {
		try {
			const d = JSON.parse(r.body) as {
				role?: string;
				tier?: string;
				subject?: string;
				description?: string;
			};
			const kind = [d.role, d.tier].filter(Boolean).join("/");
			lines.set(
				`${r.slug}/${r.package_path}`,
				`${r.display_label} (${kind}, subject ${d.subject ?? "?"}): ${(d.description ?? "").replace(/\s+/g, " ").slice(0, 260)}`,
			);
		} catch {
			// An unreadable description is left out, as if undescribed.
		}
	}
	return (slug, path) => lines.get(`${slug}/${path}`) ?? null;
}
