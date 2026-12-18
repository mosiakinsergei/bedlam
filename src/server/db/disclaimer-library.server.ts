import type { WinRule } from "#/features/automation/win-limits";
import type { DisclaimerText } from "#/features/compliance/disclaimer-texts";
import { parseRuleIds } from "#/features/compliance/rules";
import type {
	BrandDisclaimerInput,
	OfferInput,
	Product,
} from "#/features/disclaimers/schemas";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import {
	isForeignKeyFailure,
	isUniqueFailure,
	newId,
	nowIso,
	unlessMissing,
} from "./util.server";

/**
 * The Disclaimers page (everyone): every market's approved disclaimers,
 * badges, brands' own texts and welcome offers, for copying into work made
 * outside Bedlam. Only approved texts; drafts and history stay in admin.
 */

export interface LibraryBadge {
	id: string;
	label: string;
	filename: string;
	width: number | null;
	height: number | null;
	previewUrl: string | null;
	downloadUrl: string;
}

export interface LibraryOffer {
	id: string;
	brandId: string | null;
	product: Product;
	offer: string;
	terms: string | null;
	note: string | null;
	revision: number;
}

export interface LibraryBrandText extends DisclaimerText {
	id: string;
	brandId: string;
	revision: number;
}

export interface LibraryMarket {
	id: string;
	code: string;
	name: string;
	usesAiLabel: boolean;
	/** The market allows no welcome offer at all (Ontario). */
	noWelcomeOffer: boolean;
	badges: LibraryBadge[];
	/** Approved texts: OSMM, PSMM and PGM's own. */
	texts: DisclaimerText[];
	brandTexts: LibraryBrandText[];
	offers: LibraryOffer[];
	/** The win the slot may show, per channel; null where no rule is set. */
	win: { osmm: WinRule | null; psmm: WinRule | null };
	/** The market's "win never above the welcome offer" rule is on. */
	winWithinOffer: boolean;
	/** How the market writes an amount; null without a locale. */
	amountFormat: {
		amountPattern: string;
		thousandsSeparator: string;
		decimalSeparator: string;
	} | null;
}

