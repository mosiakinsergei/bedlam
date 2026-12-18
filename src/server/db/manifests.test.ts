import { beforeEach, describe, expect, it } from "vitest";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestD1 } from "../../../test/d1";
import {
	approveManifest,
	discardManifestDraft,
	getManifestPage,
	importProposal,
	manifestVersions,
	newManifestVersion,
	saveManifestDraft,
} from "./manifests.server";

const editor = "admin@example.com";
const now = "2026-10-04T00:00:00.000Z";
let db: D1Database;
const gameId = "g-lod";

/** The Legacy of Dead library rows the committed proposal refers to. */
async function seedLibrary(skip: string[] = []) {
	const stmts = [
		db
			.prepare(
				"INSERT INTO providers (id, slug, name, normalized_name, created_at, updated_at, updated_by) VALUES ('p', 'play-n-go', 'Play''n GO', 'play n go', ?, ?, ?)",
			)
			.bind(now, now, editor),
		db
			.prepare(
				"INSERT INTO games (id, slug, name, provider_id, created_at, updated_at, updated_by) VALUES (?, 'legacy-of-dead', 'Legacy of Dead', 'p', ?, ?, ?)",
			)
			.bind(gameId, now, now, editor),
		...proposal.assets
			.filter((a) => !skip.includes(a.file))
			.map((a) =>
				db
					.prepare(
						`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename,
							mime_type, byte_size, inline_preview, created_at, updated_at, updated_by)
						VALUES (?, ?, 'assets', ?, ?, ?, 'image/png', 1, 1, ?, ?, ?)`,
					)
					.bind(
						a.assetId,
						gameId,
						a.file,
						`k/${a.assetId}`,
						a.file,
						now,
						now,
						editor,
					),
			),
		...proposal.motion.map((m) =>
			db
				.prepare(
					`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
						mime_type, byte_size, inline_playback, created_at, updated_at, updated_by)
					VALUES (?, ?, 'raw', ?, ?, ?, 'video/mp4', 1, 1, ?, ?, ?)`,
				)
				.bind(
					m.motionFileId,
					gameId,
					m.file,
					`m/${m.motionFileId}`,
					m.file,
					now,
					now,
					editor,
				),
		),
	];
	await db.batch(stmts);
}

const versions = () => manifestVersions(db, gameId);

beforeEach(() => {
	db = createTestD1();
});

describe("game manifests", () => {
	it("imports the committed Legacy of Dead proposal as a valid draft", async () => {
		await seedLibrary();
		const page = await getManifestPage(db, gameId);
		expect(page?.manifest).toBeNull();
		const imported = await importProposal(db, gameId, editor);
		expect(imported).toMatchObject({ ok: true });
		const [draft] = await versions();
		expect(draft).toMatchObject({ version: 1, status: "draft" });
		expect(draft.body?.assets).toHaveLength(page?.assets.length ?? -1);
		expect(draft.body?.motion.every((m) => m.segments.length === 1)).toBe(true);
		expect(await importProposal(db, gameId, editor)).toMatchObject({
			ok: false,
			code: "duplicate",
		});
	});

	it("refuses a proposal that names files the game doesn't have", async () => {
		await seedLibrary(["legacyofdead_HP1_Horus.png"]);
		const result = await importProposal(db, gameId, editor);
		expect(result).toMatchObject({ ok: false, code: "validation" });
		expect(result.ok ? [] : result.details).toContain(
			"legacyofdead_HP1_Horus.png: not one of this game's static assets.",
		);
	});

	it("saves valid edits with a revision check and rejects bad timings and tags", async () => {
		await seedLibrary();
		await importProposal(db, gameId, editor);
		const [draft] = await versions();
		const body = draft.body;
		if (!body) throw new Error("no body");
		const edited = {
			...body,
			assets: body.assets.map((a, i) =>
				i === 0 ? { ...a, description: "Edited by a designer." } : a,
			),
		};
		expect(
			(
				await saveManifestDraft(
					db,
					{ id: draft.id, revision: 1, body: edited },
					editor,
				)
			).ok,
		).toBe(true);
		expect(
			await saveManifestDraft(
				db,
				{ id: draft.id, revision: 1, body: edited },
				editor,
			),
		).toMatchObject({ ok: false, code: "conflict" });

		const badRole = {
			...edited,
			assets: [
				{ ...edited.assets[0], role: "mascot" },
				...edited.assets.slice(1),
			],
		};
		expect(
			await saveManifestDraft(
				db,
				{ id: draft.id, revision: 2, body: badRole },
				editor,
			),
		).toMatchObject({ ok: false, code: "validation" });

		const m = edited.motion[0];
		const late = {
			...edited,
			motion: [
				{
					...m,
					segments: [
						{
							...m.segments[0],
							events: { ...m.segments[0].events, still_grid: [1, 2] },
						},
					],
				},
				...edited.motion.slice(1),
			],
		};
		expect(
			await saveManifestDraft(
				db,
				{ id: draft.id, revision: 2, body: late },
				editor,
			),
		).toMatchObject({ ok: false, code: "validation" });
		const [after] = await versions();
		expect(after.body?.assets[0].description).toBe("Edited by a designer.");
	});

	it("approves one version at a time and keeps approved text fixed", async () => {
		await seedLibrary();
		await importProposal(db, gameId, editor);
		const [v1] = await versions();
		expect(
			(await approveManifest(db, { id: v1.id, revision: 1 }, editor)).ok,
		).toBe(true);
		expect(
			await saveManifestDraft(
				db,
				{ id: v1.id, revision: 2, body: v1.body },
				editor,
			),
		).toMatchObject({ ok: false, code: "validation" });
		expect((await discardManifestDraft(db, v1.id)).ok).toBe(false);

		const v2 = await newManifestVersion(db, v1.id, editor);
		const v2Id = v2.ok ? v2.value.id : "";
		expect(
			(await approveManifest(db, { id: v2Id, revision: 1 }, editor)).ok,
		).toBe(true);
		expect((await versions()).map((v) => [v.version, v.status])).toEqual([
			[2, "approved"],
			[1, "retired"],
		]);
		const v3 = await newManifestVersion(db, v2Id, editor);
		expect((await discardManifestDraft(db, v3.ok ? v3.value.id : "")).ok).toBe(
			true,
		);
		expect(await versions()).toHaveLength(2);
	});

	it("won't approve once a described file has left the library", async () => {
		await seedLibrary();
		await importProposal(db, gameId, editor);
		const [v1] = await versions();
		await db
			.prepare(
				"DELETE FROM assets WHERE original_filename = 'legacyofdead_altar.png'",
			)
			.run();
		expect(
			await approveManifest(db, { id: v1.id, revision: 1 }, editor),
		).toMatchObject({
			ok: false,
			code: "validation",
		});
	});
});
