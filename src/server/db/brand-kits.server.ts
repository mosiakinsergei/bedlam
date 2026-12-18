import {
	type BrandFileKind,
	kindFromStored,
} from "#/features/automation/brand-files";
import {
	channelsOf,
	checkZones,
	parseZones,
	type Zones,
} from "#/features/automation/formats";
import type { LetterCase, TextRole } from "#/features/automation/schemas";
import type {
	AdFormatView,
	BrandFileView,
	MarketLocaleView,
	TextStyleView,
} from "#/features/automation/types";
import { parseBrandOfferLayouts } from "#/features/campaigns/static";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import {
	clearGuards,
	guard,
	isGuardFailure,
	isUniqueFailure,
	newId,
	nowIso,
} from "./util.server";

/** Brand kits, market locales and ad formats for campaigns. */

// Views ---------------------------------------------------------------------

interface BrandFileRow {
	id: string;
	kind: string;
	variant: string | null;
	purpose: string | null;
	display_label: string;
	original_filename: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
	inline_preview: number;
	revision: number;
}

function toFileView(r: BrandFileRow): BrandFileView {
	const base = `/media/brand/${r.id}`;
	return {
		id: r.id,
		kind: kindFromStored(r.kind, r.variant, r.purpose) as BrandFileKind,
		label: r.display_label,
		filename: r.original_filename,
		mimeType: r.mime_type,
		byteSize: r.byte_size,
		width: r.width,
		height: r.height,
		revision: r.revision,
		previewUrl: r.inline_preview
			? `${base}?variant=inline&v=${r.revision}`
			: null,
		downloadUrl: `${base}?v=${r.revision}`,
	};
}

function parseGradient(value: string | null): string[] | null {
	if (!value) return null;
	try {
		const parsed = JSON.parse(value);
		return Array.isArray(parsed) ? parsed.map(String) : null;
	} catch {
		return null;
	}
}

/**
 * The brand's panel colour (#rrggbb) for the Resizer's YouTube layout; null
 * when none is set, and until migration 0059 has run on this database.
 */
export async function getBrandPanelColor(
	db: D1Database,
	brandId: string,
): Promise<string | null> {
	try {
		const row = await db
			.prepare("SELECT panel_color FROM brands WHERE id = ?")
			.bind(brandId)
			.first<{ panel_color: string | null }>();
		return row?.panel_color ?? null;
	} catch {
		return null;
	}
}

export async function setBrandPanelColor(
	db: D1Database,
	input: { id: string; color: string | null },
	editor: string,
): Promise<Result> {
	try {
		const done = await db
			.prepare(
				"UPDATE brands SET panel_color = ?, updated_at = ?, updated_by = ? WHERE id = ?",
			)
			.bind(input.color, nowIso(), editor, input.id)
			.run();
		if (!done.meta.changes) return fail("not_found", "Brand not found.");
	} catch (error) {
		if (String(error).includes("panel_color"))
			return fail(
				"validation",
				"The panel colour can't be saved yet: migration 0059 hasn't run on this database.",
			);
		throw error;
	}
	return ok();
}

export async function getBrandKit(db: D1Database, brandId: string) {
	const [brand, files, styles] = await db.batch([
		db
			.prepare(
				"SELECT id, name, archived_at, revision, offer_layouts FROM brands WHERE id = ?",
			)
			.bind(brandId),
		db
			.prepare(
				"SELECT * FROM brand_files WHERE brand_id = ? ORDER BY kind, display_order, id",
			)
			.bind(brandId),
		db
			.prepare(
				"SELECT * FROM text_styles WHERE brand_id = ? ORDER BY role, name COLLATE NOCASE",
			)
			.bind(brandId),
	]);
	const b = brand.results[0] as
		| {
				id: string;
				name: string;
				archived_at: string | null;
				revision: number;
				offer_layouts: string | null;
		  }
		| undefined;
	if (!b) return null;
	const panelColor = await getBrandPanelColor(db, brandId);
	return {
		brand: {
			id: b.id,
			name: b.name,
			archived: b.archived_at !== null,
			revision: b.revision,
			/** The offer layouts its ads use, the first the default; null: all. */
			offerLayouts: parseBrandOfferLayouts(b.offer_layouts),
			/** The side panel of its wide Resizer ads; null: a neutral near-black. */
			panelColor,
		},
		files: (files.results as BrandFileRow[]).map(toFileView),
		styles: (styles.results as Record<string, unknown>[]).map(
			(r): TextStyleView => ({
				id: r.id as string,
				role: r.role as TextRole,
				name: r.name as string,
				fontFileId: (r.font_file_id as string | null) ?? null,
				fontWeight: r.font_weight as number,
				fontSize: r.font_size as number,
				color: r.color as string,
				gradient: parseGradient(r.gradient as string | null),
				letterCase: r.letter_case as LetterCase,
				letterSpacing: r.letter_spacing as number,
				lineHeight: r.line_height as number,
				strokeColor: (r.stroke_color as string | null) ?? null,
				strokeWidth: r.stroke_width as number,
				glowColor: (r.glow_color as string | null) ?? null,
				glowBlur: r.glow_blur as number,
				shadowColor: (r.shadow_color as string | null) ?? null,
				shadowY: r.shadow_y as number,
				shadowBlur: r.shadow_blur as number,
				revision: r.revision as number,
			}),
		),
	};
}
export type BrandKit = NonNullable<Awaited<ReturnType<typeof getBrandKit>>>;

