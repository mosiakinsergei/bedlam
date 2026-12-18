import { beforeEach, describe, expect, it } from "vitest";
import { createTestD1 } from "../../../test/d1";
import {
	archiveGame,
	createBrand,
	createGame,
	createMarket,
	createProvider,
	deleteBrand,
	deleteMarket,
	deleteProvider,
	getLibrarySnapshot,
	getMarketRanking,
	listBrands,
	restoreGame,
	saveMarketRanking,
	updateBrand,
	updateGame,
	updateProvider,
} from "./catalog.server";

const editor = "admin@example.com";
let db: D1Database;
let ids: Record<string, string>;

function value<T>(r: { ok: boolean; value?: T }): T {
	if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r)}`);
	return r.value as T;
}

beforeEach(async () => {
	db = createTestD1();
	const p = value(
		await createProvider(
			db,
			{ name: "Pragmatic Play", aliases: ["PP"] },
			editor,
		),
	);
	const uk = value(
		await createMarket(db, { code: "uk", name: "United Kingdom" }, editor),
	);
	const de = value(
		await createMarket(db, { code: "de", name: "Germany" }, editor),
	);
	const g = async (name: string) =>
		value(await createGame(db, { name, providerId: p.id, aliases: [] }, editor))
			.id;
	ids = {
		p: p.id,
		uk: uk.id,
		de: de.id,
		a: await g("Alpha"),
		b: await g("Bravo"),
		c: await g("Charlie"),
		d: await g("Delta"),
	};
});

async function ranks(marketId: string) {
	const r = await getMarketRanking(db, marketId);
	return r?.entries.map((e) => [e.gameId, e.rank]);
}

describe("market rankings", () => {
	it("saves a full list with contiguous ranks and bumps the revision", async () => {
		const before = await getMarketRanking(db, ids.uk);
		const r = await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: before!.revision, gameIds: [ids.c, ids.a] },
			editor,
		);
		expect(r.ok).toBe(true);
		expect(await ranks(ids.uk)).toEqual([
			[ids.c, 1],
			[ids.a, 2],
		]);
		expect((await getMarketRanking(db, ids.uk))!.revision).toBe(
			before!.revision + 1,
		);
	});

	it("reorders by swapping without violating unique ranks", async () => {
		let rev = (await getMarketRanking(db, ids.uk))!.revision;
		await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: rev, gameIds: [ids.a, ids.b, ids.c] },
			editor,
		);
		rev = (await getMarketRanking(db, ids.uk))!.revision;
		const r = await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: rev, gameIds: [ids.c, ids.b, ids.a] },
			editor,
		);
		expect(r.ok).toBe(true);
		expect(await ranks(ids.uk)).toEqual([
			[ids.c, 1],
			[ids.b, 2],
			[ids.a, 3],
		]);
	});

	it("editing one market leaves other markets unchanged", async () => {
		await saveMarketRanking(
			db,
			{ marketId: ids.de, revision: 1, gameIds: [ids.b, ids.a] },
			editor,
		);
		await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: 1, gameIds: [ids.a, ids.b] },
			editor,
		);
		expect(await ranks(ids.de)).toEqual([
			[ids.b, 1],
			[ids.a, 2],
		]);
		const snap = await getLibrarySnapshot(db);
		const alpha = snap.games.find((g) => g.id === ids.a)!;
		expect(alpha.ranks).toEqual({ uk: 1, de: 2 });
	});

	it("rejects a stale revision and leaves the old list intact", async () => {
		await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: 1, gameIds: [ids.a, ids.b] },
			editor,
		);
		const r = await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: 1, gameIds: [ids.d] },
			editor,
		);
		expect(r).toMatchObject({ ok: false, code: "conflict" });
		expect(await ranks(ids.uk)).toEqual([
			[ids.a, 1],
			[ids.b, 2],
		]);
	});

	it("rejects duplicates and unknown or archived games without partial writes", async () => {
		await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: 1, gameIds: [ids.a] },
			editor,
		);
		expect(
			await saveMarketRanking(
				db,
				{ marketId: ids.uk, revision: 2, gameIds: [ids.b, ids.b] },
				editor,
			),
		).toMatchObject({ ok: false, code: "validation" });
		expect(
			await saveMarketRanking(
				db,
				{ marketId: ids.uk, revision: 2, gameIds: [ids.b, "missing"] },
				editor,
			),
		).toMatchObject({ ok: false, code: "validation" });
		await archiveGame(db, ids.c, editor);
		expect(
			await saveMarketRanking(
				db,
				{ marketId: ids.uk, revision: 3, gameIds: [ids.c] },
				editor,
			),
		).toMatchObject({ ok: false });
		expect(await ranks(ids.uk)).toEqual([[ids.a, 1]]);
	});

	it("archiving a game removes it from rankings and recompacts every affected list", async () => {
		await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: 1, gameIds: [ids.a, ids.b, ids.c] },
			editor,
		);
		await saveMarketRanking(
			db,
			{ marketId: ids.de, revision: 1, gameIds: [ids.b, ids.d] },
			editor,
		);
		expect((await archiveGame(db, ids.b, editor)).ok).toBe(true);
		expect(await ranks(ids.uk)).toEqual([
			[ids.a, 1],
			[ids.c, 2],
		]);
		expect(await ranks(ids.de)).toEqual([[ids.d, 1]]);
		const snap = await getLibrarySnapshot(db);
		expect(snap.games.map((g) => g.id)).not.toContain(ids.b);
		expect((await restoreGame(db, ids.b, editor)).ok).toBe(true);
		expect(
			(await getLibrarySnapshot(db)).games.find((g) => g.id === ids.b)?.ranks,
		).toEqual({});
	});
});

describe("game category", () => {
	it("defaults to slot, can be set on create and changed on update", async () => {
		const snap = await getLibrarySnapshot(db);
		expect(snap.games.find((g) => g.id === ids.a)?.category).toBe("slot");
		const live = value(
			await createGame(
				db,
				{
					name: "Lightning Roulette",
					providerId: ids.p,
					aliases: [],
					category: "live",
				},
				editor,
			),
		);
		expect(
			(await getLibrarySnapshot(db)).games.find((g) => g.id === live.id)
				?.category,
		).toBe("live");
		const r = await updateGame(
			db,
			{
				id: ids.a,
				revision: 1,
				name: "Alpha",
				slug: "alpha",
				providerId: ids.p,
				aliases: [],
				category: "live",
			},
			editor,
		);
		expect(r.ok).toBe(true);
		expect(
			(await getLibrarySnapshot(db)).games.find((g) => g.id === ids.a)
				?.category,
		).toBe("live");
	});

	it("rejects unknown categories at the database", async () => {
		await expect(
			db
				.prepare("UPDATE games SET category = 'poker' WHERE id = ?")
				.bind(ids.a)
				.run(),
		).rejects.toThrow(/CHECK/);
	});
});

describe("taxonomy", () => {
	it("prevents deleting referenced providers, markets and brands and lists dependencies", async () => {
		const r = await deleteProvider(db, ids.p);
		expect(r).toMatchObject({ ok: false, code: "in_use" });
		expect(r.ok === false && r.details).toContain("Alpha");
		await saveMarketRanking(
			db,
			{ marketId: ids.uk, revision: 1, gameIds: [ids.a] },
			editor,
		);
		expect(await deleteMarket(db, ids.uk)).toMatchObject({
			ok: false,
			code: "in_use",
		});
		expect((await deleteMarket(db, ids.de)).ok).toBe(true);
		const brand = value(await createBrand(db, { name: "Acme" }, editor));
		expect((await deleteBrand(db, brand.id)).ok).toBe(true);
	});

	it("rejects duplicate normalized names and stale revisions", async () => {
		expect(
			await createProvider(
				db,
				{ name: "  pragmatic   PLAY ", aliases: [] },
				editor,
			),
		).toMatchObject({ ok: false, code: "duplicate" });
		expect(
			await updateProvider(
				db,
				{ id: ids.p, revision: 99, name: "PP", aliases: [] },
				editor,
			),
		).toMatchObject({ ok: false, code: "conflict" });
		expect(
			(
				await updateProvider(
					db,
					{ id: ids.p, revision: 1, name: "Pragmatic", aliases: [] },
					editor,
				)
			).ok,
		).toBe(true);
	});

	it("generates unique game slugs and checks game revisions", async () => {
		const dup = value(
			await createGame(
				db,
				{ name: "Alpha", providerId: ids.p, aliases: [] },
				editor,
			),
		);
		expect(dup.slug).toBe("alpha-2");
		expect(
			await updateGame(
				db,
				{
					id: ids.a,
					revision: 5,
					name: "A",
					slug: "a",
					providerId: ids.p,
					category: "slot",
					aliases: [],
				},
				editor,
			),
		).toMatchObject({ ok: false, code: "conflict" });
		expect(
			await updateGame(
				db,
				{
					id: ids.a,
					revision: 1,
					name: "A",
					slug: "alpha-2",
					providerId: ids.p,
					category: "slot",
					aliases: [],
				},
				editor,
			),
		).toMatchObject({ ok: false, code: "duplicate" });
	});
});

describe("brand markets", () => {
	it("keeps the markets a brand runs in, replaced only when a save carries them", async () => {
		const dk = await createMarket(db, { code: "dk", name: "Denmark" }, editor);
		const se = await createMarket(db, { code: "se", name: "Sweden" }, editor);
		if (!dk.ok || !se.ok) throw new Error("markets");
		const brand = await createBrand(
			db,
			{ name: "CampoBet", marketIds: [dk.value.id, se.value.id] },
			editor,
		);
		if (!brand.ok) throw new Error(brand.message);
		const marketsOf = async () =>
			(await listBrands(db))
				.find((b) => b.id === brand.value.id)
				?.marketIds.sort();
		expect(await marketsOf()).toEqual([dk.value.id, se.value.id].sort());

		// A rename without markets leaves them.
		expect(
			(
				await updateBrand(
					db,
					{ id: brand.value.id, revision: 1, name: "Campobet" },
					editor,
				)
			).ok,
		).toBe(true);
		expect(await marketsOf()).toHaveLength(2);

		// A stale save changes nothing, markets included.
		const stale = await updateBrand(
			db,
			{ id: brand.value.id, revision: 1, name: "X", marketIds: [] },
			editor,
		);
		expect(stale.ok).toBe(false);
		expect(await marketsOf()).toHaveLength(2);

		expect(
			(
				await updateBrand(
					db,
					{
						id: brand.value.id,
						revision: 2,
						name: "Campobet",
						marketIds: [se.value.id],
					},
					editor,
				)
			).ok,
		).toBe(true);
		expect(await marketsOf()).toEqual([se.value.id]);
	});
});