export async function getDisclaimerLibrary(db: D1Database) {
	const [markets, files, texts, pgm, rules, brands, wins, locales] =
		await Promise.all([
			db
				.prepare(
					"SELECT id, code, name, ai_label FROM markets ORDER BY name COLLATE NOCASE, id",
				)
				.all<{ id: string; code: string; name: string; ai_label: number }>(),
			db
				.prepare(
					`SELECT id, market_id, display_label, original_filename, width, height, inline_preview, revision
				FROM compliance_files WHERE kind = 'badge' ORDER BY market_id, display_order, id`,
				)
				.all<{
					id: string;
					market_id: string;
					display_label: string;
					original_filename: string;
					width: number | null;
					height: number | null;
					inline_preview: number;
					revision: number;
				}>(),
			db
				.prepare(
					"SELECT market_id, channel, variant, body FROM disclaimers WHERE status = 'approved'",
				)
				.all<DisclaimerText & { market_id: string }>(),
			unlessMissing(
				async () =>
					(
						await db
							.prepare(
								"SELECT market_id, 'pgm' AS channel, variant, body FROM pgm_disclaimers WHERE status = 'approved'",
							)
							.all<DisclaimerText & { market_id: string }>()
					).results,
			),
			db
				.prepare("SELECT market_id, rules FROM market_rules")
				.all<{ market_id: string; rules: string }>(),
			db
				.prepare(
					"SELECT id, name FROM brands WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE, id",
				)
				.all<{ id: string; name: string }>(),
			db
				.prepare(
					"SELECT market_id, channel, shows_win, min_amount, max_amount FROM win_limits",
				)
				.all<{
					market_id: string;
					channel: "osmm" | "psmm";
					shows_win: number;
					min_amount: number | null;
					max_amount: number | null;
				}>(),
			db
				.prepare(
					"SELECT market_id, amount_pattern, thousands_separator, decimal_separator FROM market_locales",
				)
				.all<{
					market_id: string;
					amount_pattern: string;
					thousands_separator: string;
					decimal_separator: string;
				}>(),
		]);
	const winFor = (marketId: string, channel: "osmm" | "psmm") => {
		const w = wins.results.find(
			(r) => r.market_id === marketId && r.channel === channel,
		);
		return w
			? { showsWin: w.shows_win === 1, min: w.min_amount, max: w.max_amount }
			: null;
	};
	const withinOffer = new Set(
		rules.results
			.filter((r) => parseRuleIds(r.rules).includes("win_within_offer"))
			.map((r) => r.market_id),
	);
	const [brandTexts, offers] = await Promise.all([
		unlessMissing(
			async () =>
				(
					await db
						.prepare(
							"SELECT id, market_id, brand_id, channel, variant, body, revision FROM brand_disclaimers ORDER BY channel, variant",
						)
						.all<{
							id: string;
							market_id: string;
							brand_id: string;
							channel: "osmm" | "psmm";
							variant: string;
							body: string;
							revision: number;
						}>()
				).results,
		),
		unlessMissing(
			async () =>
				(
					await db
						.prepare(
							"SELECT id, market_id, brand_id, product, offer, terms, note, revision FROM market_offers ORDER BY product",
						)
						.all<{
							id: string;
							market_id: string;
							brand_id: string | null;
							product: Product;
							offer: string;
							terms: string | null;
							note: string | null;
							revision: number;
						}>()
				).results,
		),
	]);
	const noOffer = new Set(
		rules.results
			.filter((r) => parseRuleIds(r.rules).includes("no_welcome_offer"))
			.map((r) => r.market_id),
	);
	const list: LibraryMarket[] = markets.results.map((m) => ({
		id: m.id,
		code: m.code,
		name: m.name,
		usesAiLabel: m.ai_label === 1,
		noWelcomeOffer: noOffer.has(m.id),
		win: { osmm: winFor(m.id, "osmm"), psmm: winFor(m.id, "psmm") },
		winWithinOffer: withinOffer.has(m.id),
		amountFormat: (() => {
			const l = locales.results.find((r) => r.market_id === m.id);
			return l
				? {
						amountPattern: l.amount_pattern,
						thousandsSeparator: l.thousands_separator,
						decimalSeparator: l.decimal_separator,
					}
				: null;
		})(),
		badges: files.results
			.filter((f) => f.market_id === m.id)
			.map((f) => {
				const base = `/media/compliance/${f.id}`;
				return {
					id: f.id,
					label: f.display_label,
					filename: f.original_filename,
					width: f.width,
					height: f.height,
					previewUrl: f.inline_preview
						? `${base}?variant=inline&v=${f.revision}`
						: null,
					downloadUrl: `${base}?v=${f.revision}`,
				};
			}),
		texts: [...texts.results, ...pgm]
			.filter((t) => t.market_id === m.id)
			.map(({ channel, variant, body }) => ({ channel, variant, body })),
		brandTexts: brandTexts
			.filter((t) => t.market_id === m.id)
			.map((t) => ({
				id: t.id,
				brandId: t.brand_id,
				channel: t.channel,
				variant: t.variant,
				body: t.body,
				revision: t.revision,
			})),
		offers: offers
			.filter((o) => o.market_id === m.id)
			.map((o) => ({
				id: o.id,
				brandId: o.brand_id,
				product: o.product,
				offer: o.offer,
				terms: o.terms,
				note: o.note,
				revision: o.revision,
			})),
	}));
	return { markets: list, brands: brands.results };
}

/**
 * The approved casino welcome offer a brand's PSMM campaigns in a market
 * start with: the brand's own, else every brand's; none before 0057.
 */
