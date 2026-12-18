import { beforeEach, describe, expect, it } from "vitest";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import {
	deleteComplianceFile,
	uploadComplianceFile,
} from "../storage/brand-files.server";
import { getAiLabel, uploadAiLabel } from "../storage/shared-compliance.server";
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
	deleteDisclaimer,
	getCompliance,
	moveComplianceFile,
	newDisclaimerVersion,
	pickDisclaimer,
	setMarketAiLabel,
	updateDisclaimer,
} from "./compliance.server";

const editor = "admin@example.com";
const limits = { maxBytes: 1024 * 1024 };
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let dkId: string;
let seId: string;

const png = () => {
	const b = new Uint8Array(64);
	b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	return b;
};

const badge = async (marketId: string) => {
	const r = await uploadComplianceFile(
		db,
		bucket,
		{ marketId, filename: "spillemyndigheden.png", bytes: png() },
		editor,
		limits,
	);
	return r.ok ? r.value.id : "";
};

const base = () => ({
	marketId: dkId,
	channel: "osmm" as const,
	variant: "default",
	body: "18+. Spil ansvarligt. Stopspillet.dk.",
	badgeFileId: null as string | null,
});

const dk = async () => (await getCompliance(db)).find((m) => m.id === dkId);

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	const dkm = await createMarket(db, { code: "dk", name: "Denmark" }, editor);
	dkId = dkm.ok ? dkm.value.id : "";
	const sem = await createMarket(db, { code: "se", name: "Sweden" }, editor);
	seId = sem.ok ? sem.value.id : "";
});

