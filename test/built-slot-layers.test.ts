import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtLayerStatus, requestBuiltLayers } from "#/server/db/built-slot-layers.server";
import { createTestD1 } from "./d1";

const now = "2026-10-25T00:00:00.000Z";
const by = "owner@example.com";
const fixture = JSON.parse(
	readFileSync(
		join(import.meta.dirname, "..", "src", "render", "built-slot", "fixtures", "20-super-hot.json"),
		"utf8",
	),
) as { catalog: { dir: string; symbols: { src: string }[] }; spec: Record<string, unknown> };

async function seed(db: D1Database, { built = true } = {}) {
	const run = (sql: string, ...v: unknown[]) => db.prepare(sql).bind(...v);
	const [provider, slug] = fixture.catalog.dir.split("/");
	const symbol = fixture.catalog.symbols[0].src.split("/").slice(2).join("/");
	await db.batch([
		run("INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES ('p', ?, 'Amusnet', 'amusnet', ?, ?, ?)", provider, now, now, by),
		run("INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by) VALUES ('g', ?, '20 Super Hot', 'p', ?, ?, ?)", slug, now, now, by),
		run("INSERT INTO brands (id, name, normalized_name, created_at, updated_at, updated_by) VALUES ('b', 'Betinia', 'betinia', ?, ?, ?)", now, now, by),
		run("INSERT INTO markets (id, code, name, created_at, updated_at, updated_by) VALUES ('m', 'dk', 'Denmark', ?, ?, ?)", now, now, by),
		run("INSERT INTO campaigns (id, game_id, brand_id, market_id, channel, win_amount, created_at, updated_at, updated_by) VALUES ('c', 'g', 'b', 'm', 'osmm', 1000, ?, ?, ?)", now, now, by),
		run(
			`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename, mime_type, byte_size, inline_preview, display_order, created_at, updated_at, updated_by, package_path)
			VALUES ('a1', 'g', 'assets', 'Seven', 'assets/g/a1.png', 'a1.png', 'image/png', 10, 1, 1, ?, ?, ?, ?)`,
			now, now, by, symbol,
		),
		run(
			`INSERT INTO game_slot_setups (game_id, default_method, confidence, method_reason, built_available, mechanic_class, closeness, catalog, default_spec, look, created_at, updated_at, updated_by)
			VALUES ('g', ?, 'medium', ?, ?, 'reel-spin', 'ok', ?, ?, NULL, ?, ?, ?)`,
			built ? "built" : "ai",
			built ? "close enough" : "no real symbol set",
			built ? 1 : 0,
			built ? JSON.stringify(fixture.catalog) : null,
			built ? JSON.stringify(fixture.spec) : null,
			now, now, by,
		),
	]);
}

/** R2 with two stored clips of the same bytes (same ETag and size). */
const media = {
	head: async (key: string) => (key === "k" || key === "k2" ? { etag: "e1", size: 7 } : null),
} as unknown as R2Bucket;

