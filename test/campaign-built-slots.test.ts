import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	approveBuiltSlot,
	builtSlotForRender,
	discardBuiltSlotDraft,
	getBuiltSlotState,
	saveBuiltSlot,
	setSlotMethod,
} from "#/server/db/campaign-built-slots.server";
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

describe("a campaign's built slot", () => {
	it("starts from the game's default and its default method", async () => {
		const db = createTestD1();
		await seed(db);
		const state = await getBuiltSlotState(db, "c");
		expect(state?.choice).toEqual({ offered: ["built", "ai"], initial: "built", unavailableReason: null });
		expect(state?.method).toBe("built");
		expect(state?.version).toBe("osmm");
		expect(state?.built?.revision).toBeNull();
		expect(state?.built?.problems).toEqual([]);
		expect(state?.built?.spec).toEqual(state?.built?.defaultSpec);
	});

	it("saves each version's spec with its history, guarded by revision", async () => {
		const db = createTestD1();
		await seed(db);
		const state = await getBuiltSlotState(db, "c");
		const spec = structuredClone(state?.built?.spec) as Record<string, any>;
		spec.money.text = "kr.";
		const first = await saveBuiltSlot(
			db,
			{ campaignId: "c", version: "osmm", revision: null, spec, entry: { kind: "prompt", prompt: "Danish kroner", summary: "kr. after the number" } },
			by,
		);
		expect(first).toMatchObject({ ok: true, value: { revision: 1 } });
		// Someone else's stale save is refused.
		expect(await saveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: null, spec }, by)).toMatchObject({ ok: false, code: "conflict" });
		spec.win.title = "MEGA WIN";
		await saveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: 1, spec, entry: { kind: "edit" } }, by);
		const after = await getBuiltSlotState(db, "c");
		expect(after?.built?.history.map((h) => h.kind)).toEqual(["prompt", "edit"]);
		expect(after?.built?.spec.win.title).toBe("MEGA WIN");
		expect(after?.built?.historyIndex).toBe(1);
		// Undo points the history back; a new step then drops the undone one.
		await saveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: 2, spec: after?.built?.history[0].spec, historyIndex: 0 }, by);
		await saveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: 3, spec: after?.built?.history[0].spec, entry: { kind: "option" } }, by);
		const undone = await getBuiltSlotState(db, "c");
		expect(undone?.built?.history.map((h) => h.kind)).toEqual(["prompt", "option"]);
		// Another version keeps its own spec.
		const pgm = await getBuiltSlotState(db, "c", "pgm");
		expect(pgm?.built?.revision).toBeNull();
		expect(pgm?.built?.spec.money.text).toBe(state?.built?.spec.money.text);
	});

	it("feeds the renders only when the built slot is the method", async () => {
		const db = createTestD1();
		await seed(db);
		const names: string[] = [];
		const ref = (row: { object_key: string }, url: string) => {
			names.push(url);
			return `file:${row.object_key.replaceAll("/", "_")}`;
		};
		const built = await builtSlotForRender(db, "c", "osmm", ref);
		expect(built?.seconds).toBeGreaterThan(2);
		expect(Object.values(built?.game.files ?? {})).toContain("file:assets_g_a1.png");
		expect(names).toContain("/media/a1?variant=original&v=1");
		expect(await setSlotMethod(db, "c", "ai", by)).toEqual({ ok: true, value: undefined });
		expect(await builtSlotForRender(db, "c", "osmm", ref)).toBeNull();
	});

	it("draws only the approved slot in the video; the builder edits a draft", async () => {
		const db = createTestD1();
		await seed(db);
		const ref = (row: { object_key: string }) => `file:${row.object_key}`;
		const start = await getBuiltSlotState(db, "c");
		// Nothing approved: the video draws the game's default, with no gate.
		expect(start?.built?.approved).toBeNull();
		expect(start?.built?.inVideo).toEqual(start?.built?.defaultSpec);
		expect(start?.built?.draftChanged).toBe(false);
		const spec = structuredClone(start?.built?.spec) as Record<string, any>;
		spec.win.title = "MEGA WIN";
		await saveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: null, spec, entry: { kind: "edit" } }, by);
		const draft = await getBuiltSlotState(db, "c");
		expect(draft?.built?.draftChanged).toBe(true);
		expect((await builtSlotForRender(db, "c", "osmm", ref))?.spec.win.title).toBe(start?.built?.defaultSpec.win.title);
		// A stale approval is refused; the current one puts the draft in the video.
		expect(await approveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: null }, by)).toMatchObject({ ok: false, code: "conflict" });
		expect(await approveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: 1 }, by)).toEqual({ ok: true, value: undefined });
		const approved = await getBuiltSlotState(db, "c");
		expect(approved?.built?.approved).toMatchObject({ by });
		expect(approved?.built?.draftChanged).toBe(false);
		expect((await builtSlotForRender(db, "c", "osmm", ref))?.spec.win.title).toBe("MEGA WIN");
		// Editing again leaves the video as it was until the next approval.
		spec.win.title = "SUPER WIN";
		await saveBuiltSlot(db, { campaignId: "c", version: "osmm", revision: 2, spec, entry: { kind: "edit" } }, by);
		expect((await builtSlotForRender(db, "c", "osmm", ref))?.spec.win.title).toBe("MEGA WIN");
		expect((await getBuiltSlotState(db, "c"))?.built?.draftChanged).toBe(true);
		// Discarding goes back to the approved slot as a history step.
		expect(await discardBuiltSlotDraft(db, { campaignId: "c", version: "osmm", revision: 3 }, by)).toEqual({ ok: true, value: undefined });
		const discarded = await getBuiltSlotState(db, "c");
		expect(discarded?.built?.spec.win.title).toBe("MEGA WIN");
		expect(discarded?.built?.draftChanged).toBe(false);
		expect(discarded?.built?.history.map((h) => h.kind)).toEqual(["edit", "edit", "discard"]);
	});

	it("approves a version nobody edited, and refuses a discard with nothing approved", async () => {
		const db = createTestD1();
		await seed(db);
		expect(await discardBuiltSlotDraft(db, { campaignId: "c", version: "pgm", revision: null }, by)).toMatchObject({ ok: false, code: "validation" });
		expect(await approveBuiltSlot(db, { campaignId: "c", version: "pgm", revision: null }, by)).toEqual({ ok: true, value: undefined });
		const pgm = await getBuiltSlotState(db, "c", "pgm");
		expect(pgm?.built?.approved?.spec).toEqual(pgm?.built?.defaultSpec);
		expect(pgm?.built?.history).toEqual([]);
		// The other versions stay unapproved.
		expect((await getBuiltSlotState(db, "c", "osmm"))?.built?.approved).toBeNull();
	});

	it("offers only the AI remake when the game has no built slot", async () => {
		const db = createTestD1();
		await seed(db, { built: false });
		const state = await getBuiltSlotState(db, "c");
		expect(state?.choice).toEqual({ offered: ["ai"], initial: "ai", unavailableReason: "no real symbol set" });
		expect(state?.built).toBeNull();
		expect(await setSlotMethod(db, "c", "built", by)).toMatchObject({ ok: false, code: "validation" });
	});
});
