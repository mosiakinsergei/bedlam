// Game asset packages (tmp/game-assets/<provider>/<slug>/, see its README):
// what one package becomes in Bedlam. Scanning reads the local files; the
// plan is pure (prod state in, rows/objects/SQL out) so tests can check it
// against a real schema. Used by scripts/import-game-package.mjs.
import { createHash, randomUUID } from "node:crypto";
import { closeSync, createReadStream, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import sharp from "sharp";
import { inspectUpload } from "../../src/features/assets/files.ts";
import {
	classifyPackagePath,
	isPreviewableImage,
	packageExtension,
	packageMime,
} from "../../src/features/assets/package-files.ts";
import { cleanProviderName, mergeProfileFacts, parseGameTxt } from "../../src/features/manifest/game-facts.ts";
import { manifestAsset, manifestBody } from "../../src/features/manifest/schema.ts";
import { inspectMotion } from "../../src/features/motion/files.ts";
import { aeCopyKey, mayHaveAeCopy } from "../../src/render/ae-copy.ts";
import { ICON_SIZES, renderSquare } from "./game-icons.mjs";

/** `wrangler r2 object put` uploads one request of at most ~315 MB. */
export const MAX_PUT_BYTES = 300 * 1024 * 1024;

const assetDescription = manifestAsset.omit({ assetId: true, file: true });
const gameProfile = manifestBody.shape.game.omit({ slug: true });

/** Types the sniffer knows; anything else is stored by its extension. */
const SNIFFED_IMAGES = new Set([
	"image/png",
	"image/jpeg",
	"image/gif",
	"image/webp",
	"image/avif",
	"image/svg+xml",
	"image/vnd.adobe.photoshop",
	"image/tiff",
]);

// ---------------------------------------------------------------------------
// Reading a package

export { parseGameTxt };

/** The provider's raw pack: never uploaded, so never walked either. */
const PACK = "media-pack-from-provider";

function walk(root, dir = root, out = []) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const abs = join(dir, entry.name);
		if (entry.isDirectory() && dir === root && entry.name === PACK) continue;
		if (entry.isDirectory()) walk(root, abs, out);
		else if (entry.isFile()) out.push({ abs, path: abs.slice(root.length + 1).split(/[\\/]/).join("/"), bytes: statSync(abs).size });
	}
	return out;
}

function head(abs, length) {
	const fd = openSync(abs, "r");
	try {
		const buf = Buffer.alloc(length);
		const read = readSync(fd, buf, 0, length, 0);
		return new Uint8Array(buf.buffer, buf.byteOffset, read);
	} finally {
		closeSync(fd);
	}
}

export function sha256File(abs) {
	return new Promise((resolve, reject) => {
		const hash = createHash("sha256");
		createReadStream(abs)
			.on("data", (chunk) => hash.update(chunk))
			.on("error", reject)
			.on("end", () => resolve(hash.digest("hex")));
	});
}

/** True for a folder that holds a package (or is one). */
export const isPackageDir = (dir) => existsSync(join(dir, "game.txt"));

/**
 * True for a curated package: one sorted from its provider pack, with
 * intake notes. A market-list game's folder that only has the game.txt
 * template (and maybe the raw pack) isn't one yet.
 */
export const isCurated = (dir) => existsSync(join(dir, "intake.json"));

