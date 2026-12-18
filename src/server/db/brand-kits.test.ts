import { beforeEach, describe, expect, it } from "vitest";
import { channelsOf } from "#/features/automation/formats";
import { createTestBucket, createTestD1 } from "../../../test/d1";
import { sweepStorageOrphans } from "../storage/assets.server";
import {
	deleteBrandFile,
	uploadBrandFile,
} from "../storage/brand-files.server";
import {
	createTextStyle,
	getAutomationSettings,
	getBrandKit,
	saveMarketLocale,
	updateAdFormat,
	updateTextStyle,
} from "./brand-kits.server";
import { createBrand, createMarket, deleteBrand } from "./catalog.server";

const editor = "admin@example.com";
const limits = { maxBytes: 1024 * 1024 };
let db: D1Database;
let bucket: ReturnType<typeof createTestBucket>;
let brandId: string;
let dkId: string;

const png = () => {
	const b = new Uint8Array(64);
	b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	return b;
};
const otf = () => {
	const b = new Uint8Array(64);
	b.set(new TextEncoder().encode("OTTO"));
	return b;
};

const style = {
	role: "headline" as const,
	name: "Headline",
	fontFileId: null,
	fontWeight: 800,
	fontSize: 96,
	color: "#FFFFFF",
	gradient: null,
	letterCase: "upper" as const,
	letterSpacing: 0,
	lineHeight: 1.1,
	strokeColor: null,
	strokeWidth: 0,
	glowColor: null,
	glowBlur: 0,
	shadowColor: null,
	shadowY: 0,
	shadowBlur: 0,
};

beforeEach(async () => {
	db = createTestD1();
	bucket = createTestBucket();
	const b = await createBrand(db, { name: "Betinia" }, editor);
	brandId = b.ok ? b.value.id : "";
	const m = await createMarket(db, { code: "dk", name: "Denmark" }, editor);
	dkId = m.ok ? m.value.id : "";
});

const upload = (
	kind: Parameters<typeof uploadBrandFile>[2]["kind"],
	bytes: Uint8Array,
	filename: string,
) =>
	uploadBrandFile(
		db,
		bucket,
		{ brandId, kind, filename, bytes },
		editor,
		limits,
	);

describe("brand files", () => {
	it("stores a logo and replaces it on a second upload", async () => {
		const first = await upload("logo_light", png(), "logo.png");
		expect(first.ok).toBe(true);
		const second = await upload("logo_light", png(), "logo-v2.png");
		expect(second.ok).toBe(true);
		const kit = await getBrandKit(db, brandId);
		const logos = kit?.files.filter((f) => f.kind === "logo_light") ?? [];
		expect(logos.map((l) => l.filename)).toEqual(["logo-v2.png"]);
		expect(bucket.objects.size).toBe(1);
		expect(
			await db.prepare("SELECT COUNT(*) AS n FROM storage_orphans").first("n"),
		).toBe(0);
	});

	it("keeps one free spins icon, stored as a brand badge (no migration)", async () => {
		expect((await upload("free_spins_icon", png(), "spins.png")).ok).toBe(true);
		expect((await upload("free_spins_icon", png(), "spins-2.png")).ok).toBe(
			true,
		);
		const svg = new TextEncoder().encode(
			'<svg xmlns="http://www.w3.org/2000/svg"></svg>',
		);
		// Drawn as a still beside text: PNG or WebP only.
		expect((await upload("free_spins_icon", svg, "spins.svg")).ok).toBe(false);
		const kit = await getBrandKit(db, brandId);
		const icons = kit?.files.filter((f) => f.kind === "free_spins_icon") ?? [];
		expect(icons.map((f) => f.filename)).toEqual(["spins-2.png"]);
		expect(
			await db
				.prepare("SELECT kind FROM brand_files WHERE brand_id = ?")
				.bind(brandId)
				.all<{ kind: string }>(),
		).toMatchObject({ results: [{ kind: "badge" }] });
	});

	it("keeps copy examples apart from reference ads", async () => {
		expect((await upload("reference", png(), "ad.png")).ok).toBe(true);
		expect((await upload("copy_example", png(), "copy-1.png")).ok).toBe(true);
		expect((await upload("copy_example", png(), "copy-2.png")).ok).toBe(true);
		const kit = await getBrandKit(db, brandId);
		const byKind = (k: string) =>
			kit?.files.filter((f) => f.kind === k).map((f) => f.filename);
		expect(byKind("reference")).toEqual(["ad.png"]);
		expect(byKind("copy_example")).toEqual(["copy-1.png", "copy-2.png"]);
	});

	it("rejects a file that doesn't fit the kind", async () => {
		const font = await upload("logo_light", otf(), "Brand.otf");
		expect(font.ok).toBe(false);
		const image = await upload("font", png(), "font.png");
		expect(image.ok).toBe(false);
		expect(bucket.objects.size).toBe(0);
	});

	it("keeps several fonts and blocks deleting one a style uses", async () => {
		const a = await upload("font", otf(), "Bold.otf");
		await upload("font", otf(), "Regular.otf");
		const fontId = a.ok ? a.value.id : "";
		await createTextStyle(
			db,
			{ ...style, brandId, fontFileId: fontId },
			editor,
		);
		const blocked = await deleteBrandFile(db, bucket, fontId);
		expect(blocked).toMatchObject({ ok: false, code: "in_use" });
		const kit = await getBrandKit(db, brandId);
		expect(kit?.files.filter((f) => f.kind === "font")).toHaveLength(2);
		expect(await deleteBrand(db, brandId)).toMatchObject({
			ok: false,
			code: "in_use",
		});
	});

	it("doesn't accept licence badges, which belong to markets", async () => {
		const badge = await uploadBrandFile(
			db,
			bucket,
			// @ts-expect-error badges are not a brand file kind
			{ brandId, kind: "badge", filename: "badge.png", bytes: png() },
			editor,
			limits,
		);
		expect(badge.ok).toBe(false);
	});

	it("leaves a recorded orphan when R2 fails, which the sweep keeps clear", async () => {
		bucket.failures.put = true;
		await expect(upload("reference", png(), "ref.png")).rejects.toThrow();
		bucket.failures.put = false;
		expect(
			await db.prepare("SELECT COUNT(*) AS n FROM brand_files").first("n"),
		).toBe(0);
		await upload("reference", png(), "ref.png");
		await sweepStorageOrphans(db, bucket, { olderThanMs: -1000 });
		expect(bucket.objects.size).toBe(1);
	});
});