describe("the built slot's layer clips", () => {
	it("queues one clip per layer from the stored spec, reuses identical ones and starts the renderer", async () => {
		const db = createTestD1();
		await seed(db);
		const started: string[] = [];
		const renderer = { start: async (id: string) => void started.push(id) };
		const req = { formatId: "reels" as const, stage: [100, 500, 880, 700] as [number, number, number, number], layer: "slot-reels" as const, crop: [80, 480, 920, 760] as [number, number, number, number] };
		const first = await requestBuiltLayers(db, media, renderer, { campaignId: "c", version: "osmm", layers: [req, { ...req, layer: "win-title", crop: [200, 200, 600, 300] }] }, by);
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		expect(first.value.map((c) => [c.layer, c.status])).toEqual([["slot-reels", "queued"], ["win-title", "queued"]]);
		expect(started).toEqual(["c"]);
		const row = await db.prepare("SELECT spec FROM built_slot_layers WHERE id = ?").bind(first.value[0].id).first<string>("spec");
		const spec = JSON.parse(row ?? "{}");
		expect(spec).toMatchObject({ kind: "built-layer", formatId: "reels", props: { layer: "slot-reels", crop: [80, 480, 920, 760], transparent: true, format: "9:16" } });
		expect(Object.keys(spec.files)).toHaveLength(1);
		// Same inputs: the queued clip is reused, nothing new starts.
		const again = await requestBuiltLayers(db, media, renderer, { campaignId: "c", version: "osmm", layers: [req] }, by);
		expect(again.ok && again.value[0].id).toBe(first.value[0].id);
		expect(started).toEqual(["c"]);
		// A crop outside the frame is dropped.
		const outside = await requestBuiltLayers(db, media, renderer, { campaignId: "c", version: "osmm", layers: [{ ...req, crop: [0, 0, 5000, 10] }] }, by);
		expect(outside.ok && outside.value).toEqual([]);
		await db.prepare("UPDATE built_slot_layers SET status = 'done', object_key = 'k' WHERE id = ?").bind(first.value[0].id).run();
		await db.prepare("UPDATE built_slot_layers SET status = 'done', object_key = 'k2' WHERE id = ?").bind(first.value[1].id).run();
		const status = await builtLayerStatus(db, media, "c", [first.value[0].id, first.value[1].id]);
		expect(status.sort((a, b) => (a.id === first.value[0].id ? -1 : b.id === first.value[0].id ? 1 : 0))).toEqual([
			{ id: first.value[0].id, status: "done", url: `/media/built-layers/${first.value[0].id}`, error: null, digest: "e1:7" },
			{ id: first.value[1].id, status: "done", url: `/media/built-layers/${first.value[1].id}`, error: null, digest: "e1:7" },
		]);
		// A finished clip reused from the cache comes back with its digest.
		const cached = await requestBuiltLayers(db, media, renderer, { campaignId: "c", version: "osmm", layers: [req] }, by);
		expect(cached.ok && cached.value[0]).toMatchObject({ status: "done", digest: "e1:7" });
	});

	it("renders the slot alone in its own framing, its background opaque, only in slot mode", async () => {
		const db = createTestD1();
		await seed(db);
		const renderer = { start: async () => {} };
		const full: [number, number, number, number] = [0, 0, 1080, 1920];
		const layers = [
			{ formatId: "reels" as const, stage: null, layer: "bg-art" as const, crop: full },
			{ formatId: "reels" as const, stage: null, layer: "slot-reels" as const, crop: [80, 480, 920, 760] as [number, number, number, number] },
		];
		const slot = await requestBuiltLayers(db, media, renderer, { campaignId: "c", version: "osmm", mode: "slot", layers }, by);
		expect(slot.ok && slot.value.map((c) => c.layer)).toEqual(["bg-art", "slot-reels"]);
		if (!slot.ok) return;
		const props = async (id: string) =>
			JSON.parse((await db.prepare("SELECT spec FROM built_slot_layers WHERE id = ?").bind(id).first<string>("spec")) ?? "{}").props;
		expect(await props(slot.value[0].id)).toMatchObject({ layer: "bg-art", stage: null, transparent: false });
		expect(await props(slot.value[1].id)).toMatchObject({ layer: "slot-reels", stage: null, transparent: true });
		// The campaign's export never takes a slot without its ad box, nor the background.
		const campaign = await requestBuiltLayers(db, media, renderer, { campaignId: "c", version: "osmm", layers }, by);
		expect(campaign.ok && campaign.value).toEqual([]);
		const boxed = await requestBuiltLayers(db, media, renderer, { campaignId: "c", version: "osmm", mode: "slot", layers: [{ ...layers[1], stage: [100, 500, 880, 700] }] }, by);
		expect(boxed.ok && boxed.value).toEqual([]);
	});

	it("refuses when the campaign doesn't use the built slot", async () => {
		const db = createTestD1();
		await seed(db, { built: false });
		const result = await requestBuiltLayers(db, media, { start: async () => {} }, { campaignId: "c", version: "osmm", layers: [] }, by);
		expect(result).toMatchObject({ ok: false, code: "validation" });
	});
});
