import { beforeEach, describe, expect, it } from "vitest";
import {
	brandOptions,
	cardsFor,
	winLines,
} from "#/features/disclaimers/compose";
import { offerInput } from "#/features/disclaimers/schemas";
import { createTestD1 } from "../../../test/d1";
import {
	createBrand,
	createMarket,
	deleteBrand,
	deleteMarket,
} from "./catalog.server";
import {
	adCompliance,
	approveDisclaimer,
	createDisclaimer,
	offerTermsFor,
} from "./compliance.server";
import {
	deleteBrandDisclaimer,
	getDisclaimerLibrary,
	saveBrandDisclaimer,
	saveOffer,
} from "./disclaimer-library.server";

const editor = "admin@example.com";
let db: D1Database;
let roId: string;
let donId: string;
let topbetId: string;

const approved = async (
	marketId: string,
	channel: "osmm" | "psmm",
	body: string,
	variant = "default",
) => {
	const d = await createDisclaimer(
		db,
		{ marketId, channel, variant, body, badgeFileId: null },
		editor,
	);
	if (!d.ok) throw new Error(d.message);
	await approveDisclaimer(db, { id: d.value.id, revision: 1 }, editor);
};

const id = <T extends { id: string }>(r: { ok: boolean; value?: T }) =>
	r.ok && r.value ? r.value.id : "";

beforeEach(async () => {
	db = createTestD1();
	roId = id(await createMarket(db, { code: "ro", name: "Romania" }, editor));
	donId = id(await createBrand(db, { name: "Don RO" }, editor));
	topbetId = id(await createBrand(db, { name: "TopBet" }, editor));
	await approved(roId, "osmm", "L1234101W001500 ♣ JOACĂ RESPONSABIL");
	await approved(roId, "psmm", "L1234101W001500 ♣ JOACĂ RESPONSABIL");
});

describe("a brand's own disclaimer", () => {
	it("replaces the market's only in that brand's ads", async () => {
		const own = await saveBrandDisclaimer(
			db,
			{
				marketId: roId,
				brandId: topbetId,
				channel: "psmm",
				variant: "default",
				body: "L1254520W001667 ♣ JOACĂ RESPONSABIL",
			},
			editor,
		);
		expect(own.ok).toBe(true);
		expect((await adCompliance(db, roId, "psmm", topbetId)).variants).toEqual([
			{ variant: "default", body: "L1254520W001667 ♣ JOACĂ RESPONSABIL" },
		]);
		// Other brands, other channels and no brand keep the market's.
		for (const [channel, brand] of [
			["psmm", donId],
			["osmm", topbetId],
			["psmm", null],
		] as const)
			expect(
				(await adCompliance(db, roId, channel, brand)).variants[0].body,
			).toBe("L1234101W001500 ♣ JOACĂ RESPONSABIL");
		expect(await offerTermsFor(db, roId, topbetId)).toBe(
			"L1254520W001667 ♣ JOACĂ RESPONSABIL",
		);
		expect(await offerTermsFor(db, roId, donId)).toBe(
			"L1234101W001500 ♣ JOACĂ RESPONSABIL",
		);
		// Removing it goes back to the market's.
		await deleteBrandDisclaimer(db, own.ok ? own.value.id : "");
		expect(
			(await adCompliance(db, roId, "psmm", topbetId)).variants[0].body,
		).toBe("L1234101W001500 ♣ JOACĂ RESPONSABIL");
	});

	it("refuses a stale edit and a second text for the same channel", async () => {
		const input = {
			marketId: roId,
			brandId: topbetId,
			channel: "osmm" as const,
			variant: "default",
			body: "A",
		};
		const first = await saveBrandDisclaimer(db, input, editor);
		const again = await saveBrandDisclaimer(db, input, editor);
		expect(again).toMatchObject({ ok: false, code: "duplicate" });
		const ownId = first.ok ? first.value.id : "";
		const edit = { ...input, id: ownId, revision: 1, body: "B" };
		expect((await saveBrandDisclaimer(db, edit, editor)).ok).toBe(true);
		expect(await saveBrandDisclaimer(db, edit, editor)).toMatchObject({
			ok: false,
			code: "conflict",
		});
	});

	it("keeps brands and markets with their own texts or offers from being deleted", async () => {
		await saveBrandDisclaimer(
			db,
			{
				marketId: roId,
				brandId: topbetId,
				channel: "osmm",
				variant: "default",
				body: "A",
			},
			editor,
		);
		expect(await deleteBrand(db, topbetId)).toMatchObject({
			ok: false,
			code: "in_use",
		});
		const market = await deleteMarket(db, roId);
		expect(market.ok).toBe(false);
		expect(market.ok ? [] : market.details).toContain(
			"Brand disclaimer: TopBet OSMM",
		);
	});
});

