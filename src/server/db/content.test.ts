import { beforeEach, describe, expect, it } from "vitest";
import { projectInput } from "#/features/projects/schemas";
import { createTestD1 } from "../../../test/d1";
import {
	archiveGame,
	createBrand,
	createGame,
	createMarket,
	createProvider,
} from "./catalog.server";
import {
	createProject,
	createScreencast,
	deleteProject,
	getContentOwner,
	getGameDetail,
	getGameDownload,
	updateProject,
} from "./content.server";

const editor = "admin@example.com";
let db: D1Database;
let ids: Record<string, string>;
const v = <T>(r: { ok: boolean; value?: T }) => {
	if (!r.ok) throw new Error(JSON.stringify(r));
	return r.value as T;
};

beforeEach(async () => {
	db = createTestD1();
	const p = v(
		await createProvider(db, { name: "Pragmatic", aliases: [] }, editor),
	);
	const game = v(
		await createGame(
			db,
			{ name: "Gates of Olympus", providerId: p.id, aliases: [] },
			editor,
		),
	);
	ids = {
		game: game.id,
		uk: v(await createMarket(db, { code: "uk", name: "UK" }, editor)).id,
		de: v(await createMarket(db, { code: "de", name: "Germany" }, editor)).id,
		acme: v(await createBrand(db, { name: "Acme" }, editor)).id,
	};
});

const project = (over: Record<string, unknown> = {}) =>
	projectInput.parse({
		gameId: ids.game,
		brandId: ids.acme,
		marketIds: [ids.uk],
		jiraKeys: ["add14590"],
		airUrl: "https://app.air.inc/a/abc",
		driveUrl: "https://drive.google.com/drive/folders/x",
		...over,
	});

describe("projects", () => {
	it("requires brand, markets, Jira keys, Air and Drive links", () => {
		expect(
			projectInput.safeParse({ ...project(), marketIds: [] }).success,
		).toBe(false);
		expect(
			projectInput.safeParse({ ...project(), jiraKeys: ["  "] }).success,
		).toBe(false);
		expect(
			projectInput.safeParse({ ...project(), airUrl: "https://evil.com/a" })
				.success,
		).toBe(false);
		expect(
			projectInput.safeParse({
				...project(),
				driveUrl: "http://drive.google.com/x",
			}).success,
		).toBe(false);
	});

	it("allows several projects for the same game/brand/market and repeated Jira keys", async () => {
		const a = v(await createProject(db, project(), editor));
		const b = v(
			await createProject(
				db,
				project({
					jiraKeys: ["ADD-14590", "ADD 2"],
					marketIds: [ids.uk, ids.de],
				}),
				editor,
			),
		);
		expect(a.id).not.toBe(b.id);
		const detail = await getGameDetail(db, "gates-of-olympus");
		expect(detail?.projects).toHaveLength(2);
		const second = detail!.projects.find((p) => p.id === b.id)!;
		expect(second.jiraKeys).toEqual(["ADD-14590", "ADD-2"]);
		expect(second.markets.map((m) => m.code).sort()).toEqual(["de", "uk"]);
	});

	it("project markets are independent of market rankings", async () => {
		const detail0 = await getGameDetail(db, "gates-of-olympus");
		expect(detail0?.ranks).toEqual([]);
		v(await createProject(db, project({ marketIds: [ids.de] }), editor));
		const detail = await getGameDetail(db, "gates-of-olympus");
		expect(detail?.projects[0].markets[0].code).toBe("de");
		expect(detail?.ranks).toEqual([]);
	});

	it("updates associations atomically with a revision check and deletes cleanly", async () => {
		const { id } = v(await createProject(db, project(), editor));
		const upd = {
			id,
			revision: 1,
			brandId: ids.acme,
			marketIds: [ids.de],
			jiraKeys: ["ADD-9"],
			airUrl: "https://app.air.inc/a/z",
			driveUrl: "https://drive.google.com/x",
		};
		expect((await updateProject(db, upd, editor)).ok).toBe(true);
		expect(await updateProject(db, upd, editor)).toMatchObject({
			ok: false,
			code: "conflict",
		});
		const bad = await updateProject(
			db,
			{ ...upd, revision: 2, marketIds: ["missing"] },
			editor,
		);
		expect(bad.ok).toBe(false);
		const detail = await getGameDetail(db, "gates-of-olympus");
		expect(detail?.projects[0]).toMatchObject({
			jiraKeys: ["ADD-9"],
			airUrl: "https://app.air.inc/a/z",
		});
		expect(detail?.projects[0].markets.map((m) => m.code)).toEqual(["de"]);
		expect((await deleteProject(db, id)).ok).toBe(true);
		expect((await getGameDetail(db, "gates-of-olympus"))?.projects).toEqual([]);
	});
});

