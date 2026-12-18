import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getBuiltSlotState } from "#/server/db/campaign-built-slots.server";
import {
	createSlotBuild,
	deleteSlotBuild,
	getSlotBuildState,
	listSlotBuilds,
	requestSlotBuildLayers,
	requestSlotBuildVideo,
	saveSlotBuild,
	slotBuildGames,
	slotBuildRenderFile,
	slotBuildRenderStatus,
} from "#/server/db/slot-builds.server";
import { createTestBucket, createTestD1 } from "./d1";

const now = "2026-12-10T00:00:00.000Z";
const by = "designer@example.com";
const fixture = JSON.parse(
	readFileSync(
		join(import.meta.dirname, "..", "src", "render", "built-slot", "fixtures", "20-super-hot.json"),
		"utf8",
	),
) as { catalog: { dir: string; symbols: { src: string }[] }; spec: Record<string, unknown> };

async function seed(db: D1Database) {
	const run = (sql: string, ...v: unknown[]) => db.prepare(sql).bind(...v);
	const [provider, slug] = fixture.catalog.dir.split("/");
	const symbol = fixture.catalog.symbols[0].src.split("/").slice(2).join("/");
	await db.batch([
		run("INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES ('p', ?, 'Amusnet', 'amusnet', ?, ?, ?)", provider, now, now, by),
		run("INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by) VALUES ('g', ?, '20 Super Hot', 'p', ?, ?, ?)", slug, now, now, by),
		// A game the built slot can't draw.
		run("INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by) VALUES ('g2', 'other', 'Other', 'p', ?, ?, ?)", now, now, by),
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
			VALUES ('g', 'built', 'medium', 'close enough', 1, 'reel-spin', 'ok', ?, ?, NULL, ?, ?, ?)`,
			JSON.stringify(fixture.catalog), JSON.stringify(fixture.spec), now, now, by,
		),
		run(
			`INSERT INTO game_slot_setups (game_id, default_method, confidence, method_reason, built_available, mechanic_class, closeness, catalog, default_spec, look, created_at, updated_at, updated_by)
			VALUES ('g2', 'ai', 'low', 'no real symbol set', 0, NULL, NULL, NULL, NULL, NULL, ?, ?, ?)`,
			now, now, by,
		),
	]);
}

const media = {
	head: async (key: string) => (key === "k" ? { etag: "e1", size: 7 } : null),
} as unknown as R2Bucket;

async function build(db: D1Database) {
	const made = await createSlotBuild(db, "g", by);
	if (!made.ok) throw new Error(made.message);
	return made.value.id;
}

describe("the Slot builder tool's slots", () => {
	it("offers only games with a built slot and starts a slot from the game's default", async () => {
		const db = createTestD1();
		await seed(db);
		expect(await slotBuildGames(db)).toEqual(["g"]);
		expect(await createSlotBuild(db, "g2", by)).toMatchObject({ ok: false, code: "validation", message: "no real symbol set" });
		const id = await build(db);
		const state = await getSlotBuildState(db, id);
		expect(state).toMatchObject({ campaignId: null, gameId: "g", method: "built", win: null, game: { name: "20 Super Hot" } });
		expect(state?.built).toMatchObject({ approved: null, draftChanged: false, revision: 1, history: [], historyIndex: -1 });
		expect(state?.built?.spec).toEqual(state?.built?.defaultSpec);
		expect(await listSlotBuilds(db)).toMatchObject([{ id, edited: false, createdBy: by, game: { id: "g" } }]);
	});

	it("saves edits with history under a revision check, apart from any campaign's slot", async () => {
		const db = createTestD1();
		await seed(db);
		const id = await build(db);
		const start = (await getSlotBuildState(db, id))?.built;
		if (!start) throw new Error("no built slot");
		const spec = { ...start.spec, win: { ...start.spec.win, amount: 4321 } };
		const saved = await saveSlotBuild(db, { id, revision: 1, spec, entry: { kind: "edit", summary: "Amount 4321" } }, by);
		expect(saved).toMatchObject({ ok: true, value: { revision: 2 } });
		// The same revision again is someone else's change.
		expect(await saveSlotBuild(db, { id, revision: 1, spec, entry: { kind: "edit" } }, by)).toMatchObject({ ok: false, code: "conflict" });
		const after = (await getSlotBuildState(db, id))?.built;
		expect(after).toMatchObject({ revision: 2, historyIndex: 0, spec: { win: { amount: 4321 } } });
		expect(after?.history).toMatchObject([{ kind: "edit", by, summary: "Amount 4321" }]);
		// Back to the default is a move along the history, not a new step.
		await saveSlotBuild(db, { id, revision: 2, spec: start.defaultSpec, historyIndex: -1 }, by);
		expect((await getSlotBuildState(db, id))?.built).toMatchObject({ revision: 3, historyIndex: -1, history: [{ kind: "edit" }] });
		expect(await listSlotBuilds(db)).toMatchObject([{ id, edited: true }]);
		// A campaign of the same game keeps its own slot and its win.
		const campaign = await getBuiltSlotState(db, "c");
		expect(campaign?.built?.revision).toBeNull();
		expect(campaign?.built?.spec.win.amount).not.toBe(4321);
		expect(await db.prepare("SELECT win_amount FROM campaigns WHERE id = 'c'").first<number>("win_amount")).toBe(1000);
	});

	it("queues the MP4 from the stored slot and reuses it until the slot changes", async () => {
		const db = createTestD1();
		await seed(db);
		const id = await build(db);
		const started: string[] = [];
		const renderer = { start: async (owner: string) => void started.push(owner) };
		expect(await requestSlotBuildVideo(db, null, { id, format: "9:16" }, by)).toMatchObject({ ok: false, code: "upstream" });
		const first = await requestSlotBuildVideo(db, renderer, { id, format: "9:16" }, by);
		expect(first).toMatchObject({ ok: true, value: { status: "queued", url: null } });
		if (!first.ok) return;
		expect(started).toEqual([id]);
		const row = await db.prepare("SELECT kind, format_id, layer, spec FROM slot_build_renders WHERE id = ?").bind(first.value.id).first<{ kind: string; format_id: string; layer: string | null; spec: string }>();
		expect(row).toMatchObject({ kind: "video", format_id: "reels", layer: null });
		const spec = JSON.parse(row?.spec ?? "{}");
		expect(spec).toMatchObject({ kind: "built-video", formatId: "reels", props: { format: "9:16", width: 1080, height: 1920, stage: null, transparent: false } });
		expect(spec.props.layer).toBeUndefined();
		// The game's files go in as render inputs, by name.
		expect(Object.values(spec.files)).toEqual([{ key: "assets/g/a1.png", mime: "image/png", bytes: 10 }]);
		expect(JSON.stringify(spec.props.game.files)).toContain("file:");
		// Same slot, same format: the one already queued.
		const again = await requestSlotBuildVideo(db, renderer, { id, format: "9:16" }, by);
		expect(again.ok && again.value.id).toBe(first.value.id);
		expect(started).toEqual([id]);
		// Another format is another video.
		const wide = await requestSlotBuildVideo(db, renderer, { id, format: "16:9" }, by);
		expect(wide.ok && wide.value.id).not.toBe(first.value.id);
		await db.prepare("UPDATE slot_build_renders SET status = 'done', object_key = 'k', finished_at = ? WHERE id = ?").bind(now, first.value.id).run();
		expect(await slotBuildRenderStatus(db, media, id, [first.value.id])).toEqual([
			{ id: first.value.id, status: "done", url: `/media/slot-build-renders/${first.value.id}`, error: null, digest: "e1:7" },
		]);
		expect(await slotBuildRenderFile(db, first.value.id)).toMatchObject({ kind: "video", format_id: "reels", object_key: "k", game_name: "20 Super Hot" });
		// Another slot's id reads nothing of this one's.
		expect(await slotBuildRenderStatus(db, media, "someone-else", [first.value.id])).toEqual([]);
		// A changed slot is a new video.
		const state = (await getSlotBuildState(db, id))?.built;
		if (!state) return;
		await saveSlotBuild(db, { id, revision: 1, spec: { ...state.spec, win: { ...state.spec.win, amount: 777 } }, entry: { kind: "edit" } }, by);
		const changed = await requestSlotBuildVideo(db, renderer, { id, format: "9:16" }, by);
		expect(changed.ok && changed.value).toMatchObject({ status: "queued" });
		expect(changed.ok && changed.value.id).not.toBe(first.value.id);
	});

	it("queues the After Effects layer clips, the background opaque, crops inside the frame only", async () => {
		const db = createTestD1();
		await seed(db);
		const id = await build(db);
		const started: string[] = [];
		const renderer = { start: async (owner: string) => void started.push(owner) };
		const clips = await requestSlotBuildLayers(
			db,
			media,
			renderer,
			{
				id,
				format: "1:1",
				layers: [
					{ layer: "bg-art", crop: [0, 0, 1080, 1080] },
					{ layer: "slot-reels", crop: [80, 200, 920, 700] },
					// Twice the same layer, and a crop outside the frame: both dropped.
					{ layer: "slot-reels", crop: [0, 0, 10, 10] },
					{ layer: "win-title", crop: [0, 0, 5000, 10] },
				],
			},
			by,
		);
		expect(clips.ok && clips.value.map((c) => [c.layer, c.formatId, c.status])).toEqual([
			["bg-art", "square", "queued"],
			["slot-reels", "square", "queued"],
		]);
		if (!clips.ok) return;
		expect(started).toEqual([id]);
		const props = async (rowId: string) =>
			JSON.parse((await db.prepare("SELECT spec FROM slot_build_renders WHERE id = ?").bind(rowId).first<string>("spec")) ?? "{}");
		expect(await props(clips.value[0].id)).toMatchObject({ kind: "built-layer", props: { layer: "bg-art", transparent: false, width: 1080, height: 1080 } });
		expect(await props(clips.value[1].id)).toMatchObject({ kind: "built-layer", props: { layer: "slot-reels", transparent: true, crop: [80, 200, 920, 700] } });
	});

	it("deletes a slot with its files, but not while one is rendering", async () => {
		const db = createTestD1();
		await seed(db);
		const bucket = createTestBucket();
		const id = await build(db);
		const video = await requestSlotBuildVideo(db, { start: async () => {} }, { id, format: "9:16" }, by);
		if (!video.ok) return;
		await db.prepare("UPDATE slot_build_renders SET status = 'rendering' WHERE id = ?").bind(video.value.id).run();
		expect(await deleteSlotBuild(db, bucket, id)).toMatchObject({ ok: false, code: "validation" });
		await bucket.put("slot-builds/x/renders/v.mp4", new Uint8Array([1]));
		await db.prepare("UPDATE slot_build_renders SET status = 'done', object_key = 'slot-builds/x/renders/v.mp4' WHERE id = ?").bind(video.value.id).run();
		expect(await deleteSlotBuild(db, bucket, id)).toEqual({ ok: true, value: undefined });
		expect(bucket.objects.size).toBe(0);
		expect(await getSlotBuildState(db, id)).toBeNull();
		expect(await deleteSlotBuild(db, bucket, id)).toMatchObject({ ok: false, code: "not_found" });
		// The game and its own slot are untouched.
		expect(await slotBuildGames(db)).toEqual(["g"]);
	});
});