describe("licence badges", () => {
	it("stores badges per market under their own key prefix", async () => {
		await badge(dkId);
		const market = await dk();
		expect(market?.badges).toHaveLength(1);
		expect(market?.badges[0].previewUrl).toMatch(/^\/media\/compliance\//);
		expect([...bucket.objects.keys()][0]).toMatch(`compliance/${dkId}/`);
		const se = (await getCompliance(db)).find((m) => m.id === seId);
		expect(se?.badges).toHaveLength(0);
	});

	it("blocks deleting a badge a disclaimer uses", async () => {
		const id = await badge(dkId);
		await createDisclaimer(db, { ...base(), badgeFileId: id }, editor);
		const blocked = await deleteComplianceFile(db, bucket, id);
		expect(blocked).toMatchObject({ ok: false, code: "in_use" });
		expect(blocked.ok ? [] : blocked.details).toEqual(["Disclaimer: OSMM v1"]);
	});
});

describe("disclaimers", () => {
	it("versions drafts, approves one at a time and retires the old one", async () => {
		const v1 = await createDisclaimer(db, base(), editor);
		const v1Id = v1.ok ? v1.value.id : "";
		expect(
			(await approveDisclaimer(db, { id: v1Id, revision: 1 }, editor)).ok,
		).toBe(true);
		expect(
			(
				await updateDisclaimer(
					db,
					{ id: v1Id, revision: 2, body: "x", badgeFileId: null },
					editor,
				)
			).ok,
		).toBe(false);

		const v2 = await newDisclaimerVersion(db, v1Id, editor);
		const v2Id = v2.ok ? v2.value.id : "";
		expect((await createDisclaimer(db, base(), editor)).ok).toBe(false);
		await updateDisclaimer(
			db,
			{
				id: v2Id,
				revision: 1,
				body: "18+. Spil ansvarligt. ROFUS.",
				badgeFileId: null,
			},
			editor,
		);
		await approveDisclaimer(db, { id: v2Id, revision: 2 }, editor);

		const market = await dk();
		expect(
			market?.disclaimers.map((d) => [d.version, d.status, d.body]),
		).toEqual([
			[2, "approved", "18+. Spil ansvarligt. ROFUS."],
			[1, "retired", "18+. Spil ansvarligt. Stopspillet.dk."],
		]);
	});

	it("rejects unknown placeholders and another market's badge", async () => {
		const bad = await createDisclaimer(
			db,
			{ ...base(), body: "Bonus {offer_pct} up to {bonus_max}" },
			editor,
		);
		expect(bad).toMatchObject({ ok: false, code: "validation" });
		const swedish = await badge(seId);
		const wrong = await createDisclaimer(
			db,
			{ ...base(), badgeFileId: swedish },
			editor,
		);
		expect(wrong).toMatchObject({ ok: false, code: "validation" });
	});

	it("only deletes drafts, blocks deleting the market and leaves brands alone", async () => {
		const brand = await createBrand(db, { name: "Betinia" }, editor);
		const v1 = await createDisclaimer(db, base(), editor);
		const id = v1.ok ? v1.value.id : "";
		await approveDisclaimer(db, { id, revision: 1 }, editor);
		expect((await deleteDisclaimer(db, id)).ok).toBe(false);
		expect(await deleteMarket(db, dkId)).toMatchObject({
			ok: false,
			code: "in_use",
		});
		expect((await deleteBrand(db, brand.ok ? brand.value.id : "")).ok).toBe(
			true,
		);
	});
});

describe("what ads show", () => {
	it("shows every badge in order and the shared AI label where it applies", async () => {
		const first = await badge(dkId);
		const second = await badge(dkId);
		// Move the second badge first.
		expect(
			(await moveComplianceFile(db, { id: second, direction: "earlier" })).ok,
		).toBe(true);
		const order = async () => (await dk())?.badges.map((b) => b.id) ?? [];
		expect(await order()).toEqual([second, first]);
		// Moving past the end changes nothing.
		await moveComplianceFile(db, { id: second, direction: "earlier" });
		expect(await order()).toEqual([second, first]);

		// One AI label for all markets; a new upload replaces it.
		const label = await uploadAiLabel(
			db,
			bucket,
			{ filename: "ai.png", bytes: png() },
			editor,
			limits,
		);
		expect(label.ok).toBe(true);
		const replaced = await uploadAiLabel(
			db,
			bucket,
			{ filename: "ai-2.png", bytes: png() },
			editor,
			limits,
		);
		expect(replaced.ok).toBe(true);
		expect((await getAiLabel(db))?.original_filename).toBe("ai-2.png");
		expect(
			[...bucket.objects.keys()].filter((k) =>
				k.startsWith("compliance/shared/"),
			),
		).toHaveLength(1);

		// Only markets that use it get it.
		let ad = await adCompliance(db, dkId, "osmm");
		expect(ad.badges).toHaveLength(2);
		expect(ad.usesAiLabel).toBe(false);
		expect(ad.aiLabel).toBeNull();
		await setMarketAiLabel(db, { marketId: dkId, on: true });
		ad = await adCompliance(db, dkId, "osmm");
		expect(ad.usesAiLabel).toBe(true);
		expect(ad.aiLabel?.object_key).toMatch(/^compliance\/shared\//);
		expect((await adCompliance(db, seId, "osmm")).aiLabel).toBeNull();
	});

	it("lets PSMM share the OSMM disclaimer when it has none of its own", async () => {
		const osmm = await createDisclaimer(
			db,
			{ ...base(), variant: "english" },
			editor,
		);
		if (!osmm.ok) throw new Error(osmm.message);
		await approveDisclaimer(db, { id: osmm.value.id, revision: 1 }, editor);
		expect((await adCompliance(db, dkId, "psmm")).variants).toEqual([
			{ variant: "english", body: base().body },
		]);
		const psmm = await createDisclaimer(
			db,
			{ ...base(), channel: "psmm", body: "18+. Bonus terms." },
			editor,
		);
		if (!psmm.ok) throw new Error(psmm.message);
		await approveDisclaimer(db, { id: psmm.value.id, revision: 1 }, editor);
		// Its own disclaimer, once approved, replaces the shared one.
		expect((await adCompliance(db, dkId, "psmm")).variants).toEqual([
			{ variant: "default", body: "18+. Bonus terms." },
		]);
		// OSMM never borrows the PSMM one.
		expect(
			(await adCompliance(db, dkId, "osmm")).variants.map((v) => v.variant),
		).toEqual(["english"]);
	});

	it("lets YouTube PGM use the OSMM disclaimers until it has its own, with the market's badges", async () => {
		const badgeId = await badge(dkId);
		const osmm = await createDisclaimer(db, base(), editor);
		if (!osmm.ok) throw new Error(osmm.message);
		await approveDisclaimer(db, { id: osmm.value.id, revision: 1 }, editor);
		const psmm = await createDisclaimer(
			db,
			{ ...base(), channel: "psmm", body: "18+. Bonus terms." },
			editor,
		);
		if (!psmm.ok) throw new Error(psmm.message);
		await approveDisclaimer(db, { id: psmm.value.id, revision: 1 }, editor);
		const shared = await adCompliance(db, dkId, "pgm");
		// OSMM's, never PSMM's offer terms.
		expect(shared.variants).toEqual([
			{ variant: "default", body: base().body },
		]);
		expect(shared.badges).toHaveLength(1);

		// PGM's own texts: versioned and approved like the others, kept apart.
		const v1 = await createDisclaimer(
			db,
			{
				...base(),
				channel: "pgm",
				body: "18+. YouTube.",
				badgeFileId: badgeId,
			},
			editor,
		);
		if (!v1.ok) throw new Error(v1.message);
		expect(
			(await createDisclaimer(db, { ...base(), channel: "pgm" }, editor)).ok,
		).toBe(false);
		expect(
			(
				await updateDisclaimer(
					db,
					{
						id: v1.value.id,
						revision: 1,
						body: "18+. YouTube PGM.",
						badgeFileId: null,
					},
					editor,
				)
			).ok,
		).toBe(true);
		// A draft isn't shown.
		expect((await adCompliance(db, dkId, "pgm")).variants[0].body).toBe(
			base().body,
		);
		await approveDisclaimer(db, { id: v1.value.id, revision: 2 }, editor);
		expect((await adCompliance(db, dkId, "pgm")).variants).toEqual([
			{ variant: "default", body: "18+. YouTube PGM." },
		]);
		// OSMM and PSMM keep theirs.
		expect((await adCompliance(db, dkId, "osmm")).variants[0].body).toBe(
			base().body,
		);
		expect((await adCompliance(db, dkId, "psmm")).variants[0].body).toBe(
			"18+. Bonus terms.",
		);
		const v2 = await newDisclaimerVersion(db, v1.value.id, editor);
		if (!v2.ok) throw new Error(v2.message);
		const pgm = (await dk())?.disclaimers.filter((d) => d.channel === "pgm");
		expect(pgm?.map((d) => [d.version, d.status])).toEqual([
			[2, "draft"],
			[1, "approved"],
		]);
		expect((await deleteDisclaimer(db, v2.value.id)).ok).toBe(true);
		expect((await deleteDisclaimer(db, v1.value.id)).ok).toBe(false);
		// The market keeps its PGM text as a dependency.
		const blocked = await deleteMarket(db, dkId);
		expect(blocked.ok ? [] : blocked.details).toContain("Disclaimer: PGM v1");
	});

	it("reads PGM as OSMM's before migration 0046, and says the update is needed", async () => {
		db = createTestD1({ before: "0046" });
		const market = await createMarket(
			db,
			{ code: "no", name: "Norway" },
			editor,
		);
		if (!market.ok) throw new Error(market.message);
		const osmm = await createDisclaimer(
			db,
			{ ...base(), marketId: market.value.id },
			editor,
		);
		if (!osmm.ok) throw new Error(osmm.message);
		await approveDisclaimer(db, { id: osmm.value.id, revision: 1 }, editor);
		expect((await adCompliance(db, market.value.id, "pgm")).variants).toEqual([
			{ variant: "default", body: base().body },
		]);
		expect(
			(await getCompliance(db)).find((m) => m.id === market.value.id)
				?.disclaimers,
		).toHaveLength(1);
		expect(
			await createDisclaimer(
				db,
				{ ...base(), marketId: market.value.id, channel: "pgm" },
				editor,
			),
		).toMatchObject({ ok: false, code: "upstream" });
	});

	it("picks the campaign's language, else the standard disclaimer", () => {
		const variants = [
			{ variant: "default", body: "A" },
			{ variant: "spanish", body: "B" },
		];
		expect(pickDisclaimer(variants, "spanish")?.body).toBe("B");
		expect(pickDisclaimer(variants, "french")?.body).toBe("A");
		expect(pickDisclaimer(variants, null)?.body).toBe("A");
		expect(pickDisclaimer([], "spanish")).toBeNull();
	});
});