describe("screencasts", () => {
	it("keeps raw and edited links separate in order", async () => {
		v(
			await createScreencast(
				db,
				{
					gameId: ids.game,
					kind: "raw",
					url: "https://drive.google.com/a",
					label: null,
				},
				editor,
			),
		);
		v(
			await createScreencast(
				db,
				{
					gameId: ids.game,
					kind: "edited",
					url: "https://drive.google.com/b",
					label: "Final cut",
				},
				editor,
			),
		);
		v(
			await createScreencast(
				db,
				{
					gameId: ids.game,
					kind: "raw",
					url: "https://drive.google.com/c",
					label: null,
				},
				editor,
			),
		);
		const detail = await getGameDetail(db, "gates-of-olympus");
		expect(detail?.screencasts.raw.map((s) => s.url)).toEqual([
			"https://drive.google.com/a",
			"https://drive.google.com/c",
		]);
		expect(detail?.screencasts.edited.map((s) => s.label)).toEqual([
			"Final cut",
		]);
	});

	it("hides archived games unless explicitly requested", async () => {
		await archiveGame(db, ids.game, editor);
		expect(await getGameDetail(db, "gates-of-olympus")).toBeNull();
		expect(
			await getGameDetail(db, "gates-of-olympus", { includeArchived: true }),
		).not.toBeNull();
	});
});

describe("ownership", () => {
	it("records who added links and projects", async () => {
		const link = v(
			await createScreencast(
				db,
				{ gameId: ids.game, kind: "raw", url: "https://drive.google.com/x" },
				"ana@example.com",
			),
		);
		const p = v(await createProject(db, project(), "ben@example.com"));
		expect(await getContentOwner(db, "screencast", link.id)).toBe(
			"ana@example.com",
		);
		expect(await getContentOwner(db, "project", p.id)).toBe("ben@example.com");
		const detail = await getGameDetail(db, "gates-of-olympus");
		expect(detail?.screencasts.raw[0]?.createdBy).toBe("ana@example.com");
		expect(detail?.projects[0]?.createdBy).toBe("ben@example.com");
	});

	it("leaves older content without an owner and missing rows undefined", async () => {
		const link = v(
			await createScreencast(
				db,
				{ gameId: ids.game, kind: "raw", url: "https://drive.google.com/x" },
				editor,
			),
		);
		await db
			.prepare("UPDATE screencast_links SET created_by = NULL WHERE id = ?")
			.bind(link.id)
			.run();
		expect(await getContentOwner(db, "screencast", link.id)).toBeNull();
		expect(await getContentOwner(db, "asset", "missing")).toBeUndefined();
	});
});

describe("download all", () => {
	const asset = (id: string, category: string, filename: string) =>
		db
			.prepare(
				`INSERT INTO assets (id, game_id, category, display_label, object_key, original_filename,
					mime_type, byte_size, inline_preview, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, 'image/png', 4, 1, ?, ?, ?)`,
			)
			.bind(
				id,
				ids.game,
				category,
				filename,
				`key-${id}`,
				filename,
				`2026-10-23T00:00:0${id.length}.000Z`,
				"2026-10-23T00:00:00.000Z",
				editor,
			)
			.run();
	const motion = (id: string, kind: string, filename: string) =>
		db
			.prepare(
				`INSERT INTO motion_files (id, game_id, kind, display_label, object_key, original_filename,
					mime_type, byte_size, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, 'video/mp4', 100, ?, ?, ?)`,
			)
			.bind(
				id,
				ids.game,
				kind,
				filename,
				`key-${id}`,
				filename,
				"2026-10-23T00:00:00.000Z",
				"2026-10-23T00:00:00.000Z",
				editor,
			)
			.run();

	it("puts uploaded files in the package folder of their role or kind, without clashing names", async () => {
		await asset("a", "assets", "zeus.png");
		await asset("b", "character", "zeus.png");
		await asset("c", "logo", "logo.png");
		await asset("d", "logo", "Logo.png");
		await asset("e", "assets", "odd/name");
		await motion("m1", "edited", "cut.mp4");
		await motion("m2", "raw", "take.mov");
		await motion("m3", "raw", "take.mov");
		await db
			.prepare("UPDATE motion_files SET inline_playback = 1 WHERE id = 'm1'")
			.run();
		const game = await getGameDownload(db, ids.game);
		expect(game?.slug).toBe("gates-of-olympus");
		expect(game?.name).toBe("Gates of Olympus");
		expect(game?.files.map((f) => [f.objectKey, f.path])).toEqual([
			["key-a", "other/zeus.png"],
			["key-e", "other/odd_name"],
			["key-b", "characters/zeus.png"],
			["key-c", "logo/logo.png"],
			["key-d", "logo/Logo (2).png"],
			["key-m1", "gameplay/cut.mp4"],
			// A MOV nobody can play (no WebM preview) is a download-only source.
			["key-m2", "sources/take.mov"],
			["key-m3", "sources/take (2).mov"],
		]);
		expect(game?.files.reduce((sum, f) => sum + f.bytes, 0)).toBe(320);
		expect(game?.driveLinks).toBeNull();
	});

	it("lists the Drive footage links by section", async () => {
		const drive = "https://drive.google.com/drive/folders/";
		v(
			await createScreencast(
				db,
				{ gameId: ids.game, kind: "raw", url: `${drive}a` },
				editor,
			),
		);
		v(
			await createScreencast(
				db,
				{ gameId: ids.game, kind: "edited", url: `${drive}b`, label: "Final" },
				editor,
			),
		);
		const game = await getGameDownload(db, ids.game);
		expect(game?.files).toEqual([]);
		expect(game?.driveLinks).toBe(
			`Raw screencasts\r\nRaw screencast 1: ${drive}a\r\n\r\nEdited screencasts\r\nFinal: ${drive}b\r\n`,
		);
	});

	it("is missing for an unknown game", async () => {
		expect(await getGameDownload(db, "nope")).toBeNull();
	});
});