/** Package folders under `path`: itself, or every <provider>/<slug> below it. */
export function findPackages(path) {
	if (isPackageDir(path)) return [path];
	const found = [];
	for (const entry of readdirSync(path, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
		found.push(...findPackages(join(path, entry.name)));
	}
	return found.sort();
}

/**
 * Lists a package and inspects each file it would upload: the type from its
 * bytes (images and video), image dimensions, and the icons rendered from
 * logo/icon.png and logo/logo.png.
 */
export async function scanPackage(dir) {
	const facts = existsSync(join(dir, "game.txt")) ? parseGameTxt(readFileSync(join(dir, "game.txt"), "utf8")) : {};
	const intake = existsSync(join(dir, "intake.json")) ? JSON.parse(readFileSync(join(dir, "intake.json"), "utf8")) : null;
	const files = [];
	for (const f of walk(dir).sort((a, b) => a.path.localeCompare(b.path))) {
		const use = classifyPackagePath(f.path);
		const file = { ...f, use, mime: null, extension: packageExtension(f.path) || "bin", inline: false, width: null, height: null, problem: null };
		if (use.use === "asset") {
			file.mime = packageMime(f.path);
			if (SNIFFED_IMAGES.has(file.mime)) {
				const inspection = inspectUpload(head(f.abs, 64 * 1024), f.path);
				if (!inspection.ok) file.problem = `contents don't match .${file.extension}`;
				else {
					file.mime = inspection.mime;
					file.extension = inspection.extension;
					file.inline = inspection.previewable;
				}
			}
			if (!file.problem && isPreviewableImage(file.mime)) {
				try {
					const meta = await sharp(f.abs, { animated: false, limitInputPixels: false }).metadata();
					file.width = meta.width ?? null;
					file.height = meta.pageHeight ?? meta.height ?? null;
				} catch {
					file.problem = "image can't be read";
				}
			}
		} else if (use.use === "motion") {
			const inspection = inspectMotion(head(f.abs, 64), file.extension);
			if (!inspection.ok) file.problem = inspection.message;
			else {
				file.mime = inspection.mime;
				file.inline = inspection.playable;
			}
		}
		files.push(file);
	}
	const icons = {};
	for (const [kind, source] of [
		["thumb", "logo/icon.png"],
		["logo", "logo/logo.png"],
	]) {
		const abs = join(dir, source);
		if (!existsSync(abs)) continue;
		try {
			const bytes = await renderSquare(abs, ICON_SIZES[kind], "webp");
			icons[kind] = { source, bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
		} catch {
			// Reported by the plan as a missing icon.
		}
	}
	return {
		dir,
		slug: basename(dir),
		providerDir: basename(dirname(dir)),
		facts,
		intake,
		hasPack: existsSync(join(dir, PACK)),
		files,
		icons,
	};
}

/**
 * Where a package image came from when it isn't the provider's art, by
 * package path: `generated` stand-ins and `extracted` cut-outs from
 * intake.json, and every still under gameplay/reference/.
 */
export function packageOrigins(scan) {
	const origins = new Map();
	for (const g of scan.intake?.generated ?? []) if (g?.file) origins.set(g.file, "generated");
	for (const e of scan.intake?.extracted ?? []) if (e?.to) origins.set(e.to, "extracted");
	for (const f of scan.files) if (f.path.startsWith("gameplay/reference/")) origins.set(f.path, "reference");
	return origins;
}

// ---------------------------------------------------------------------------
// Slot Lab's prepared data (slot-studio-pixi/): the built slot of a game

/** Slot Lab's folder: given, or slot-studio-pixi/ above the package. */
export function findSlotLab(dir, slotLabDir) {
	if (slotLabDir) return existsSync(join(slotLabDir, "data", "roster.json")) ? slotLabDir : null;
	for (let up = dir; up !== dirname(up); up = dirname(up)) {
		const lab = join(up, "slot-studio-pixi");
		if (existsSync(join(lab, "data", "roster.json"))) return lab;
	}
	return null;
}

const labCache = new Map();
function labJson(lab, file) {
	const path = join(lab, file);
	if (!labCache.has(path)) labCache.set(path, existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
	return labCache.get(path);
}

/** The look as Slot Lab's server hands it to the engine (tools/serve.mjs). */
function lookFor(file) {
	if (!file) return null;
	return {
		look: file.look ?? null,
		tiers: file.tiers ?? [],
		observed: file.observed ?? "",
		refs: (file.refs ?? []).map((r) => ({ orientation: r.orientation, win: r.win, t: r.t })),
		colors: file.colors ?? null,
		coinsFx: file.coinsFx ?? null,
		timing: file.timing ?? null,
	};
}

const ANIM_TYPES = { webp: "image/webp", json: "application/json" };

/**
 * A game's built slot from Slot Lab: its roster entry (default method,
 * confidence, mechanic, closeness), catalog entry, default spec, learned look
 * and animation atlases (data/anim/<slug>/). Null when Slot Lab has no entry.
 */
export async function readSlotLab(lab, slug) {
	if (!lab) return null;
	const roster = labJson(lab, "data/roster.json");
	const entry = roster?.games?.find((g) => g.slug === slug) ?? null;
	if (!entry) return null;
	const catalog = labJson(lab, "data/catalog.json")?.[slug] ?? null;
	const spec = labJson(lab, `specs/${slug}.default.json`);
	const look = lookFor(labJson(lab, `data/looks/${slug}.json`));
	const animDir = join(lab, "data", "anim", slug);
	const files = [];
	if (existsSync(animDir))
		for (const name of readdirSync(animDir).sort()) {
			const ext = packageExtension(name);
			if (!ANIM_TYPES[ext]) continue;
			const abs = join(animDir, name);
			files.push({ path: name, abs, bytes: statSync(abs).size, mime: ANIM_TYPES[ext], sha256: await sha256File(abs) });
		}
	return { entry, catalog, spec, look, files };
}

/** Finds `<slug>.json` in a descriptions folder, or above the package. */
export function findDescriptions(dir, slug, descriptionsDir) {
	const candidates = [];
	if (descriptionsDir) candidates.push(join(descriptionsDir, `${slug}.json`));
	for (let up = dir; up !== dirname(up); up = dirname(up))
		candidates.push(join(up, "slot-studio-pixi", "data", "descriptions", `${slug}.json`));
	const file = candidates.find((c) => existsSync(c));
	return file ? { file, json: JSON.parse(readFileSync(file, "utf8")) } : null;
}

// ---------------------------------------------------------------------------
// Planning

export const normalizeName = (value) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

const categoryForRole = (role) => (role === "logo" ? "logo" : role === "character" ? "character" : "assets");

const stem = (name) => name.replace(/\.[^.]+$/, "");

function labelFor(path) {
	const parts = path.split("/");
	const name = stem(parts.at(-1));
	const frames = parts.at(-2)?.endsWith(".frames") ? `${stem(parts.at(-2))} ` : "";
	if (parts[0] === "gameplay" && parts[1] === "reference") return `Reference: ${name}`.slice(0, 200);
	if (parts[0] === "gameplay" && parts.length > 2) return `${name} (${parts[1]})`.slice(0, 200);
	return `${frames}${name}`.slice(0, 200) || "Untitled";
}

/** game.txt's facts written into an existing profile; null when unusable. */
export function mergeProfile(existing, facts) {
	if (!existing) return null;
	const parsed = gameProfile.safeParse(mergeProfileFacts(existing, facts));
	return parsed.success ? parsed.data : null;
}

/**
 * The provider a package belongs to: its folder's slug, else game.txt's
 * provider name (without a note in brackets), else a new provider.
 */
export function resolveProvider(scan, providers, newId = randomUUID) {
	const name = cleanProviderName(scan.facts.provider) ?? scan.providerDir;
	const found =
		providers.find((p) => p.slug === scan.providerDir) ??
		providers.find((p) => p.normalized_name === normalizeName(name));
	return found
		? { id: found.id, slug: found.slug, name: found.name, create: false }
		: { id: newId(), slug: scan.providerDir, name, create: true };
}

/** Games whose art a catalog borrows (sibling symbols), by slug. */
export function borrowedFrom(catalog) {
	const own = catalog?.dir ? `${catalog.dir}/` : null;
	const slugs = new Set();
	for (const group of ["symbols", "characters", "backgrounds", "effects", "winScreens"])
		for (const e of catalog?.[group] ?? []) {
			if (typeof e?.src !== "string" || (own && e.src.startsWith(own))) continue;
			const [, slug] = e.src.split("/");
			if (slug) slugs.add(slug);
		}
	return [...slugs].sort();
}

/**
 * Everything one package would write: new rows and objects, what they
 * replace, what is kept and why, and what is left out. `prod` is the current
 * state read from D1 (see `prodQueries`); nothing here touches it.
 */
export function planPackage(scan, prod, opts = {}) {
	const newId = opts.newId ?? randomUUID;
	const editor = opts.editor ?? null;
	const descriptions = opts.descriptions ?? null;
	const facts = scan.facts;
	const problems = [];
	const warnings = [];
	const slug = scan.slug;
	if (!facts.name) problems.push("game.txt has no name");
	if (facts.slug && facts.slug !== slug) problems.push(`game.txt says slug ${facts.slug}, the folder is ${slug}`);
	const category = /live/i.test(facts.category ?? "") ? "live" : "slot";

	// The game and its provider.
	const existing = prod.games.find((g) => g.slug === slug) ?? null;
	const provider = resolveProvider(scan, prod.providers, newId);
	let game;
	let providerChange = null;
	if (existing) {
		game = { id: existing.id, create: false, name: existing.name, category: existing.category, archived: Boolean(existing.archived_at) };
		if (game.archived) warnings.push("the game is archived");
		// The package's provider is the checked one (owner, 2026-10-24/25).
		if (existing.provider_id && provider.id !== existing.provider_id)
			providerChange = { from: existing.provider_name ?? existing.provider_slug, to: provider.name };
	} else {
		game = { id: newId(), create: true, name: facts.name || slug, category, archived: false };
		// A near slug that has a curated package of its own is a sibling game
		// (Huff N Lots Of Puff next to its Goals and Grand editions), not this
		// game under another slug.
		const siblings = new Set(opts.packageSlugs ?? []);
		const near = prod.allSlugs.filter(
			(s) => s !== slug && !siblings.has(s) && (s.startsWith(`${slug}-`) || slug.startsWith(`${s}-`)),
		);
		// A market-list game checked as new says so in game.txt (2026-10-24).
		const confirmedNew = /not in bedlam production/i.test(facts.market_lists ?? "");
		if (near.length && confirmedNew) warnings.push(`a new game next to ${near.join(", ")} (game.txt: ${facts.market_lists})`);
		else if (near.length) problems.push(`no game ${slug} in Bedlam, but ${near.join(", ")} looks like it: rename the folder to match, or create it in Admin first`);
	}

	// Descriptions written in Slot Lab, by package path.
	const origins = packageOrigins(scan);
	const described = new Map();
	for (const entry of descriptions?.assets ?? []) described.set(entry.file, entry);
	const usedDescriptions = new Set();

	const assets = [];
	const motion = [];
	const skipped = [];
	const order = { logo: 0, character: 0, assets: 0, motion: 0 };
	for (const file of scan.files) {
		if (file.use.use === "skip") {
			skipped.push({ path: file.path, reason: file.use.reason, warn: file.use.warn, bytes: file.bytes });
			continue;
		}
		if (file.problem) {
			skipped.push({ path: file.path, reason: file.problem, warn: true, bytes: file.bytes });
			continue;
		}
		if (file.bytes === 0) {
			skipped.push({ path: file.path, reason: "empty file", warn: true, bytes: 0 });
			continue;
		}
		if (file.bytes > MAX_PUT_BYTES && !opts.multipart)
			problems.push(`${file.path} is ${formatBytes(file.bytes)}, over the 300 MiB one wrangler upload takes: set R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and CLOUDFLARE_ACCOUNT_ID to upload it in parts`);
		const filename = basename(file.path);
		if (file.use.use === "asset") {
			let description = null;
			const entry = described.get(file.path);
			if (entry) {
				usedDescriptions.add(file.path);
				const parsed = assetDescription.safeParse(entry.description);
				const size = Number(String(entry.sig ?? "").split(":")[0]);
				if (file.use.downloadOnly || !isPreviewableImage(file.mime)) warnings.push(`${file.path}: described, but download-only, so the description is left out`);
				else if (!parsed.success) warnings.push(`${file.path}: description doesn't match the schema (${parsed.error.issues[0]?.message}), left out`);
				else if (size && size !== file.bytes) warnings.push(`${file.path}: description was written for an earlier version of the file, left out`);
				else description = { body: parsed.data, label: typeof entry.label === "string" && entry.label.trim() ? entry.label.trim().slice(0, 200) : null, source: entry.source === "edit" ? "edit" : "ai", model: entry.model ?? null };
			}
			const assetCategory = description ? categoryForRole(description.body.role) : file.use.category;
			assets.push({
				id: newId(),
				key: `assets/${game.id}/${newId()}.${file.extension}`,
				abs: file.abs,
				path: file.path,
				filename,
				bytes: file.bytes,
				mime: file.mime,
				category: assetCategory,
				label: origins.get(file.path) === "reference" ? labelFor(file.path) : (description?.label ?? labelFor(file.path)),
				origin: origins.get(file.path) ?? null,
				downloadOnly: file.use.downloadOnly,
				shown: !file.use.downloadOnly && isPreviewableImage(file.mime),
				inline: file.inline,
				width: file.width,
				height: file.height,
				order: ++order[assetCategory],
				description,
			});
		} else {
			const quicktime = file.mime === "video/quicktime";
			motion.push({
				id: newId(),
				key: `motion/${game.id}/${newId()}.${file.extension}`,
				abs: file.abs,
				path: file.path,
				filename,
				bytes: file.bytes,
				mime: file.mime,
				kind: file.use.kind,
				label: labelFor(file.path),
				downloadOnly: file.use.downloadOnly,
				shown: !file.use.downloadOnly && (file.inline || quicktime),
				inline: file.inline,
				// A MOV gets its WebM preview from the render Worker's queue.
				previewStatus: quicktime && !file.use.downloadOnly ? "pending" : null,
				order: ++order.motion,
			});
		}
	}
	const sequences = [...described.keys()].filter((f) => !usedDescriptions.has(f) && f.endsWith(".frames"));
	for (const file of described.keys())
		if (!usedDescriptions.has(file) && !file.endsWith(".frames")) warnings.push(`${file}: described in Slot Lab but not uploaded (no such file)`);
	if (!descriptions) warnings.push("no Slot Lab descriptions: the images go up undescribed (the game page describes them when opened)");

	// Icons: logo/icon.png is the thumbnail, logo/logo.png the page logo.
	const icons = {};
	for (const kind of ["thumb", "logo"]) {
		const icon = scan.icons[kind];
		if (!icon) continue;
		icons[kind] = { key: `icons/${game.id}/import-${icon.sha256.slice(0, 12)}-${kind}.webp`, bytes: icon.bytes, source: icon.source };
	}
	if (!icons.thumb) warnings.push("no logo/icon.png: the thumbnail stays as it is");
	const oldIcon = existing?.icon_key ?? null;
	const oldLogo = existing?.logo_key ?? null;
	const iconChange = icons.thumb && (icons.thumb.key !== oldIcon || (icons.logo?.key ?? null) !== oldLogo);
	const retiredIcons = iconChange ? [oldIcon, oldLogo].filter((k) => k && k !== icons.thumb.key && k !== icons.logo?.key) : [];

	// What the package replaces. Files a campaign picked (its hero or slot
	// image, a slot take's source video) stay, so no campaign changes.
	const replace = { assets: [], motion: [] };
	const keep = { assets: [], motion: [] };
	for (const row of prod.assets ?? []) {
		if (prod.refs.assetIds.has(row.id)) keep.assets.push({ ...row, reason: "picked in a campaign" });
		else replace.assets.push({ ...row, keys: [row.object_key, row.preview_key].filter(Boolean) });
	}
	for (const row of prod.motion ?? []) {
		if (prod.refs.motionIds.has(row.id)) keep.motion.push({ ...row, reason: "source of a campaign's slot take" });
		else replace.motion.push({ ...row, keys: [row.object_key, row.preview_key].filter(Boolean) });
	}

	// A file a campaign keeps that the package has too (same name and size)
	// isn't uploaded twice: the kept row takes the file's package path.
	const same = (kept, file) => kept.original_filename === file.filename && Number(kept.byte_size) === file.bytes;
	const adopt = [];
	for (const list of [assets, motion]) {
		const keptRows = list === assets ? keep.assets : keep.motion;
		for (let i = list.length - 1; i >= 0; i--) {
			const match = keptRows.find((k) => !k.adopted && same(k, list[i]));
			if (!match) continue;
			match.adopted = list[i].path;
			adopt.push({ table: list === assets ? "assets" : "motion_files", id: match.id, path: list[i].path, downloadOnly: list[i].downloadOnly });
			list.splice(i, 1);
		}
	}

	// Never lose art without saying so (2026-10-26: Eruption Blaze's package
	// held only its video, and the replacement deleted its background and
	// logos). A kind of art the library has and the package doesn't bring back
	// blocks the import unless --allow-loss says it is meant.
	const rolesOf = (list) => new Set(list.filter(Boolean));
	const kept = rolesOf(keep.assets.map((a) => a.role));
	const coming = rolesOf(assets.map((a) => a.description?.body.role ?? null));
	const losing = [...rolesOf(replace.assets.map((a) => a.role))].filter((r) => !coming.has(r) && !kept.has(r));
	const shownImagesComing = assets.filter((a) => a.shown).length;
	const shownImagesGoing = replace.assets.filter((a) => a.image && !a.download_only).length;
	const loss = [
		...(losing.length ? [`the library's ${losing.join(", ")} art isn't in the package`] : []),
		...(shownImagesGoing > 0 && shownImagesComing === 0 ? [`the package has no images, and the library's ${shownImagesGoing} would go`] : []),
	];
	if (loss.length) {
		const what = `${loss.join("; ")}: replacing would delete it`;
		if (opts.allowLoss) warnings.push(`${what} (allowed with --allow-loss)`);
		else problems.push(`${what}. Add it to the package, or run with --allow-loss if losing it is meant`);
	}

	// The profile: game.txt's facts into the one the AI wrote.
	const hasFacts = Object.keys(facts).length > 0;
	let profile = { action: "none", body: null, note: hasFacts ? "no profile yet: the cron writes one with game.txt's facts once images are described" : "no profile yet: the game page writes one with the AI" };
	if (prod.profile) {
		const current = JSON.parse(prod.profile.body);
		const merged = mergeProfile(current, facts);
		if (!merged) profile = { action: "none", body: null, note: "game.txt facts don't fit the profile schema; profile unchanged" };
		else if (JSON.stringify(merged) === JSON.stringify(current)) profile = { action: "unchanged", body: null, note: "profile already has game.txt's facts" };
		else {
			const changed = ["mechanic", "features", "max_win_x", "paytable"].filter((k) => JSON.stringify(merged[k]) !== JSON.stringify(current[k]));
			profile = { action: "merge", body: merged, note: `game.txt's ${changed.join(", ")} into the profile` };
		}
	}

	// The built slot (Slot Lab's prepared data), slots only.
	const slot = planSlot(opts.slot, { game, category: game.category, prod, slug, newId, warnings, batch: opts.batchSlugs });

	return {
		dir: scan.dir,
		slug,
		providerDir: scan.providerDir,
		hasPack: Boolean(scan.hasPack),
		descriptionsFile: opts.descriptionsFile ?? null,
		game,
		provider: existing ? (providerChange ? provider : null) : provider,
		providerChange,
		facts: hasFacts ? facts : null,
		slot,
		editor,
		assets,
		motion,
		icons,
		iconChange: Boolean(iconChange),
		retiredIcons,
		replace,
		keep,
		adopt,
		profile,
		skipped,
		sequences,
		problems,
		warnings,
	};
}

const METHODS = { pixi: "built", built: "built", ai: "ai" };
const CONFIDENCE = new Set(["high", "medium", "low"]);
const CLOSENESS = new Set(["good", "ok", "weak"]);

/**
 * What a game's built slot writes: its setup row and its atlases in R2
 * (content-addressed keys, so an unchanged atlas isn't uploaded again).
 */
export function planSlot(lab, { game, category, prod, slug, newId, warnings, batch }) {
	const oldFiles = prod.slotFiles ?? [];
	const none = { setup: null, files: [], keep: [], retire: oldFiles.map((f) => f.object_key), borrows: [] };
	if (category !== "slot") return none;
	if (!lab) {
		warnings.push("Slot Lab has no entry for this game: no built slot (the AI slot only)");
		return none;
	}
	const e = lab.entry;
	const method = METHODS[e.default_method];
	if (!method) {
		warnings.push(`Slot Lab's roster has no default method (${e.default_method ?? "none"}): no built slot`);
		return none;
	}
	const builtAvailable = Boolean(e.included);
	if (builtAvailable && (!lab.catalog || !lab.spec)) warnings.push(`Slot Lab has no ${lab.catalog ? "default spec" : "catalog entry"}: the built slot can't load`);
	const reason = (builtAvailable ? e.method_reason : e.reason || e.method_reason) ?? null;
	const setup = {
		defaultMethod: method,
		confidence: CONFIDENCE.has(e.confidence) ? e.confidence : null,
		reason: reason ? String(reason).slice(0, 300) : null,
		builtAvailable,
		mechanic: e.mechanic_class ?? null,
		closeness: CLOSENESS.has(e.closeness) ? e.closeness : null,
		catalog: builtAvailable ? lab.catalog : null,
		spec: builtAvailable ? lab.spec : null,
		look: builtAvailable ? lab.look : null,
	};
	const existingKeys = new Set(oldFiles.map((f) => f.object_key));
	const files = [];
	const keep = [];
	if (builtAvailable)
		for (const f of lab.files) {
			const key = `slot/${game.id}/anim/${f.sha256.slice(0, 12)}-${f.path}`;
			if (existingKeys.has(key)) keep.push(key);
			else files.push({ key, path: f.path, abs: f.abs, bytes: f.bytes, mime: f.mime, sha256: f.sha256 });
		}
	const kept = new Set(keep);
	const borrows = builtAvailable ? borrowedFrom(lab.catalog).filter((s) => s !== slug) : [];
	const missing = borrows.filter((s) => !prod.allSlugs.includes(s) && !(batch ?? []).includes(s));
	if (missing.length) warnings.push(`the built slot borrows art from ${missing.join(", ")}, not in Bedlam yet: import ${missing.length === 1 ? "it" : "them"} too`);
	return { setup, files, keep, retire: oldFiles.map((f) => f.object_key).filter((k) => !kept.has(k)), borrows, update: Boolean(prod.slotSetup) };
}

// ---------------------------------------------------------------------------
// SQL

export const q = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
const list = (values) => values.map(q).join(", ");

/** Every new object key of a plan. */
export const newKeys = (plan) => [
	...plan.assets.map((a) => a.key),
	...plan.motion.map((m) => m.key),
	...(plan.iconChange ? Object.values(plan.icons).map((i) => i.key) : []),
	...(plan.slot?.files ?? []).map((f) => f.key),
];

/** Every object the plan retires, AE copies of WebM included. */
export function oldKeys(plan) {
	const keys = [...plan.replace.assets.flatMap((a) => a.keys), ...plan.replace.motion.flatMap((m) => m.keys), ...plan.retiredIcons];
	return [...keys, ...keys.filter(mayHaveAeCopy).map(aeCopyKey), ...(plan.slot?.retire ?? [])];
}

/**
 * A long key list in parts, so no statement passes D1's 100 KB limit (a
 * 1,800-file package made a 160 KB DELETE, 2026-11-10).
 */
const chunks = (items, size = 200) => {
	const out = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
};

/**
 * The plan's D1 writes in three steps, each run as one wrangler file (which
 * D1 applies atomically, rolling back on any failure):
 * - `stage`: register the new keys in storage_orphans before any upload, so
 *   an interrupted run leaves only sweepable orphans;
 * - `commit`: after every upload is verified, add the rows and swap them for
 *   the old ones in one transaction (old keys registered as orphans);
 * - `unstage(keys)`: forget old keys once their objects are deleted.
 */
export function planSql(plan, now = new Date().toISOString()) {
	const g = plan.game;
	const by = plan.editor;
	const stage = newKeys(plan).map((k) => `INSERT OR IGNORE INTO storage_orphans (object_key, reason, created_at) VALUES (${q(k)}, 'package import pending', ${q(now)})`);
	const commit = [];
	if (plan.provider?.create)
		commit.push(
			`INSERT INTO providers (id, slug, name, normalized_name, aliases, created_at, updated_at, updated_by) VALUES (${list([plan.provider.id, plan.provider.slug, plan.provider.name, normalizeName(plan.provider.name), "[]", now, now, by])})`,
		);
	if (g.create)
		commit.push(
			`INSERT INTO games (id, slug, name, provider_id, category, aliases, created_at, updated_at, updated_by) VALUES (${list([g.id, plan.slug, g.name, plan.provider.id, g.category, "[]", now, now, by])})`,
		);
	if (plan.providerChange)
		commit.push(`UPDATE games SET provider_id = ${q(plan.provider.id)}, revision = revision + 1, updated_at = ${q(now)}, updated_by = ${q(by)} WHERE id = ${q(g.id)}`);
	for (const a of plan.assets) {
		commit.push(
			`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename, mime_type, byte_size, width, height, inline_preview, display_order, created_at, updated_at, updated_by, created_by, download_only, package_path, origin) VALUES (${list([a.id, g.id, a.category, a.label, a.key, a.filename, a.mime, a.bytes, a.width, a.height, a.inline ? 1 : 0, a.order, now, now, by, by, a.downloadOnly ? 1 : 0, a.path, a.origin ?? null])})`,
		);
		if (a.description)
			commit.push(
				`INSERT INTO asset_descriptions (asset_id, game_id, body, source, model, created_at, updated_at, updated_by) VALUES (${list([a.id, g.id, JSON.stringify(a.description.body), a.description.source, a.description.model, now, now, by])})`,
			);
	}
	for (const m of plan.motion)
		commit.push(
			`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename, mime_type, byte_size, inline_playback, display_order, created_at, updated_at, updated_by, created_by, preview_status, download_only, package_path) VALUES (${list([m.id, g.id, m.kind, m.label, m.key, m.filename, m.mime, m.bytes, m.inline ? 1 : 0, m.order, now, now, by, by, m.previewStatus, m.downloadOnly ? 1 : 0, m.path])})`,
		);
	if (plan.iconChange)
		commit.push(
			`UPDATE games SET icon_key = ${q(plan.icons.thumb.key)}, icon_content_type = 'image/webp', logo_key = ${q(plan.icons.logo?.key ?? null)}, logo_content_type = ${q(plan.icons.logo ? "image/webp" : null)}, revision = revision + 1, updated_at = ${q(now)}, updated_by = ${q(by)} WHERE id = ${q(g.id)}`,
		);
	if (plan.profile.action === "merge")
		commit.push(
			`UPDATE game_profiles SET body = ${q(JSON.stringify(plan.profile.body))}, source = 'manifest', revision = revision + 1, updated_at = ${q(now)}, updated_by = ${q(by)} WHERE game_id = ${q(g.id)}`,
		);
	for (const k of plan.adopt ?? [])
		commit.push(`UPDATE ${k.table} SET package_path = ${q(k.path)}, download_only = ${k.downloadOnly ? 1 : 0}, updated_at = ${q(now)}, updated_by = ${q(by)} WHERE id = ${q(k.id)} AND game_id = ${q(g.id)}`);
	if (plan.facts)
		commit.push(
			`INSERT INTO game_facts (game_id, body, created_at, updated_at, updated_by) VALUES (${list([g.id, JSON.stringify(plan.facts), now, now, by])}) ON CONFLICT (game_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
		);
	const slot = plan.slot;
	if (slot?.setup) {
		const u = slot.setup;
		const json = (v) => (v == null ? null : JSON.stringify(v));
		commit.push(
			`INSERT INTO game_slot_setups (game_id, default_method, confidence, method_reason, built_available, mechanic_class, closeness, catalog, default_spec, look, created_at, updated_at, updated_by) VALUES (${list([g.id, u.defaultMethod, u.confidence, u.reason, u.builtAvailable ? 1 : 0, u.mechanic, u.closeness, json(u.catalog), json(u.spec), json(u.look), now, now, by])}) ON CONFLICT (game_id) DO UPDATE SET default_method = excluded.default_method, confidence = excluded.confidence, method_reason = excluded.method_reason, built_available = excluded.built_available, mechanic_class = excluded.mechanic_class, closeness = excluded.closeness, catalog = excluded.catalog, default_spec = excluded.default_spec, look = excluded.look, revision = revision + 1, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
		);
	}
	if (slot?.retire.length) commit.push(`DELETE FROM game_slot_files WHERE game_id = ${q(g.id)} AND object_key IN (${list(slot.retire)})`);
	for (const f of slot?.files ?? [])
		commit.push(`INSERT INTO game_slot_files (object_key, game_id, path, mime_type, byte_size, created_at) VALUES (${list([f.key, g.id, f.path, f.mime, f.bytes, now])}) ON CONFLICT (game_id, path) DO UPDATE SET object_key = excluded.object_key, mime_type = excluded.mime_type, byte_size = excluded.byte_size, created_at = excluded.created_at`);
	const added = newKeys(plan);
	for (const part of chunks(added)) commit.push(`DELETE FROM storage_orphans WHERE object_key IN (${list(part)})`);
	const retired = oldKeys(plan);
	for (const k of retired) commit.push(`INSERT OR IGNORE INTO storage_orphans (object_key, reason, created_at) VALUES (${q(k)}, 'replaced by package', ${q(now)})`);
	// Descriptions of the old files go with them (ON DELETE CASCADE).
	if (plan.replace.assets.length) commit.push(`DELETE FROM assets WHERE game_id = ${q(g.id)} AND id IN (${list(plan.replace.assets.map((a) => a.id))})`);
	if (plan.replace.motion.length) commit.push(`DELETE FROM motion_files WHERE game_id = ${q(g.id)} AND id IN (${list(plan.replace.motion.map((m) => m.id))})`);
	const unstage = (keys) => chunks(keys).map((part) => `DELETE FROM storage_orphans WHERE object_key IN (${list(part)})`);
	return { stage, commit, unstage };
}

// ---------------------------------------------------------------------------
// Reading production (read-only)

/**
 * The statements that read what a set of packages needs from D1. With
 * `slotTables` (migration 0048 applied) also the built slots' state.
 */
export function prodQueries(slugs, { slotTables = false } = {}) {
	return [
		`SELECT g.id, g.slug, g.name, g.category, g.icon_key, g.logo_key, g.archived_at, g.provider_id, p.slug AS provider_slug, p.name AS provider_name FROM games g JOIN providers p ON p.id = g.provider_id WHERE g.slug IN (${list(slugs)})`,
		"SELECT slug FROM games",
		"SELECT id, slug, name, normalized_name FROM providers",
		`SELECT a.id, a.game_id, a.original_filename, a.object_key, a.preview_key, a.byte_size, a.mime_type, (SELECT COUNT(*) FROM asset_descriptions d WHERE d.asset_id = a.id) AS described, (SELECT json_extract(d.body, '$.role') FROM asset_descriptions d WHERE d.asset_id = a.id) AS role, a.download_only, a.mime_type IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif') AS image FROM assets a JOIN games g ON g.id = a.game_id WHERE g.slug IN (${list(slugs)}) ORDER BY a.category, a.display_order, a.id`,
		`SELECT f.id, f.game_id, f.original_filename, f.object_key, f.preview_key, f.byte_size, f.kind FROM motion_files f JOIN games g ON g.id = f.game_id WHERE g.slug IN (${list(slugs)}) ORDER BY f.display_order, f.id`,
		`SELECT p.game_id, p.body FROM game_profiles p JOIN games g ON g.id = p.game_id WHERE g.slug IN (${list(slugs)})`,
		`SELECT c.hero_asset_id AS id FROM campaigns c JOIN games g ON g.id = c.game_id WHERE g.slug IN (${list(slugs)}) AND c.hero_asset_id IS NOT NULL UNION SELECT c.slot_asset_id FROM campaigns c JOIN games g ON g.id = c.game_id WHERE g.slug IN (${list(slugs)}) AND c.slot_asset_id IS NOT NULL`,
		`SELECT DISTINCT s.motion_file_id AS id FROM campaign_slots s JOIN motion_files f ON f.id = s.motion_file_id JOIN games g ON g.id = f.game_id WHERE g.slug IN (${list(slugs)})`,
		...(slotTables
			? [
					`SELECT s.game_id, s.default_method, s.revision FROM game_slot_setups s JOIN games g ON g.id = s.game_id WHERE g.slug IN (${list(slugs)})`,
					`SELECT f.game_id, f.object_key, f.path FROM game_slot_files f JOIN games g ON g.id = f.game_id WHERE g.slug IN (${list(slugs)})`,
				]
			: []),
	];
}

/** Splits the query results into each game's state for `planPackage`. */
export function prodState(results, slug) {
	const [games, slugs, providers, assets, motion, profiles, assetRefs, motionRefs, slotSetups = [], slotFiles = []] = results;
	const game = games.find((g) => g.slug === slug) ?? null;
	return {
		games,
		allSlugs: slugs.map((r) => r.slug),
		providers,
		assets: game ? assets.filter((a) => a.game_id === game.id) : [],
		motion: game ? motion.filter((m) => m.game_id === game.id) : [],
		profile: game ? (profiles.find((p) => p.game_id === game.id) ?? null) : null,
		refs: { assetIds: new Set(assetRefs.map((r) => r.id)), motionIds: new Set(motionRefs.map((r) => r.id)) },
		slotSetup: game ? (slotSetups.find((s) => s.game_id === game.id) ?? null) : null,
		slotFiles: game ? slotFiles.filter((f) => f.game_id === game.id) : [],
	};
}

// ---------------------------------------------------------------------------
// Report

export function formatBytes(bytes) {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

const sum = (items) => items.reduce((s, i) => s + (i.bytes ?? i.byte_size ?? 0), 0);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function byFolder(items) {
	const folders = new Map();
	for (const i of items) {
		const parts = i.path.split("/");
		const folder = parts.slice(0, Math.min(parts.length - 1, parts[0] === "slot" || parts[0] === "gameplay" ? 2 : 1)).join("/");
		folders.set(folder, (folders.get(folder) ?? 0) + 1);
	}
	return [...folders].map(([f, n]) => `${f} ${n}`).join(", ");
}

/** The per-game plan in words. `verbose` lists every file. */
export function formatPlan(plan, { verbose = false } = {}) {
	const lines = [];
	const g = plan.game;
	const files = [...plan.assets, ...plan.motion];
	const shown = files.filter((f) => f.shown);
	const sources = files.filter((f) => !f.shown);
	const shownImages = plan.assets.filter((a) => a.shown);
	lines.push(`== ${plan.providerDir}/${plan.slug} → ${g.name} ${g.create ? "(NEW GAME, created by the import)" : `(game ${g.id})`}`);
	if (plan.provider?.create) lines.push(`   new provider: ${plan.provider.name} (${plan.provider.slug})`);
	else if (g.create) lines.push(`   provider: ${plan.provider.name}`);
	if (plan.providerChange) lines.push(`   provider     ${plan.providerChange.from} → ${plan.providerChange.to}`);
	lines.push(`   upload       ${count(files.length, "file")}, ${formatBytes(sum(files))}${plan.iconChange ? " + thumbnail and page logo (WebP)" : ""}${plan.slot?.files.length ? ` + ${count(plan.slot.files.length, "slot atlas file")}` : ""}`);
	lines.push(
		`     shown      ${count(shownImages.length, "image")} (${formatBytes(sum(shownImages))}), ${count(plan.motion.filter((m) => m.shown).length, "video")} (${formatBytes(sum(plan.motion.filter((m) => m.shown)))})`,
	);
	lines.push(`     download   ${count(sources.length, "file")} only (${formatBytes(sum(sources))})${sources.length ? `: ${byFolder(sources)}` : ""}`);
	lines.push(`     folders    ${byFolder(files)}`);
	const withDescription = plan.assets.filter((a) => a.description).length;
	lines.push(`     described  ${withDescription} of ${shownImages.length} shown images${plan.descriptionsFile ? ` (from ${plan.descriptionsFile})` : ""}`);
	const replacedDescribed = plan.replace.assets.filter((a) => a.described).length;
	lines.push(
		`   replaces     ${count(plan.replace.assets.length, "asset")} (${formatBytes(sum(plan.replace.assets))}, ${replacedDescribed} described), ${count(plan.replace.motion.length, "motion file")} (${formatBytes(sum(plan.replace.motion))})${plan.retiredIcons.length ? `, ${count(plan.retiredIcons.length, "icon")}` : ""}`,
	);
	if (plan.keep.assets.length || plan.keep.motion.length)
		lines.push(`   keeps        ${[...plan.keep.assets, ...plan.keep.motion].map((k) => `${k.original_filename} (${k.reason}${k.adopted ? `; it is the package's ${k.adopted}, not uploaded again` : ""})`).join("; ")}`);
	lines.push(`   thumbnail    ${plan.iconChange ? `${plan.icons.thumb.source} → ${plan.icons.thumb.key}${plan.icons.logo ? `; page logo ${plan.icons.logo.source} → ${plan.icons.logo.key}` : "; no page logo"}` : "unchanged"}`);
	lines.push(`   profile      ${plan.profile.action}: ${plan.profile.note}`);
	lines.push(`   facts        ${plan.facts ? `game.txt (${Object.keys(plan.facts).length} fields) → game_facts` : "none"}`);
	const origins = plan.assets.filter((a) => a.origin);
	if (origins.length) lines.push(`   flagged      ${["generated", "extracted", "reference"].map((o) => [o, origins.filter((a) => a.origin === o).length]).filter(([, n]) => n).map(([o, n]) => `${n} ${o}`).join(", ")}`);
	const slot = plan.slot;
	if (slot?.setup) {
		const u = slot.setup;
		lines.push(
			`   slot         ${u.builtAvailable ? "built slot available" : "AI only"}; default ${u.defaultMethod === "built" ? "Built from game art" : "AI"}${u.confidence ? ` (${u.confidence})` : ""}; ${u.mechanic ?? "no mechanic"}${u.closeness ? `, closeness ${u.closeness}` : ""}${slot.update ? " (updates the setup)" : ""}`,
		);
		if (u.builtAvailable)
			lines.push(`                ${count(slot.files.length, "atlas file")} to upload (${formatBytes(sum(slot.files))}), ${slot.keep.length} unchanged, ${slot.retire.length} retired${slot.borrows.length ? `; borrows from ${slot.borrows.join(", ")}` : ""}`);
		else if (u.reason) lines.push(`                why: ${u.reason}`);
	} else lines.push(`   slot         ${g.category === "slot" ? "none" : "live casino: no slot"}`);
	const sql = planSql(plan, "now");
	lines.push(
		`   D1           +${plan.assets.length} assets, +${plan.assets.filter((a) => a.description).length} asset_descriptions, +${plan.motion.length} motion_files${g.create ? ", +1 game" : ""}${plan.provider?.create ? ", +1 provider" : ""}${plan.providerChange ? ", provider" : ""}${plan.iconChange ? ", game icons" : ""}${plan.profile.action === "merge" ? ", profile" : ""}${plan.facts ? ", facts" : ""}${plan.slot?.setup ? ", slot setup" : ""}; −${plan.replace.assets.length} assets (−${replacedDescribed} descriptions by cascade), −${plan.replace.motion.length} motion_files (${sql.commit.length} statements in one transaction)`,
	);
	lines.push(`   R2           +${newKeys(plan).length} objects under assets/${g.id}/, motion/${g.id}/, icons/${g.id}/, slot/${g.id}/; −${oldKeys(plan).length} after the commit`);
	if (plan.sequences?.length) lines.push(`   sequences    ${count(plan.sequences.length, "PNG sequence")}: frames download-only; the built slot plays ${plan.sequences.length === 1 ? "its atlas" : "their atlases"}`);
	const left = plan.skipped.filter((s) => !s.warn);
	lines.push(
		`   left out     ${[plan.hasPack ? "media-pack-from-provider/" : null, ...left.map((s) => s.path)].filter(Boolean).join(", ") || "nothing"}`,
	);
	for (const s of plan.skipped.filter((s) => s.warn)) lines.push(`   ! left out   ${s.path}: ${s.reason}`);
	for (const w of plan.warnings) lines.push(`   ! ${w}`);
	for (const p of plan.problems) lines.push(`   ✗ ${p}`);
	if (verbose) {
		for (const a of plan.assets)
			lines.push(`     ${a.path} → ${a.key}  ${a.mime} ${formatBytes(a.bytes)}${a.width ? ` ${a.width}×${a.height}` : ""}  ${a.shown ? "shown" : "download only"}  ${a.description ? `${a.description.body.role} "${a.label}"` : "undescribed"}`);
		for (const m of plan.motion) lines.push(`     ${m.path} → ${m.key}  ${m.mime} ${formatBytes(m.bytes)}  ${m.kind}  ${m.shown ? "shown" : "download only"}`);
		for (const r of plan.replace.assets) lines.push(`     − asset ${r.original_filename} (${r.object_key})`);
		for (const r of plan.replace.motion) lines.push(`     − motion ${r.original_filename} (${r.object_key})`);
	}
	return lines.join("\n");
}