export async function approvedCasinoOffer(
	db: D1Database,
	marketId: string,
	brandId: string,
): Promise<string | null> {
	const [row] = await unlessMissing(
		async () =>
			(
				await db
					.prepare(
						`SELECT offer FROM market_offers
						WHERE market_id = ? AND product = 'casino' AND (brand_id = ? OR brand_id IS NULL)
						ORDER BY brand_id IS NULL LIMIT 1`,
					)
					.bind(marketId, brandId)
					.all<{ offer: string }>()
			).results,
	);
	return row?.offer ?? null;
}

const DUPLICATE_OFFER =
	"That market already has this offer for the brand. Edit the one shown.";

/** Adds or changes a welcome offer; a stale revision is refused. */
export async function saveOffer(
	db: D1Database,
	input: OfferInput,
	editor: string,
): Promise<Result<{ id: string }>> {
	const now = nowIso();
	try {
		if (!input.id) {
			const id = newId();
			await db
				.prepare(
					`INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					id,
					input.marketId,
					input.brandId,
					input.product,
					input.offer,
					input.terms,
					input.note,
					now,
					now,
					editor,
				)
				.run();
			return ok({ id });
		}
		const result = await db
			.prepare(
				`UPDATE market_offers SET brand_id = ?, product = ?, offer = ?, terms = ?, note = ?,
					revision = revision + 1, updated_at = ?, updated_by = ?
				WHERE id = ? AND market_id = ? AND revision = ?`,
			)
			.bind(
				input.brandId,
				input.product,
				input.offer,
				input.terms,
				input.note,
				now,
				editor,
				input.id,
				input.marketId,
				input.revision ?? 0,
			)
			.run();
		return result.meta.changes
			? ok({ id: input.id })
			: fail("conflict", CONFLICT_MESSAGE);
	} catch (error) {
		if (isUniqueFailure(error)) return fail("duplicate", DUPLICATE_OFFER);
		if (isForeignKeyFailure(error))
			return fail("not_found", "The market or brand no longer exists.");
		throw error;
	}
}

export async function deleteOffer(db: D1Database, id: string): Promise<Result> {
	const result = await db
		.prepare("DELETE FROM market_offers WHERE id = ?")
		.bind(id)
		.run();
	return result.meta.changes ? ok() : fail("not_found", "Offer not found.");
}

/** Adds or changes a brand's own disclaimer in a market. */
export async function saveBrandDisclaimer(
	db: D1Database,
	input: BrandDisclaimerInput,
	editor: string,
): Promise<Result<{ id: string }>> {
	const now = nowIso();
	try {
		if (!input.id) {
			const id = newId();
			await db
				.prepare(
					`INSERT INTO brand_disclaimers (id, market_id, brand_id, channel, variant, body, created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					id,
					input.marketId,
					input.brandId,
					input.channel,
					input.variant,
					input.body,
					now,
					now,
					editor,
				)
				.run();
			return ok({ id });
		}
		const result = await db
			.prepare(
				`UPDATE brand_disclaimers SET body = ?, revision = revision + 1, updated_at = ?, updated_by = ?
				WHERE id = ? AND market_id = ? AND brand_id = ? AND channel = ? AND variant = ? AND revision = ?`,
			)
			.bind(
				input.body,
				now,
				editor,
				input.id,
				input.marketId,
				input.brandId,
				input.channel,
				input.variant,
				input.revision ?? 0,
			)
			.run();
		return result.meta.changes
			? ok({ id: input.id })
			: fail("conflict", CONFLICT_MESSAGE);
	} catch (error) {
		if (isUniqueFailure(error))
			return fail(
				"duplicate",
				"The brand already has its own text for this channel and language. Edit that one.",
			);
		if (isForeignKeyFailure(error))
			return fail("not_found", "The market or brand no longer exists.");
		throw error;
	}
}

export async function deleteBrandDisclaimer(
	db: D1Database,
	id: string,
): Promise<Result> {
	const result = await db
		.prepare("DELETE FROM brand_disclaimers WHERE id = ?")
		.bind(id)
		.run();
	return result.meta.changes
		? ok()
		: fail("not_found", "Brand disclaimer not found.");
}
