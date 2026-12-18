import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import {
	backfillStatus,
	gamesMissingProfile,
	getGameFacts,
	materializeManifest,
	rebuildStaleManifests,
} from "#/server/db/asset-descriptions.server";
import { getGameDetail, getGameDownload } from "#/server/db/content.server";
// @ts-expect-error -- plain ESM script module without type declarations.
import * as pkg from "../scripts/lib/game-package.mjs";
import { createTestD1 } from "./d1";
import { tinyMp4 } from "./mp4";

const editor = "owner@example.com";
const now = "2026-10-24T00:00:00.000Z";
const gameId = "g-1";

const png = (w: number, h: number) =>
	sharp({
		create: { width: w, height: h, channels: 4, background: "#ff000080" },
	})
		.png()
		.toBuffer();

function put(root: string, path: string, data: Uint8Array | string) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), data);
}

const describedAs = (role: string, subject: string) => ({
	role,
	subject,
	alpha: true,
	palette: ["red"],
	can_do: ["slow push-in"],
	must_not: ["recolour"],
	use_in: ["packshot"],
	description: `A ${subject}.`,
});

let root: string;
let dir: string;
let logoBytes: number;

beforeAll(async () => {
	root = mkdtempSync(join(tmpdir(), "packages-"));
	dir = join(root, "test-provider", "test-game");
	put(
		dir,
		"game.txt",
		[
			"name: Test Game",
			"slug: test-game",
			"provider: Test Provider",
			"category: slot",
			"grid: 5x3",
			"pays: 10 lines",
			"features: free spins; a wild that collects",
			"max_win: 5,000x",
		].join("\n"),
	);
	const logo = await png(64, 32);
	logoBytes = logo.byteLength;
	put(dir, "logo/logo.png", logo);
	put(dir, "logo/icon.png", await png(32, 32));
	put(
		dir,
		"characters/hero.gif",
		await sharp({
			create: { width: 8, height: 8, channels: 4, background: "#00ff00" },
		})
			.gif()
			.toBuffer(),
	);
	put(dir, "characters/wolf-tail.frames/000.png", await png(8, 8));
	put(dir, "characters/wolf-tail.frames/001.png", await png(8, 8));
	put(dir, "slot/symbols/wild.png", await png(16, 16));
	put(dir, "slot/symbols/broken.png", "not a png");
	put(dir, "sources/key-art-layered.psd", "8BPS\u0000\u0001layers");
	put(dir, "sources/game-guide.pdf", "%PDF-1.4 guide");
	put(dir, "sources/recording.mp4", tinyMp4(1920, 1080, 60));
	put(dir, "gameplay/portrait/win-01.mp4", tinyMp4(1080, 1920, 10));
	put(dir, "media-pack-from-provider/Game Art/a.png", await png(4, 4));
	put(dir, "intake.json", "{}");
	put(dir, ".DS_Store", "x");
	put(dir, "extras/odd.png", await png(4, 4));
});

const descriptions = () => ({
	slug: "test-game",
	assets: [
		{
			file: "logo/logo.png",
			label: "Game logo",
			description: describedAs("logo", "game-logo"),
			source: "ai",
			model: "vision-model",
			sig: `${logoBytes}:1`,
		},
		{
			file: "slot/symbols/wild.png",
			label: "Wild",
			description: describedAs("symbol", "wild"),
			sig: "1:1",
		},
		{
			file: "characters/hero.gif",
			label: "Hero",
			description: describedAs("villain", "hero"),
		},
		{
			file: "characters/wolf-tail.frames",
			label: "Wolf tail",
			description: describedAs("character", "wolf"),
		},
	],
});

