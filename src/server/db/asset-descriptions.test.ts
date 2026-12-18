import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import proposal from "../../../manifests/legacy-of-dead.json";
import { createTestD1 } from "../../../test/d1";
import {
	assembleManifest,
	backfillStatus,
	getProfile,
	materializeManifest,
	saveDescriptions,
	saveProfile,
} from "./asset-descriptions.server";
import { approvedManifest } from "./campaigns.server";
import { getGameDetail } from "./content.server";
import { approveManifest, importProposal } from "./manifests.server";

const editor = "user@example.com";
const now = "2026-10-13T00:00:00.000Z";
const gameId = "g-lod";
let db: D1Database;

async function seed(withMotion = true) {
	await db.batch([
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
		...proposal.assets.map((a) =>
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
		...(withMotion ? proposal.motion : []).map((m) =>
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
	]);
}

async function addAsset(id: string, file: string) {
	await db
		.prepare(
			`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename,
				mime_type, byte_size, inline_preview, created_at, updated_at, updated_by)
			VALUES (?, ?, 'assets', ?, ?, ?, 'image/png', 1, 1, ?, ?, ?)`,
		)
		.bind(id, gameId, file, `k/${id}`, file, now, now, editor)
		.run();
}

const { slug: _slug, ...profile } = proposal.game;
const scatter = {
	role: "symbol",
	subject: "scarab-altar",
	tier: "special",
	alpha: true,
	palette: ["gold"],
	can_do: ["glows"],
	must_not: ["recolour"],
	use_in: ["win_module"],
	description: "A golden scarab altar.",
};

const versions = async () =>
	(
		await db
			.prepare(
				"SELECT version, status, source FROM game_manifests WHERE game_id = ? ORDER BY version",
			)
			.bind(gameId)
			.all<{ version: number; status: string; source: string }>()
	).results;

beforeEach(() => {
	db = createTestD1();
});

describe("asset descriptions", () => {
	it("saves checked descriptions, keeps labels and categories in step, and shows groups", async () => {
		await seed();
		const [logo, , bg] = proposal.assets;
		const { assetId: _a, file: _f, ...logoBody } = logo;
		const { assetId: _b, file: _g, ...bgBody } = bg;
		const result = await saveDescriptions(
			db,
			gameId,
			[
				{
					assetId: logo.assetId,
					label: "Game logo",
					description: logoBody,
					source: "edit",
				},
				{ assetId: bg.assetId, description: bgBody, source: "ai", model: "m" },
			],
			editor,
		);
		expect(result).toEqual({ ok: true, value: { saved: 2 } });
		const detail = await getGameDetail(db, "legacy-of-dead");
		const views = new Map(detail?.assets.map((a) => [a.id, a]));
		expect(views.get(logo.assetId)).toMatchObject({
			label: "Game logo",
			category: "logo",
			group: "logos",
			description: { source: "edit", description: { subject: "game-logo" } },
		});
		expect(views.get(bg.assetId)?.group).toBe("backgrounds");
		expect(views.get(proposal.assets[3].assetId)).toMatchObject({
			group: "other",
			description: null,
		});
	});

	it("refuses invalid descriptions, other games' files and stale revisions", async () => {
		await seed();
		const id = proposal.assets[0].assetId;
		expect(
			await saveDescriptions(
				db,
				gameId,
				[
					{
						assetId: id,
						description: { ...scatter, role: "dragon" },
						source: "edit",
					},
				],
				editor,
			),
		).toMatchObject({ ok: false, code: "validation" });
		expect(
			await saveDescriptions(
				db,
				gameId,
				[
					{
						assetId: id,
						description: { ...scatter, role: "multiplier", tier: undefined },
						source: "edit",
					},
				],
				editor,
			),
		).toMatchObject({
			ok: false,
			message: expect.stringMatching(/multiplier/),
		});
		expect(
			await saveDescriptions(
				db,
				gameId,
				[{ assetId: "nope", description: scatter, source: "edit" }],
				editor,
			),
		).toMatchObject({ ok: false, code: "not_found" });
		await saveDescriptions(
			db,
			gameId,
			[{ assetId: id, description: scatter, source: "ai" }],
			editor,
		);
		await saveDescriptions(
			db,
			gameId,
			[{ assetId: id, description: scatter, source: "edit", revision: 1 }],
			editor,
		);
		expect(
			await saveDescriptions(
				db,
				gameId,
				[{ assetId: id, description: scatter, source: "edit", revision: 1 }],
				editor,
			),
		).toMatchObject({ ok: false, code: "conflict" });
	});

	it("drops a description with its asset", async () => {
		await seed();
		const id = proposal.assets[0].assetId;
		await saveDescriptions(
			db,
			gameId,
			[{ assetId: id, description: scatter, source: "ai" }],
			editor,
		);
		await db.prepare("DELETE FROM assets WHERE id = ?").bind(id).run();
		const left = await db
			.prepare("SELECT COUNT(*) AS n FROM asset_descriptions")
			.first<number>("n");
		expect(left).toBe(0);
	});
});

describe("assembled manifests", () => {
	it("needs a profile, then writes an approved version only when something changed", async () => {
		await seed(false);
		const id = proposal.assets[0].assetId;
		await saveDescriptions(
			db,
			gameId,
			[{ assetId: id, description: scatter, source: "ai" }],
			editor,
		);
		expect(await materializeManifest(db, gameId, editor)).toEqual({
			ok: true,
			value: { version: null },
		});
		expect(
			await saveProfile(
				db,
				{ gameId, revision: null, profile, source: "ai" },
				editor,
			),
		).toEqual({ ok: true, value: undefined });
		expect(await materializeManifest(db, gameId, editor)).toEqual({
			ok: true,
			value: { version: 1 },
		});
		expect(await materializeManifest(db, gameId, editor)).toEqual({
			ok: true,
			value: { version: null },
		});
		const approved = await approvedManifest(db, gameId);
		expect(approved?.body.game.slug).toBe("legacy-of-dead");
		expect(approved?.body.assets).toEqual([
			{ assetId: id, file: proposal.assets[0].file, ...scatter },
		]);
		// A stale profile revision is refused.
		expect(
			await saveProfile(
				db,
				{ gameId, revision: null, profile, source: "edit" },
				editor,
			),
		).toMatchObject({ ok: false, code: "conflict" });
	});

	it("keeps a hand-approved manifest's order, motion and gaps, and adds newly described files", async () => {
		await seed();
		await importProposal(db, gameId, editor);
		const draftId = await db
			.prepare("SELECT id FROM game_manifests WHERE game_id = ?")
			.bind(gameId)
			.first<string>("id");
		// Approving syncs the manifest into the profile and descriptions.
		expect(
			await approveManifest(db, { id: draftId as string, revision: 1 }, editor),
		).toEqual({ ok: true, value: undefined });
		expect(await versions()).toEqual([
			{
				version: 1,
				status: "approved",
				source: "manifests/legacy-of-dead.json",
			},
		]);
		expect((await getProfile(db, gameId))?.source).toBe("manifest");

		await addAsset("new-scatter", "lod_scatter.png");
		await saveDescriptions(
			db,
			gameId,
			[{ assetId: "new-scatter", description: scatter, source: "edit" }],
			editor,
		);
		expect(await materializeManifest(db, gameId, editor)).toMatchObject({
			ok: true,
			value: { version: 2 },
		});
		const body = (await approvedManifest(db, gameId))?.body;
		expect(body?.assets.map((a) => a.assetId)).toEqual([
			...proposal.assets.map((a) => a.assetId),
			"new-scatter",
		]);
		expect(body?.motion).toHaveLength(proposal.motion.length);
		expect(body?.gaps).toEqual(proposal.gaps);
		expect(await versions()).toEqual([
			{
				version: 1,
				status: "retired",
				source: "manifests/legacy-of-dead.json",
			},
			{ version: 2, status: "approved", source: "assets" },
		]);
	});

	it("lists what the backfill still has to do", async () => {
		await seed(false);
		const [first, second] = proposal.assets;
		await saveDescriptions(
			db,
			gameId,
			[{ assetId: first.assetId, description: scatter, source: "ai" }],
			editor,
		);
		const [game] = await backfillStatus(db);
		expect(game).toMatchObject({
			id: gameId,
			assets: proposal.assets.length,
			described: 1,
			hasProfile: false,
		});
		expect(game.pending).toHaveLength(proposal.assets.length - 1);
		expect(game.pending).toContain(second.assetId);
		expect(await assembleManifest(db, gameId)).toBeNull();
	});
});

describe("migration 0024", () => {
	it("turns approved hand-written manifests into profiles and descriptions", async () => {
		db = createTestD1({ before: "0024" });
		await seed();
		await importProposal(db, gameId, editor);
		await db
			.prepare(
				"UPDATE game_manifests SET status = 'approved' WHERE game_id = ?",
			)
			.bind(gameId)
			.run();
		await db.exec(
			readFileSync(
				join(
					import.meta.dirname,
					"../../../migrations/0024_asset_descriptions.sql",
				),
				"utf8",
			),
		);
		expect((await getProfile(db, gameId))?.profile).toEqual(profile);
		// The later migrations, so assembling sees today's tables.
		for (const file of [
			"0025_static_campaigns.sql",
			"0026_job_parents.sql",
			"0027_motion_descriptions.sql",
		])
			await db.exec(
				readFileSync(
					join(import.meta.dirname, "../../../migrations", file),
					"utf8",
				),
			);
		const described = await db
			.prepare(
				"SELECT COUNT(*) AS n FROM asset_descriptions WHERE source = 'manifest'",
			)
			.first<number>("n");
		expect(described).toBe(proposal.assets.length);
		// Assembling from the copies reproduces the hand-written manifest.
		expect(await assembleManifest(db, gameId)).toEqual(
			(await approvedManifest(db, gameId))?.body,
		);
		expect(await materializeManifest(db, gameId, editor)).toEqual({
			ok: true,
			value: { version: null },
		});
		const model = await db
			.prepare("SELECT vision_model FROM automation_models WHERE id = 1")
			.first<string>("vision_model");
		expect(model).toBe("google/gemini-3.8-flash");
	});
});

describe("migration 0027", () => {
	it("copies the approved manifests' videos into motion descriptions", async () => {
		db = createTestD1({ before: "0027" });
		await seed();
		await importProposal(db, gameId, editor);
		await db
			.prepare(
				"UPDATE game_manifests SET status = 'approved' WHERE game_id = ?",
			)
			.bind(gameId)
			.run();
		await db.exec(
			readFileSync(
				join(
					import.meta.dirname,
					"../../../migrations/0027_motion_descriptions.sql",
				),
				"utf8",
			),
		);
		const copied = await db
			.prepare(
				"SELECT COUNT(*) AS n FROM motion_descriptions WHERE source = 'manifest'",
			)
			.first<number>("n");
		expect(copied).toBe(proposal.motion.length);
	});
});