/** Counts per brand for the Brands list. */
export async function brandKitCounts(db: D1Database) {
	const { results } = await db
		.prepare(
			`SELECT b.id,
				(SELECT COUNT(*) FROM brand_files f WHERE f.brand_id = b.id) AS files,
				(SELECT COUNT(*) FROM text_styles s WHERE s.brand_id = b.id) AS styles
			FROM brands b`,
		)
		.all<{ id: string; files: number; styles: number }>();
	return Object.fromEntries(results.map((r) => [r.id, r]));
}

export async function getBrandFileForMedia(db: D1Database, id: string) {
	return db
		.prepare(
			"SELECT object_key, original_filename, mime_type, inline_preview FROM brand_files WHERE id = ?",
		)
		.bind(id)
		.first<{
			object_key: string;
			original_filename: string;
			mime_type: string;
			inline_preview: number;
		}>();
}

// Text styles ----------------------------------------------------------------

export interface TextStyleFields {
	role: TextRole;
	name: string;
	fontFileId: string | null;
	fontWeight: number;
	fontSize: number;
	color: string;
	gradient: string[] | null;
	letterCase: LetterCase;
	letterSpacing: number;
	lineHeight: number;
	strokeColor: string | null;
	strokeWidth: number;
	glowColor: string | null;
	glowBlur: number;
	shadowColor: string | null;
	shadowY: number;
	shadowBlur: number;
}

async function checkFont(
	db: D1Database,
	brandId: string,
	fontFileId: string | null,
): Promise<Result | null> {
	if (!fontFileId) return null;
	const font = await db
		.prepare(
			"SELECT 1 AS ok FROM brand_files WHERE id = ? AND brand_id = ? AND kind = 'font'",
		)
		.bind(fontFileId, brandId)
		.first();
	return font ? null : fail("validation", "Pick one of this brand's fonts.");
}

const styleValues = (s: TextStyleFields) => [
	s.role,
	s.name.trim(),
	s.fontFileId,
	s.fontWeight,
	s.fontSize,
	s.color,
	s.gradient ? JSON.stringify(s.gradient) : null,
	s.letterCase,
	s.letterSpacing,
	s.lineHeight,
	s.strokeColor,
	s.strokeWidth,
	s.glowColor,
	s.glowBlur,
	s.shadowColor,
	s.shadowY,
	s.shadowBlur,
];

const DUPLICATE_STYLE = "This brand already has a text style with that name.";