async function seed(db: D1Database) {
	const insert = (sql: string, ...values: unknown[]) =>
		db.prepare(sql).bind(...values);
	await db.batch([
		insert(
			"INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES ('p-1', 'test-provider', 'Test Provider', 'test provider', ?, ?, ?)",
			now,
			now,
			editor,
		),
		insert(
			"INSERT INTO games (id, slug, name, provider_id, icon_key, icon_content_type, created_at, updated_at, updated_by) VALUES (?, 'test-game', 'Test Game', 'p-1', 'icons/g-1/old.png', 'image/png', ?, ?, ?)",
			gameId,
			now,
			now,
			editor,
		),
		...["old-a", "old-b", "old-picked"].map((id, i) =>
			insert(
				`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename, mime_type,
					byte_size, inline_preview, display_order, created_at, updated_at, updated_by)
				VALUES (?, ?, 'assets', ?, ?, ?, 'image/png', 10, 1, ?, ?, ?, ?)`,
				id,
				gameId,
				id,
				`assets/g-1/${id}.png`,
				`${id}.png`,
				i + 1,
				now,
				now,
				editor,
			),
		),
		insert(
			`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename, mime_type,
				byte_size, inline_playback, created_at, updated_at, updated_by)
			VALUES ('old-m', ?, 'raw', 'old', 'motion/g-1/old.webm', 'old.webm', 'video/webm', 10, 1, ?, ?, ?)`,
			gameId,
			now,
			now,
			editor,
		),
		insert(
			"INSERT INTO game_profiles (game_id, body, source, created_at, updated_at, updated_by) VALUES (?, ?, 'ai', ?, ?, ?)",
			gameId,
			JSON.stringify({
				description: "A test slot.",
				theme: ["test"],
				mechanic: "unknown",
				features: [],
			}),
			now,
			now,
			editor,
		),
		...["old-a", "old-picked"].map((id) =>
			insert(
				"INSERT INTO asset_descriptions (asset_id, game_id, body, source, created_at, updated_at, updated_by) VALUES (?, ?, ?, 'ai', ?, ?, ?)",
				id,
				gameId,
				JSON.stringify(describedAs("symbol", id)),
				now,
				now,
				editor,
			),
		),
	]);
	const built = await materializeManifest(db, gameId, editor);
	expect(built.ok).toBe(true);
}

async function prodOf(db: D1Database, slugs: string[]) {
	const results = [];
	for (const sql of pkg.prodQueries(slugs))
		results.push((await db.prepare(sql).all()).results);
	return results;
}

function ids() {
	let n = 0;
	return () => `id-${String(++n).padStart(3, "0")}`;
}

