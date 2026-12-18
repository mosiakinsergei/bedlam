import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM script module without type declarations.
import { buildImport } from "../scripts/lib/games-csv.mjs";
// @ts-expect-error -- plain ESM script module without type declarations.
import { ICON_SIZES, planIcons, renderSquare } from "../scripts/lib/game-icons.mjs";

const root = join(import.meta.dirname, "..");

async function solid(width: number, height: number) {
	return sharp({ create: { width, height, channels: 3, background: "#ff0000" } }).png().toBuffer();
}

/** Bounding box of pixels with any opacity. */
async function opaqueBox(buffer: Buffer) {
	const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	let minX = info.width, minY = info.height, maxX = -1, maxY = -1;
	for (let y = 0; y < info.height; y++) {
		for (let x = 0; x < info.width; x++) {
			if (data[(y * info.width + x) * 4 + 3] > 0) {
				minX = Math.min(minX, x); maxX = Math.max(maxX, x);
				minY = Math.min(minY, y); maxY = Math.max(maxY, y);
			}
		}
	}
	return { width: info.width, height: info.height, box: { minX, minY, maxX, maxY } };
}

describe("renderSquare", () => {
	it("fits a wide image inside the square without cropping (object-fit: contain)", async () => {
		const out = await renderSquare(await solid(400, 100), 64, "png");
		const { width, height, box } = await opaqueBox(out);
		expect([width, height]).toEqual([64, 64]);
		// Full width is used; height is 1/4 of the square, centred, rest transparent.
		expect(box.minX).toBe(0);
		expect(box.maxX).toBe(63);
		expect(box.maxY - box.minY + 1).toBeGreaterThanOrEqual(15);
		expect(box.maxY - box.minY + 1).toBeLessThanOrEqual(17);
		expect(box.minY).toBeGreaterThan(20);
	});

	it("fits a tall image the same way", async () => {
		const out = await renderSquare(await solid(100, 300), 30, "webp");
		const meta = await sharp(out).metadata();
		expect([meta.width, meta.height, meta.format, meta.hasAlpha]).toEqual([30, 30, "webp", true]);
		const { box } = await opaqueBox(out);
		expect(box.minY).toBe(0);
		expect(box.maxY).toBe(29);
		expect(box.maxX - box.minX + 1).toBeLessThanOrEqual(12);
	});

	it("does not upscale-crop a square image", async () => {
		const { box } = await opaqueBox(await renderSquare(await solid(50, 50), 32, "png"));
		expect(box).toEqual({ minX: 0, minY: 0, maxX: 31, maxY: 31 });
	});
});

describe("planIcons", () => {
	const manifest = JSON.parse(readFileSync(join(root, "games-lists/images/verified/manifest.json"), "utf8"));
	const games = buildImport(readFileSync(join(root, "games-lists/master-games-by-market.csv"), "utf8")).games;

	it("maps every verified image to an imported game slug", () => {
		const plan = planIcons(manifest, games);
		expect(plan.unmatched).toEqual([]);
		expect(plan.items).toHaveLength(manifest.length);
		const slugs = new Set(games.map((g: { slug: string }) => g.slug));
		for (const item of plan.items) expect(slugs.has(item.slug)).toBe(true);
		expect(new Set(plan.items.map((i: { slug: string }) => i.slug)).size).toBe(plan.items.length);
	});

	it("exposes the generated sizes", () => {
		expect(ICON_SIZES).toEqual({ logo: 384, thumb: 128 });
	});
});

describe("planIconImport", () => {
	// @ts-expect-error -- plain ESM script module without type declarations.
	const load = () => import("../scripts/lib/game-icons.mjs");
	const item = (slug: string, t = "a".repeat(64), l = "b".repeat(64)) => ({
		slug,
		logo: { file: `${slug}/logo.webp`, sha256: l },
		thumb: { file: `${slug}/thumb.webp`, sha256: t },
	});

	it("uploads new renders with content-addressed keys and links them", async () => {
		const { planIconImport } = await load();
		const plan = planIconImport([item("gates")], [{ id: "g1", slug: "gates", icon_key: null, logo_key: null }]);
		expect(plan.uploads.map((u: { key: string }) => u.key)).toEqual([
			"icons/g1/import-aaaaaaaaaaaa-thumb.webp",
			"icons/g1/import-bbbbbbbbbbbb-logo.webp",
		]);
		expect(plan.sql.join("\n")).toMatch(/UPDATE games SET icon_key = 'icons\/g1\/import-aaaaaaaaaaaa-thumb\.webp'/);
		expect(plan.linked).toEqual(["gates"]);
	});

	it("keeps admin-uploaded thumbnails and skips unchanged imports", async () => {
		const { planIconImport } = await load();
		const plan = planIconImport(
			[item("admin"), item("same"), item("missing")],
			[
				{ id: "g1", slug: "admin", icon_key: "icons/g1/0c1d.png", logo_key: null },
				{ id: "g2", slug: "same", icon_key: "icons/g2/import-aaaaaaaaaaaa-thumb.webp", logo_key: "icons/g2/import-bbbbbbbbbbbb-logo.webp" },
			],
		);
		expect(plan.keptAdmin).toEqual(["admin"]);
		expect(plan.unchanged).toEqual(["same"]);
		expect(plan.missingGames).toEqual(["missing"]);
		expect(plan.uploads).toEqual([]);
	});

	it("replacing an older import registers the old objects for cleanup", async () => {
		const { planIconImport } = await load();
		const plan = planIconImport(
			[item("gates", "c".repeat(64), "d".repeat(64))],
			[{ id: "g1", slug: "gates", icon_key: "icons/g1/import-aaaaaaaaaaaa-thumb.webp", logo_key: "icons/g1/import-bbbbbbbbbbbb-logo.webp" }],
		);
		const sql = plan.sql.join("\n");
		expect(sql).toContain("INSERT OR IGNORE INTO storage_orphans");
		expect(sql).toContain("icons/g1/import-aaaaaaaaaaaa-thumb.webp");
		// The UPDATE is guarded so a concurrent admin upload is never overwritten.
		expect(sql).toMatch(/WHERE id = 'g1' AND \(icon_key IS NULL OR icon_key LIKE 'icons\/%\/import-%'\)/);
	});
});