describe("text styles", () => {
	it("requires a font from the same brand", async () => {
		const other = await createBrand(db, { name: "QuickCasino" }, editor);
		const font = await uploadBrandFile(
			db,
			bucket,
			{
				brandId: other.ok ? other.value.id : "",
				kind: "font",
				filename: "Q.otf",
				bytes: otf(),
			},
			editor,
			limits,
		);
		const result = await createTextStyle(
			db,
			{ ...style, brandId, fontFileId: font.ok ? font.value.id : "" },
			editor,
		);
		expect(result).toMatchObject({ ok: false, code: "validation" });
	});

	it("rejects duplicate names and stale revisions", async () => {
		const created = await createTextStyle(db, { ...style, brandId }, editor);
		const dup = await createTextStyle(db, { ...style, brandId }, editor);
		expect(dup).toMatchObject({ ok: false, code: "duplicate" });
		const id = created.ok ? created.value.id : "";
		const saved = await updateTextStyle(
			db,
			{ ...style, brandId, id, revision: 1, fontSize: 120 },
			editor,
		);
		expect(saved.ok).toBe(true);
		const stale = await updateTextStyle(
			db,
			{ ...style, brandId, id, revision: 1 },
			editor,
		);
		expect(stale).toMatchObject({ ok: false, code: "conflict" });
	});
});

describe("formats and locales", () => {
	it("lists the owner's formats first and 1200x628 as legacy", async () => {
		const { formats } = await getAutomationSettings(db);
		expect(formats.map((f) => [f.id, f.channels])).toEqual([
			["stories", ["osmm", "psmm"]],
			["reels", ["osmm", "psmm"]],
			["portrait", ["psmm"]],
			["square", ["psmm"]],
			["youtube", ["pgm"]],
			["landscape", []],
		]);
		expect(formats.every((f) => f.zones !== null)).toBe(true);
		const reels = formats[1].zones;
		expect(reels?.psmm?.offer).toBeNull();
		expect(reels?.psmm?.disclaimer).toEqual([170, 1362, 740, 118]);
		expect(formats[0].zones?.osmm?.brandLogo).toBe(false);
	});

	it("records the valid channels in the table as the app checks them", async () => {
		const { results } = await db
			.prepare("SELECT id, channels FROM ad_formats")
			.all<{ id: string; channels: string }>();
		for (const r of results)
			expect([r.id, JSON.parse(r.channels)]).toEqual([r.id, channelsOf(r.id)]);
	});

	it("rejects boxes outside the canvas", async () => {
		const { formats } = await getAutomationSettings(db);
		const square = formats.find((f) => f.id === "square");
		const psmm = square?.zones?.psmm;
		if (!square?.zones || !psmm) throw new Error("no zones");
		const result = await updateAdFormat(
			db,
			{
				id: "square",
				revision: square.revision,
				zones: {
					...square.zones,
					psmm: { ...psmm, disclaimer: [0, 1000, 1080, 135] },
				},
			},
			editor,
		);
		expect(result).toMatchObject({ ok: false, code: "validation" });
	});

	it("creates then updates a market locale with a revision check", async () => {
		const locale = {
			marketId: dkId,
			language: "da",
			currency: "DKK",
			amountPattern: "{amount} kr",
			thousandsSeparator: ".",
			decimalSeparator: ",",
		};
		expect(
			(await saveMarketLocale(db, { ...locale, revision: null }, editor)).ok,
		).toBe(true);
		expect(
			(await saveMarketLocale(db, { ...locale, revision: null }, editor)).ok,
		).toBe(false);
		expect(
			(await saveMarketLocale(db, { ...locale, revision: 1 }, editor)).ok,
		).toBe(true);
		const { markets } = await getAutomationSettings(db);
		expect(markets.find((m) => m.marketId === dkId)?.locale?.revision).toBe(2);
	});
});