describe("game package import", () => {
	it("maps the package to rows, objects and replacements", async () => {
		const db = createTestD1();
		await seed(db);
		const scan = await pkg.scanPackage(dir);
		const state = pkg.prodState(await prodOf(db, ["test-game"]), "test-game");
		state.refs.assetIds.add("old-picked"); // a campaign's hero
		const plan = pkg.planPackage(scan, state, {
			editor,
			descriptions: descriptions(),
			newId: ids(),
		});
		expect(plan.problems).toEqual([]);
		expect(plan.game).toMatchObject({ id: gameId, create: false });
		expect(
			plan.assets.map((a: { path: string; shown: boolean; mime: string }) => [
				a.path,
				a.shown,
				a.mime,
			]),
		).toEqual([
			["characters/hero.gif", true, "image/gif"],
			["characters/wolf-tail.frames/000.png", false, "image/png"],
			["characters/wolf-tail.frames/001.png", false, "image/png"],
			["logo/icon.png", true, "image/png"],
			["logo/logo.png", true, "image/png"],
			["slot/symbols/wild.png", true, "image/png"],
			["sources/game-guide.pdf", false, "application/pdf"],
			["sources/key-art-layered.psd", false, "image/vnd.adobe.photoshop"],
		]);
		expect(
			plan.motion.map((m: { path: string; shown: boolean; kind: string }) => [
				m.path,
				m.kind,
				m.shown,
			]),
		).toEqual([
			["gameplay/portrait/win-01.mp4", "raw", true],
			["sources/recording.mp4", "raw", false],
		]);
		const logo = plan.assets.find(
			(a: { path: string }) => a.path === "logo/logo.png",
		);
		expect(logo).toMatchObject({
			category: "logo",
			label: "Game logo",
			width: 64,
			height: 32,
			key: expect.stringMatching(/^assets\/g-1\/id-\d+\.png$/),
		});
		expect(logo.description.body.role).toBe("logo");
		expect(
			plan.assets.filter((a: { description: unknown }) => a.description),
		).toHaveLength(1);
		expect(plan.warnings.join("\n")).toMatch(/wild.png: description was written for an earlier version/);
		expect(plan.warnings.join("\n")).toMatch(/hero.gif: description doesn't match the schema/);
		expect(plan.sequences).toEqual(["characters/wolf-tail.frames"]);
		expect(plan.hasPack).toBe(true);
		const skipped = Object.fromEntries(
			plan.skipped.map((s: { path: string; warn: boolean }) => [s.path, s.warn]),
		);
		expect(skipped).toEqual({
			".DS_Store": false,
			"extras/odd.png": true,
			"game.txt": false,
			"intake.json": false,
			"slot/symbols/broken.png": true,
		});
		expect(plan.replace.assets.map((a: { id: string }) => a.id)).toEqual([
			"old-a",
			"old-b",
		]);
		expect(plan.keep.assets.map((a: { id: string }) => a.id)).toEqual([
			"old-picked",
		]);
		expect(plan.replace.motion.map((m: { id: string }) => m.id)).toEqual([
			"old-m",
		]);
		expect(pkg.oldKeys(plan)).toEqual([
			"assets/g-1/old-a.png",
			"assets/g-1/old-b.png",
			"motion/g-1/old.webm",
			"icons/g-1/old.png",
			"motion/g-1/old.webm.ae.mov",
		]);
		expect(plan.profile.action).toBe("merge");
		expect(plan.profile.body).toMatchObject({
			mechanic: "5x3, 10 lines",
			features: ["free spins", "a wild that collects"],
			max_win_x: 5000,
			description: "A test slot.",
		});
		expect(pkg.formatPlan(plan)).toMatch(/replaces {5}2 assets/);

		// Run the SQL the way --apply does: stage, then one commit.
		const sql = pkg.planSql(plan, now);
		const exec = (statements: string[]) =>
			db.batch(statements.map((s) => db.prepare(s)));
		await exec(sql.stage);
		const staged = await db
			.prepare("SELECT COUNT(*) AS n FROM storage_orphans")
			.first<number>("n");
		expect(staged).toBe(pkg.newKeys(plan).length);
		await exec(sql.commit);

		const rows = await db
			.prepare(
				"SELECT id, package_path, download_only FROM assets WHERE game_id = ? ORDER BY id",
			)
			.bind(gameId)
			.all<{ id: string; package_path: string | null; download_only: number }>();
		expect(rows.results.map((r) => r.id)).toEqual([
			...plan.assets.map((a: { id: string }) => a.id),
			"old-picked",
		].sort());
		const orphans = await db
			.prepare("SELECT object_key FROM storage_orphans ORDER BY object_key")
			.all<{ object_key: string }>();
		expect(orphans.results.map((o) => o.object_key)).toEqual(
			[...pkg.oldKeys(plan)].sort(),
		);
		const descriptionsLeft = await db
			.prepare("SELECT asset_id FROM asset_descriptions ORDER BY asset_id")
			.all<{ asset_id: string }>();
		expect(descriptionsLeft.results.map((d) => d.asset_id)).toEqual([
			logo.id,
			"old-picked",
		]);
		const game = await db
			.prepare("SELECT icon_key, logo_key FROM games WHERE id = ?")
			.bind(gameId)
			.first<{ icon_key: string; logo_key: string }>();
		expect(game?.icon_key).toMatch(/^icons\/g-1\/import-[0-9a-f]{12}-thumb\.webp$/);
		expect(game?.logo_key).toMatch(/^icons\/g-1\/import-[0-9a-f]{12}-logo\.webp$/);

		// The cron rebuilds the manifest that still names the old files.
		const rebuilt = await rebuildStaleManifests(db);
		expect(rebuilt).toEqual([{ gameId, ok: true }]);
		const manifest = await db
			.prepare(
				"SELECT body FROM game_manifests WHERE game_id = ? AND status = 'approved'",
			)
			.bind(gameId)
			.first<string>("body");
		const body = JSON.parse(manifest ?? "{}");
		expect(body.assets.map((a: { assetId: string }) => a.assetId).sort()).toEqual(
			[logo.id, "old-picked"].sort(),
		);
		expect(body.game.mechanic).toBe("5x3, 10 lines");
		expect(await rebuildStaleManifests(db)).toEqual([]);

		// The game page hides sources; Download all keeps the package folders.
		const detail = await getGameDetail(db, "test-game");
		const shown = detail?.assets.filter((a) => !a.downloadOnly).map((a) => a.filename);
		expect(shown?.sort()).toEqual(
			["hero.gif", "icon.png", "logo.png", "old-picked.png", "wild.png"].sort(),
		);
		expect(
			detail?.motionFiles.map((m) => [m.filename, m.downloadOnly]),
		).toEqual([
			["win-01.mp4", false],
			["recording.mp4", true],
		]);
		expect(detail?.download).toMatchObject({ files: 11, downloadOnly: 5 });
		const download = await getGameDownload(db, gameId);
		expect(download?.files.map((f) => f.path).sort()).toEqual(
			[
				"characters/hero.gif",
				"characters/wolf-tail.frames/000.png",
				"characters/wolf-tail.frames/001.png",
				"gameplay/portrait/win-01.mp4",
				"logo/icon.png",
				"logo/logo.png",
				"slot/symbols/old-picked.png",
				"slot/symbols/wild.png",
				"sources/game-guide.pdf",
				"sources/key-art-layered.psd",
				"sources/recording.mp4",
			].sort(),
		);
	});

	it("creates a game it doesn't know, unless one looks like it", async () => {
		const db = createTestD1();
		await seed(db);
		const scan = { ...(await pkg.scanPackage(dir)), slug: "brand-new" };
		scan.facts = { ...scan.facts, slug: "brand-new", name: "Brand New" };
		const plan = pkg.planPackage(
			scan,
			pkg.prodState(await prodOf(db, ["brand-new"]), "brand-new"),
			{ editor, newId: ids() },
		);
		expect(plan.problems).toEqual([]);
		expect(plan.game).toMatchObject({ create: true, name: "Brand New" });
		expect(plan.provider).toMatchObject({ id: "p-1", create: false });
		expect(plan.replace.assets).toEqual([]);
		expect(plan.profile.action).toBe("none");
		const sql = pkg.planSql(plan, now);
		await db.batch([...sql.stage, ...sql.commit].map((s) => db.prepare(s)));
		const game = await db
			.prepare("SELECT name, provider_id, icon_key FROM games WHERE slug = 'brand-new'")
			.first<{ name: string; provider_id: string; icon_key: string }>();
		expect(game).toMatchObject({ name: "Brand New", provider_id: "p-1" });
		expect(game?.icon_key).toMatch(/-thumb\.webp$/);

		const near = pkg.planPackage(
			{ ...scan, slug: "test" },
			pkg.prodState(await prodOf(db, ["test"]), "test"),
			{ editor },
		);
		expect(near.problems.join()).toMatch(/test-game looks like it/);
	});
});

describe("game package import: facts, origins, provider and built slot (2026-10-25)", () => {
	let pkgDir: string;
	let lab: string;

	beforeAll(async () => {
		const base = mkdtempSync(join(tmpdir(), "packages-2-"));
		pkgDir = join(base, "other-studio", "test-game");
		put(
			pkgDir,
			"game.txt",
			[
				"name: Test Game",
				"slug: test-game",
				"provider: Other Studio (distributed by Test Provider)",
				"category: slot",
				"grid: 5x3",
				"pays: 10 lines",
				"features: free spins",
				"max_win: 2000x",
				"characters:    # names, or \"none\"",
				"paytable: high-crown.png > low-a.png | specials: wild.png",
				"pixi_notes: Reels spin left to right.",
				"mechanic_class: reel-spin",
			].join("\n"),
		);
		put(
			pkgDir,
			"intake.json",
			JSON.stringify({
				generated: [{ file: "slot/symbols/special-coin.png" }],
				extracted: [{ from: "sources/a.psb", to: "characters/hero-cut.png" }],
			}),
		);
		put(pkgDir, "slot/symbols/special-coin.png", await png(16, 16));
		put(pkgDir, "slot/symbols/wild.png", await png(16, 16));
		put(pkgDir, "characters/hero-cut.png", await png(16, 32));
		put(
			pkgDir,
			"gameplay/reference/reels.jpg",
			await sharp({
				create: { width: 32, height: 18, channels: 3, background: "#123456" },
			})
				.jpeg()
				.toBuffer(),
		);

		lab = join(base, "slot-studio-pixi");
		put(
			lab,
			"data/roster.json",
			JSON.stringify({
				games: [
					{
						slug: "test-game",
						included: true,
						mechanic_class: "reel-spin",
						closeness: "good",
						default_method: "pixi",
						confidence: "high",
						method_reason: "Renders close to the real game.",
					},
					{
						slug: "crash-game",
						included: false,
						reason: "crash-instant: not a spinning slot",
						mechanic_class: "crash-instant",
						default_method: "ai",
						confidence: "high",
						method_reason: "AI from its clips.",
					},
					{ slug: "live-game", included: false, default_method: null },
				],
			}),
		);
		put(
			lab,
			"data/catalog.json",
			JSON.stringify({
				"test-game": {
					slug: "test-game",
					dir: "other-studio/test-game",
					symbols: [
						{ id: "wild.png", src: "other-studio/test-game/slot/symbols/wild.png" },
						{ id: "low-9.png", src: "light-wonder/sibling-game/slot/symbols/low-9.png" },
					],
				},
			}),
		);
		put(lab, "specs/test-game.default.json", JSON.stringify({ version: 3, seed: 1 }));
		put(
			lab,
			"data/looks/test-game.json",
			JSON.stringify({ look: { title: { font: "titan" } }, tiers: ["Big Win"], stills: ["x"] }),
		);
		put(lab, "data/anim/test-game/characters_hero.gif.0.webp", "RIFF0000WEBP");
		put(lab, "data/anim/test-game/characters_hero.gif.json", "{\"frames\":[]}");
	});

	async function planned(db: D1Database, slot = true) {
		const scan = await pkg.scanPackage(pkgDir);
		const state = pkg.prodState(
			await (async () => {
				const out = [];
				for (const sql of pkg.prodQueries(["test-game"], { slotTables: true }))
					out.push((await db.prepare(sql).all()).results);
				return out;
			})(),
			"test-game",
		);
		return pkg.planPackage(scan, state, {
			editor,
			newId: ids(),
			slot: slot ? await pkg.readSlotLab(lab, "test-game") : null,
			batchSlugs: ["test-game"],
			// This package is about facts, origins and the provider; its few
			// undescribed images replace the seeded library's symbols on purpose.
			allowLoss: true,
		});
	}

	const run = (db: D1Database, statements: string[]) =>
		db.batch(statements.map((s) => db.prepare(s)));

	it("writes facts, flags, the corrected provider and the built slot", async () => {
		const db = createTestD1();
		await seed(db);
		const plan = await planned(db);
		expect(plan.problems).toEqual([]);
		expect(plan.providerChange).toEqual({ from: "Test Provider", to: "Other Studio" });
		expect(plan.provider).toMatchObject({ create: true, name: "Other Studio", slug: "other-studio" });
		expect(plan.facts).toMatchObject({ paytable: "high-crown.png > low-a.png | specials: wild.png", mechanic_class: "reel-spin" });
		// A template hint is not a fact.
		expect(plan.facts.characters).toBeUndefined();
		const origins = Object.fromEntries(
			plan.assets.map((a: { path: string; origin: string | null; label: string }) => [a.path, [a.origin, a.label]]),
		);
		expect(origins).toEqual({
			"characters/hero-cut.png": ["extracted", "hero-cut"],
			"gameplay/reference/reels.jpg": ["reference", "Reference: reels"],
			"slot/symbols/special-coin.png": ["generated", "special-coin"],
			"slot/symbols/wild.png": [null, "wild"],
		});
		expect(plan.profile.body).toMatchObject({ max_win_x: 2000, paytable: "high-crown.png > low-a.png | specials: wild.png" });
		expect(plan.slot.setup).toMatchObject({ defaultMethod: "built", confidence: "high", builtAvailable: true, mechanic: "reel-spin", closeness: "good" });
		expect(plan.slot.setup.look).toEqual({
			look: { title: { font: "titan" } },
			tiers: ["Big Win"],
			observed: "",
			refs: [],
			colors: null,
			coinsFx: null,
			timing: null,
		});
		expect(plan.slot.files.map((f: { path: string }) => f.path)).toEqual([
			"characters_hero.gif.0.webp",
			"characters_hero.gif.json",
		]);
		expect(plan.slot.borrows).toEqual(["sibling-game"]);
		expect(plan.warnings.join("\n")).toMatch(/borrows art from sibling-game, not in Bedlam yet/);
		expect(pkg.formatPlan(plan)).toMatch(/default Built from game art \(high\)/);

		const sql = pkg.planSql(plan, now);
		await run(db, sql.stage);
		await run(db, sql.commit);
		const game = await db
			.prepare("SELECT p.name FROM games g JOIN providers p ON p.id = g.provider_id WHERE g.id = ?")
			.bind(gameId)
			.first<string>("name");
		expect(game).toBe("Other Studio");
		const facts = await db.prepare("SELECT body FROM game_facts WHERE game_id = ?").bind(gameId).first<string>("body");
		expect(JSON.parse(facts ?? "{}").pixi_notes).toBe("Reels spin left to right.");
		const setup = await db
			.prepare("SELECT default_method, built_available, catalog, default_spec FROM game_slot_setups WHERE game_id = ?")
			.bind(gameId)
			.first<{ default_method: string; built_available: number; catalog: string; default_spec: string }>();
		expect(setup).toMatchObject({ default_method: "built", built_available: 1 });
		expect(JSON.parse(setup?.catalog ?? "{}").dir).toBe("other-studio/test-game");
		const files = await db.prepare("SELECT path FROM game_slot_files WHERE game_id = ? ORDER BY path").bind(gameId).all<{ path: string }>();
		expect(files.results.map((f) => f.path)).toEqual(["characters_hero.gif.0.webp", "characters_hero.gif.json"]);
		const origin = await db.prepare("SELECT origin FROM assets WHERE package_path = 'slot/symbols/special-coin.png'").first<string>("origin");
		expect(origin).toBe("generated");

		// The game page: the reference still in its own section, the stand-in marked.
		const detail = await getGameDetail(db, "test-game");
		const byFile = Object.fromEntries((detail?.assets ?? []).map((a) => [a.filename, a]));
		expect(byFile["reels.jpg"]).toMatchObject({ group: "references", origin: "reference" });
		expect(byFile["special-coin.png"]).toMatchObject({ origin: "generated" });

		// Importing again: unchanged atlases stay, nothing to upload twice.
		const again = await planned(db);
		expect(again.providerChange).toBeNull();
		expect(again.slot.files).toEqual([]);
		expect(again.slot.keep).toHaveLength(2);
		expect(again.slot.retire).toEqual([]);
		expect(again.slot.update).toBe(true);
	});

	it("doesn't describe gameplay references, and finds games that need a profile", async () => {
		const db = createTestD1();
		await seed(db);
		const plan = await planned(db);
		const sql = pkg.planSql(plan, now);
		await run(db, [...sql.stage, ...sql.commit]);
		const backfill = await backfillStatus(db);
		const game = backfill.find((g) => g.id === gameId);
		// Three new images to describe; the reference still isn't one of them.
		expect(game).toMatchObject({ assets: 3, described: 0 });
		expect(await getGameFacts(db, gameId)).toMatchObject({ grid: "5x3" });
		expect(await gamesMissingProfile(db, 5)).toEqual([]); // it has a profile
		await db.prepare("DELETE FROM game_profiles WHERE game_id = ?").bind(gameId).run();
		// No profile, but nothing described yet: the profile writer needs images.
		expect(await gamesMissingProfile(db, 5)).toEqual([]);
		const wild = plan.assets.find((a: { path: string }) => a.path === "slot/symbols/wild.png");
		await db
			.prepare(
				"INSERT INTO asset_descriptions (asset_id, game_id, body, source, created_at, updated_at, updated_by) VALUES (?, ?, ?, 'ai', ?, ?, ?)",
			)
			.bind(wild.id, gameId, JSON.stringify(describedAs("symbol", "wild")), now, now, editor)
			.run();
		expect(await gamesMissingProfile(db, 5)).toEqual([gameId]);
	});

	it("plans AI-only and live games without a built slot", async () => {
		const warnings: string[] = [];
		const prod = { allSlugs: [], slotFiles: [{ object_key: "slot/g/anim/x.webp" }] };
		const game = { id: "g" };
		const crash = pkg.planSlot(await pkg.readSlotLab(lab, "crash-game"), { game, category: "slot", prod, slug: "crash-game", newId: ids(), warnings });
		expect(crash.setup).toMatchObject({ defaultMethod: "ai", builtAvailable: false, reason: "crash-instant: not a spinning slot", catalog: null });
		expect(crash.files).toEqual([]);
		expect(crash.retire).toEqual(["slot/g/anim/x.webp"]);
		const live = pkg.planSlot(await pkg.readSlotLab(lab, "live-game"), { game, category: "live", prod, slug: "live-game", newId: ids(), warnings });
		expect(live.setup).toBeNull();
	});

	it("lets a market-list game that game.txt confirms as new sit next to a similar slug", async () => {
		const db = createTestD1();
		await seed(db);
		const scan = { ...(await pkg.scanPackage(pkgDir)), slug: "test-game-classic" };
		scan.facts = { ...scan.facts, slug: "test-game-classic", market_lists: "Not in Bedlam production yet (October market lists: Romania (slot 17))." };
		const plan = pkg.planPackage(scan, pkg.prodState(await prodOf(db, ["test-game-classic"]), "test-game-classic"), { editor, newId: ids() });
		expect(plan.problems).toEqual([]);
		expect(plan.warnings.join()).toMatch(/a new game next to test-game/);
	});
});

describe("game package import: sibling games", () => {
	it("doesn't block a new game next to a sibling that has its own package", async () => {
		const db = createTestD1();
		await seed(db);
		const scan = { ...(await pkg.scanPackage(dir)), slug: "test" };
		scan.facts = { ...scan.facts, slug: "test", market_lists: undefined };
		const state = pkg.prodState(await prodOf(db, ["test"]), "test");
		// test-game is in Bedlam and looks like it, but it is a curated package too.
		const plan = pkg.planPackage(scan, state, { editor, newId: ids(), packageSlugs: ["test", "test-game"] });
		expect(plan.problems).toEqual([]);
		const blocked = pkg.planPackage(scan, state, { editor, newId: ids(), packageSlugs: ["test"] });
		expect(blocked.problems.join()).toMatch(/test-game looks like it/);
	});
});

describe("game package import: never lose art silently (2026-10-26)", () => {
	it("blocks a package that would delete a kind of art it doesn't bring back", async () => {
		const db = createTestD1();
		await seed(db);
		const scan = await pkg.scanPackage(dir);
		const state = pkg.prodState(await prodOf(db, ["test-game"]), "test-game");
		// No descriptions: the package brings no described art, and the
		// library's described symbols (old-a, old-picked) would go.
		const blocked = pkg.planPackage(scan, state, { editor, newId: ids() });
		expect(blocked.problems.join()).toMatch(/symbol art isn't in the package: replacing would delete it/);
		const allowed = pkg.planPackage(scan, state, { editor, newId: ids(), allowLoss: true });
		expect(allowed.problems).toEqual([]);
		expect(allowed.warnings.join()).toMatch(/allowed with --allow-loss/);
		// A campaign keeping one symbol keeps the kind in the library.
		state.refs.assetIds.add("old-picked");
		expect(pkg.planPackage(scan, state, { editor, newId: ids() }).problems).toEqual([]);
	});

	it("blocks a package with no images over a library that has some", async () => {
		const db = createTestD1();
		await seed(db);
		const scan = await pkg.scanPackage(dir);
		const videosOnly = { ...scan, files: scan.files.filter((f: { use: { use: string } }) => f.use.use !== "asset") };
		const state = pkg.prodState(await prodOf(db, ["test-game"]), "test-game");
		state.refs.assetIds.add("old-picked");
		const plan = pkg.planPackage(videosOnly, state, { editor, newId: ids() });
		expect(plan.problems.join()).toMatch(/the package has no images, and the library's 2 would go/);
	});
});

describe("game package import: kept files", () => {
	it("doesn't upload again a file a campaign keeps; the kept row takes its package path", async () => {
		const db = createTestD1();
		await seed(db);
		const scan = await pkg.scanPackage(dir);
		const state = pkg.prodState(await prodOf(db, ["test-game"]), "test-game");
		// The campaign's take is made from this video, the same file the package has.
		const video = scan.files.find((f: { path: string }) => f.path === "gameplay/portrait/win-01.mp4");
		state.motion[0] = { ...state.motion[0], original_filename: "win-01.mp4", byte_size: video.bytes };
		state.refs.motionIds.add(state.motion[0].id);
		const plan = pkg.planPackage(scan, state, { editor, newId: ids(), allowLoss: true });
		expect(plan.motion.map((m: { path: string }) => m.path)).toEqual(["sources/recording.mp4"]);
		expect(plan.adopt).toEqual([{ table: "motion_files", id: "old-m", path: "gameplay/portrait/win-01.mp4", downloadOnly: false }]);
		const sql = pkg.planSql(plan, now);
		await db.batch([...sql.stage, ...sql.commit].map((s) => db.prepare(s)));
		const row = await db.prepare("SELECT package_path FROM motion_files WHERE id = 'old-m'").first<string>("package_path");
		expect(row).toBe("gameplay/portrait/win-01.mp4");
	});
});