describe("welcome offers", () => {
	it("keeps casino terms in the PSMM disclaimer and one offer per brand and product", () => {
		expect(
			offerInput.safeParse({
				marketId: roId,
				brandId: null,
				product: "casino",
				offer: "100%",
				terms: "Own terms",
				note: null,
			}).success,
		).toBe(false);
	});

	it("shows a brand's offer, else every brand's, with the brand's own terms", async () => {
		await saveOffer(
			db,
			{
				marketId: roId,
				brandId: null,
				product: "sport",
				offer: "100% până la 500 RON",
				terms: null,
				note: null,
			},
			editor,
		);
		await saveOffer(
			db,
			{
				marketId: roId,
				brandId: topbetId,
				product: "casino",
				offer: "Bonus de bun Venit\n100% până la 3.000 RON + 400 RG",
				terms: null,
				note: null,
			},
			editor,
		);
		const dup = await saveOffer(
			db,
			{
				marketId: roId,
				brandId: topbetId,
				product: "casino",
				offer: "Again",
				terms: null,
				note: null,
			},
			editor,
		);
		expect(dup).toMatchObject({ ok: false, code: "duplicate" });
		await saveBrandDisclaimer(
			db,
			{
				marketId: roId,
				brandId: topbetId,
				channel: "psmm",
				variant: "default",
				body: "L1254520W001667 ♣ JOACĂ RESPONSABIL",
			},
			editor,
		);

		const { markets, brands } = await getDisclaimerLibrary(db);
		const ro = markets.find((m) => m.id === roId);
		if (!ro) throw new Error("no market");
		expect(brandOptions(ro, brands).map((o) => o.name)).toEqual([
			"TopBet",
			"Other brands",
		]);

		const topbet = cardsFor(ro, topbetId);
		expect(topbet.map((c) => c.kind)).toEqual(["none", "casino", "sport"]);
		const casino = topbet[1];
		expect(casino.offer?.offer).toContain("3.000 RON");
		expect(casino.texts[0]).toMatchObject({
			body: "L1254520W001667 ♣ JOACĂ RESPONSABIL",
		});
		expect(casino.texts[0].own).not.toBeNull();
		// Sport: every brand's offer, terms from the brand's PSMM text.
		expect(topbet[2].offer?.brandId).toBeNull();
		expect(topbet[2].texts[0].body).toContain("L1254520W001667");

		const other = cardsFor(ro, null);
		expect(other[1].offer).toBeNull();
		expect(other[1].texts[0]).toMatchObject({
			body: "L1234101W001500 ♣ JOACĂ RESPONSABIL",
			own: null,
		});
	});

	it("shows a market without welcome offers one disclaimer for everything", async () => {
		await db
			.prepare(
				`INSERT INTO market_rules (market_id, rules, notes, revision, created_at, updated_at, updated_by)
				VALUES (?, '["no_welcome_offer"]', '', 1, 'now', 'now', ?)`,
			)
			.bind(roId, editor)
			.run();
		const { markets } = await getDisclaimerLibrary(db);
		const ro = markets.find((m) => m.id === roId);
		if (!ro) throw new Error("no market");
		expect(ro.noWelcomeOffer).toBe(true);
		const cards = cardsFor(ro, null);
		expect(cards.map((c) => c.kind)).toEqual(["none"]);
		expect(cards[0].channels).toEqual(["OSMM", "PSMM"]);
	});
});

describe("the win on the slot", () => {
	const now = "2026-11-13T00:00:00.000Z";
	const win = (
		channel: string,
		shows: number,
		min: number | null,
		max: number | null,
	) =>
		db
			.prepare(
				`INSERT INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(roId, channel, shows, min, max, now, now, editor)
			.run();

	it("shows each channel's limit in the market's amounts, YouTube with OSMM", async () => {
		await db
			.prepare(
				`INSERT INTO market_locales (market_id, language, currency, amount_pattern, thousands_separator, decimal_separator, updated_at, updated_by)
				VALUES (?, 'ro', 'RON', '{amount} lei', '.', ',', ?, ?)`,
			)
			.bind(roId, now, editor)
			.run();
		await win("osmm", 1, null, 1000);
		await win("psmm", 0, null, null);
		const ro = (await getDisclaimerLibrary(db)).markets[0];
		expect(winLines(ro)).toEqual([
			{
				channels: ["OSMM", "YouTube"],
				showsWin: true,
				text: "Up to 1.000 lei",
			},
			{ channels: ["PSMM"], showsWin: false, text: "No win amount" },
		]);
	});

	it("shares one line when the channels agree, and says when none is set", async () => {
		const ro = (await getDisclaimerLibrary(db)).markets[0];
		expect(winLines(ro)).toEqual([
			{
				channels: ["OSMM", "PSMM", "YouTube"],
				showsWin: true,
				text: "No limit set",
			},
		]);
		await win("osmm", 1, 900, 1000);
		await win("psmm", 1, 900, 1000);
		const set = (await getDisclaimerLibrary(db)).markets[0];
		expect(winLines(set)[0].text).toBe("900 to 1000");
	});
});

describe("a market's warning box", () => {
	it("gives ads the warnings in order, and keeps them out of the texts a person picks", async () => {
		const esId = id(
			await createMarket(db, { code: "es", name: "Spain" }, editor),
		);
		await approved(esId, "osmm", "Juega con responsabilidad.", "spanish");
		await approved(
			esId,
			"osmm",
			"Segunda\nSolo para mayores de 18 años · www.juegoseguro.es",
			"warning-2",
		);
		await approved(
			esId,
			"osmm",
			"Primera\nSolo para mayores de 18 años · www.juegoseguro.es",
			"warning-1",
		);
		// PSMM and YouTube without their own texts share OSMM's, box included.
		for (const channel of ["osmm", "psmm", "pgm"] as const) {
			const ad = await adCompliance(db, esId, channel);
			expect(ad.variants.map((v) => v.variant)).toEqual(["spanish"]);
			expect(ad.warnings).toEqual([
				{
					message: "Primera",
					footer: "Solo para mayores de 18 años · www.juegoseguro.es",
				},
				{
					message: "Segunda",
					footer: "Solo para mayores de 18 años · www.juegoseguro.es",
				},
			]);
		}
		// A market without such texts has no box.
		expect((await adCompliance(db, roId, "osmm")).warnings).toEqual([]);
		// The Disclaimers page still lists them for copying.
		const library = await getDisclaimerLibrary(db);
		const es = library.markets.find((m) => m.code === "es");
		expect(es?.texts.map((t) => t.variant).sort()).toEqual([
			"spanish",
			"warning-1",
			"warning-2",
		]);
	});
});