export async function createTextStyle(
	db: D1Database,
	input: TextStyleFields & { brandId: string },
	editor: string,
): Promise<Result<{ id: string }>> {
	const bad = await checkFont(db, input.brandId, input.fontFileId);
	if (bad && !bad.ok) return bad;
	const id = newId();
	const now = nowIso();
	try {
		await db
			.prepare(
				`INSERT INTO text_styles (id, brand_id, role, name, font_file_id, font_weight, font_size, color,
					gradient, letter_case, letter_spacing, line_height, stroke_color, stroke_width, glow_color,
					glow_blur, shadow_color, shadow_y, shadow_blur, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(id, input.brandId, ...styleValues(input), now, now, editor)
			.run();
	} catch (error) {
		if (isUniqueFailure(error)) return fail("duplicate", DUPLICATE_STYLE);
		throw error;
	}
	return ok({ id });
}

export async function updateTextStyle(
	db: D1Database,
	input: TextStyleFields & { id: string; brandId: string; revision: number },
	editor: string,
): Promise<Result> {
	const bad = await checkFont(db, input.brandId, input.fontFileId);
	if (bad && !bad.ok) return bad;
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM text_styles WHERE id = ? AND brand_id = ? AND revision = ?)",
				input.id,
				input.brandId,
				input.revision,
			),
			db
				.prepare(
					`UPDATE text_styles SET role = ?, name = ?, font_file_id = ?, font_weight = ?, font_size = ?,
						color = ?, gradient = ?, letter_case = ?, letter_spacing = ?, line_height = ?,
						stroke_color = ?, stroke_width = ?, glow_color = ?, glow_blur = ?,
						shadow_color = ?, shadow_y = ?, shadow_blur = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(...styleValues(input), nowIso(), editor, input.id),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		if (isUniqueFailure(error)) return fail("duplicate", DUPLICATE_STYLE);
		throw error;
	}
	return ok();
}

export async function deleteTextStyle(
	db: D1Database,
	id: string,
): Promise<Result> {
	await db.prepare("DELETE FROM text_styles WHERE id = ?").bind(id).run();
	return ok();
}

// Formats and locales -----------------------------------------------------------

export async function getAutomationSettings(db: D1Database) {
	const [formats, markets] = await db.batch([
		db.prepare("SELECT * FROM ad_formats ORDER BY display_order, id"),
		db.prepare(
			`SELECT m.id, m.code, m.name, l.language, l.currency, l.amount_pattern, l.thousands_separator,
				l.decimal_separator, l.revision
			FROM markets m LEFT JOIN market_locales l ON l.market_id = m.id
			ORDER BY m.name COLLATE NOCASE, m.id`,
		),
	]);
	return {
		formats: (formats.results as Record<string, unknown>[]).map(
			(r): AdFormatView => ({
				id: r.id as string,
				name: r.name as string,
				width: r.width as number,
				height: r.height as number,
				zones: parseZones(r.zones),
				channels: channelsOf(r.id as string),
				revision: r.revision as number,
				updatedAt: r.updated_at as string,
				updatedBy: r.updated_by as string,
			}),
		),
		markets: (markets.results as Record<string, unknown>[]).map(
			(r): MarketLocaleView => ({
				marketId: r.id as string,
				code: r.code as string,
				name: r.name as string,
				locale:
					r.language === null
						? null
						: {
								language: r.language as string,
								currency: r.currency as string,
								amountPattern: r.amount_pattern as string,
								thousandsSeparator: r.thousands_separator as string,
								decimalSeparator: r.decimal_separator as string,
								revision: r.revision as number,
							},
			}),
		),
	};
}

export async function updateAdFormat(
	db: D1Database,
	input: { id: string; revision: number; zones: Zones },
	editor: string,
): Promise<Result> {
	const format = await db
		.prepare("SELECT width, height FROM ad_formats WHERE id = ?")
		.bind(input.id)
		.first<{ width: number; height: number }>();
	if (!format) return fail("not_found", "Format not found.");
	const problems = checkZones(input.zones, format.width, format.height);
	if (problems.length > 0)
		return fail("validation", "Some boxes don't fit the canvas.", problems);
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM ad_formats WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE ad_formats SET zones = ?, revision = revision + 1, updated_at = ?, updated_by = ?
					WHERE id = ?`,
				)
				.bind(JSON.stringify(input.zones), nowIso(), editor, input.id),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

/** Creates or updates a market's locale. `revision` is null when none exists yet. */
export async function saveMarketLocale(
	db: D1Database,
	input: {
		marketId: string;
		language: string;
		currency: string;
		amountPattern: string;
		thousandsSeparator: string;
		decimalSeparator: string;
		revision: number | null;
	},
	editor: string,
): Promise<Result> {
	const market = await db
		.prepare("SELECT 1 AS ok FROM markets WHERE id = ?")
		.bind(input.marketId)
		.first();
	if (!market) return fail("not_found", "Market not found.");
	const values = [
		input.language,
		input.currency,
		input.amountPattern,
		input.thousandsSeparator,
		input.decimalSeparator,
		nowIso(),
		editor,
	];
	try {
		if (input.revision === null) {
			await db
				.prepare(
					`INSERT INTO market_locales (language, currency, amount_pattern, thousands_separator,
						decimal_separator, updated_at, updated_by, market_id)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(...values, input.marketId)
				.run();
		} else {
			await db.batch([
				guard(
					db,
					"EXISTS (SELECT 1 FROM market_locales WHERE market_id = ? AND revision = ?)",
					input.marketId,
					input.revision,
				),
				db
					.prepare(
						`UPDATE market_locales SET language = ?, currency = ?, amount_pattern = ?,
							thousands_separator = ?, decimal_separator = ?, updated_at = ?, updated_by = ?,
							revision = revision + 1 WHERE market_id = ?`,
					)
					.bind(...values, input.marketId),
				clearGuards(db),
			]);
		}
	} catch (error) {
		if (isGuardFailure(error) || isUniqueFailure(error))
			return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}
