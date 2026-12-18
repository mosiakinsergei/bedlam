import { describe, expect, it } from "vitest";
import { getGameSlot, getSlotFile } from "#/server/db/slot-studio.server";
import { createTestD1 } from "./d1";

const now = "2026-10-25T00:00:00.000Z";
const by = "owner@example.com";

async function seed(db: D1Database) {
	const run = (sql: string, ...v: unknown[]) => db.prepare(sql).bind(...v);
	const game = (id: string, slug: string) =>
		run("INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by) VALUES (?, ?, ?, 'p', ?, ?, ?)", id, slug, slug, now, now, by);
	const asset = (id: string, gameId: string, path: string) =>
		run(
			`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename, mime_type, byte_size, inline_preview, display_order, created_at, updated_at, updated_by, package_path)
			VALUES (?, ?, 'assets', ?, ?, ?, 'image/png', 1, 1, 1, ?, ?, ?, ?)`,
			id, gameId, id, `assets/${gameId}/${id}.png`, `${id}.png`, now, now, by, path,
		);
	const catalog = {
		slug: "wolf",
		dir: "blueprint/wolf",
		symbols: [
			{ id: "wild.png", src: "blueprint/wolf/slot/symbols/wild.png" },
			{ id: "low-9.png", src: "blueprint/sibling/slot/symbols/low-9.png" },
			{ id: "gone.png", src: "blueprint/wolf/slot/symbols/gone.png" },
		],
		characters: [],
		backgrounds: [{ id: "bg.jpg", src: "blueprint/wolf/backgrounds/bg.jpg" }],
		frame: { src: "blueprint/wolf/slot/frame.png" },
		animated: [{ id: "slot/symbols-animated/wild.gif", kind: "symbol", base: "data/anim/wolf", sheets: ["wild.gif.0.webp"] }],
	};
	await db.batch([
		run("INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES ('p', 'blueprint', 'Blueprint', 'blueprint', ?, ?, ?)", now, now, by),
		game("g-wolf", "wolf"),
		game("g-sib", "sibling"),
		game("g-crash", "crash"),
		asset("a-wild", "g-wolf", "slot/symbols/wild.png"),
		asset("a-bg", "g-wolf", "backgrounds/bg.jpg"),
		asset("a-frame", "g-wolf", "slot/frame.png"),
		asset("a-nine", "g-sib", "slot/symbols/low-9.png"),
		run(
			`INSERT INTO game_slot_setups (game_id, default_method, confidence, method_reason, built_available, mechanic_class, closeness, catalog, default_spec, look, created_at, updated_at, updated_by)
			VALUES ('g-wolf', 'built', 'medium', 'close enough', 1, 'hold-and-win', 'ok', ?, '{"version":3}', ?, ?, ?, ?)`,
			JSON.stringify(catalog), JSON.stringify({ look: { title: { font: "titan" } }, tiers: ["BIG WIN"] }), now, now, by,
		),
		run(
			`INSERT INTO game_slot_setups (game_id, default_method, confidence, method_reason, built_available, created_at, updated_at, updated_by)
			VALUES ('g-crash', 'ai', 'high', 'crash-instant: not a spinning slot', 0, ?, ?, ?)`,
			now, now, by,
		),
		run("INSERT INTO game_slot_files (object_key, game_id, path, mime_type, byte_size, created_at) VALUES ('slot/g-wolf/anim/abc-wild.gif.0.webp', 'g-wolf', 'wild.gif.0.webp', 'image/webp', 9, ?)", now),
	]);
}

describe("a game's built slot from production data", () => {
	it("resolves the catalog's files by package path, siblings included", async () => {
		const db = createTestD1();
		await seed(db);
		const slot = await getGameSlot(db, "g-wolf");
		expect(slot?.setup).toEqual({ defaultMethod: "built", confidence: "medium", reason: "close enough", builtAvailable: true, mechanic: "hold-and-win", closeness: "ok" });
		expect(slot?.built?.files).toEqual({
			"blueprint/wolf/slot/symbols/wild.png": "/media/a-wild?variant=original&v=1",
			"blueprint/sibling/slot/symbols/low-9.png": "/media/a-nine?variant=original&v=1",
			"blueprint/wolf/backgrounds/bg.jpg": "/media/a-bg?variant=original&v=1",
			"blueprint/wolf/slot/frame.png": "/media/a-frame?variant=original&v=1",
		});
		expect(slot?.built?.atlases).toEqual({
			"data/anim/wolf/wild.gif.0.webp": "/media/slot-files/g-wolf?path=wild.gif.0.webp",
		});
		expect(slot?.built?.catalog.look).toEqual({ title: { font: "titan" } });
		expect(await getSlotFile(db, "g-wolf", "wild.gif.0.webp")).toMatchObject({ mime_type: "image/webp" });
		expect(await getSlotFile(db, "g-wolf", "nope.webp")).toBeNull();
	});

	it("gives AI-only games their reason and no built slot, and games without a setup nothing", async () => {
		const db = createTestD1();
		await seed(db);
		const crash = await getGameSlot(db, "g-crash");
		expect(crash?.built).toBeNull();
		expect(crash?.setup).toMatchObject({ builtAvailable: false, reason: "crash-instant: not a spinning slot" });
		expect(await getGameSlot(db, "g-sib")).toBeNull();
	});
});
