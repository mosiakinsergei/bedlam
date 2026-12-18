import {
	type BadgeSizes,
	parseBadgeSizes,
} from "#/features/automation/badge-sizes";
import {
	disclaimerPlaceholders,
	type Version,
} from "#/features/automation/formats";
import type {
	ComplianceFileView,
	DisclaimerView,
} from "#/features/automation/types";
import {
	type DisclaimerText,
	resolveVariants,
} from "#/features/compliance/disclaimer-texts";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { isWarningVariant, warningTextOf } from "#/render/warning-box";
import {
	clearGuards,
	guard,
	isGuardFailure,
	isMissingSchema,
	isUniqueFailure,
	newId,
	nowIso,
	unlessMissing,
} from "./util.server";

/**
 * Where a version's disclaimers are kept: OSMM and PSMM in `disclaimers`,
 * PGM in `pgm_disclaimers` (0046), which has no channel column. `same` is
 * the condition for one market, variant and (outside PGM) channel.
 */
function store(channel: Version) {
	return channel === "pgm"
		? {
				table: "pgm_disclaimers",
				same: "market_id = ? AND variant = ?",
				params: (marketId: string, variant: string) => [marketId, variant],
			}
		: {
				table: "disclaimers",
				same: "market_id = ? AND channel = ? AND variant = ?",
				params: (marketId: string, variant: string) => [
					marketId,
					channel,
					variant,
				],
			};
}

interface StoredDisclaimer {
	market_id: string;
	channel: Version;
	variant: string;
	body: string;
	status: string;
	badge_file_id: string | null;
	ai_label_file_id: string | null;
}

/** A disclaimer by id, from whichever table holds it. */
async function findDisclaimer(db: D1Database, id: string) {
	const row = await db
		.prepare("SELECT * FROM disclaimers WHERE id = ?")
		.bind(id)
		.first<StoredDisclaimer>();
	if (row) return row;
	const [pgm] = await unlessMissing(async () => {
		const found = await db
			.prepare("SELECT *, 'pgm' AS channel FROM pgm_disclaimers WHERE id = ?")
			.bind(id)
			.first<StoredDisclaimer>();
		return found ? [found] : [];
	});
	return pgm ?? null;
}

const PGM_NOT_READY =
	"PGM disclaimers need the database update (migration 0046) first.";

/**
 * Market compliance for the ad-automation pilot: licence badges and versioned
 * disclaimers. Both belong to a market and apply to every brand.
 */

export interface MarketCompliance {
	id: string;
	code: string;
	name: string;
	/** European market: campaigns can switch the shared AI label on. */
	usesAiLabel: boolean;
	/** How large the badges show in each format. */
	badgeSizes: BadgeSizes;
	badges: ComplianceFileView[];
	disclaimers: DisclaimerView[];
}

export async function getCompliance(db: D1Database) {
	const [markets, files, disclaimers] = await db.batch([
		db.prepare(
			"SELECT id, code, name, ai_label, badge_sizes FROM markets ORDER BY name COLLATE NOCASE, id",
		),
		db.prepare(
			"SELECT * FROM compliance_files ORDER BY market_id, display_order, id",
		),
		db.prepare(
			"SELECT * FROM disclaimers ORDER BY market_id, channel, variant, version DESC",
		),
	]);
	// PGM's own texts, after OSMM and PSMM; none before migration 0046.
	const pgm = await unlessMissing(
		async () =>
			(
				await db
					.prepare(
						"SELECT *, 'pgm' AS channel FROM pgm_disclaimers ORDER BY market_id, variant, version DESC",
					)
					.all<Record<string, unknown>>()
			).results,
	);
	const byMarket = new Map<string, MarketCompliance>(
		(
			markets.results as {
				id: string;
				code: string;
				name: string;
				ai_label: number;
				badge_sizes: string | null;
			}[]
		).map((m) => [
			m.id,
			{
				id: m.id,
				code: m.code,
				name: m.name,
				usesAiLabel: m.ai_label === 1,
				badgeSizes: parseBadgeSizes(m.badge_sizes),
				badges: [],
				disclaimers: [],
			},
		]),
	);
	for (const r of files.results as Record<string, unknown>[]) {
		const base = `/media/compliance/${r.id}`;
		byMarket.get(r.market_id as string)?.badges.push({
			id: r.id as string,
			kind: "badge",
			label: r.display_label as string,
			filename: r.original_filename as string,
			mimeType: r.mime_type as string,
			byteSize: r.byte_size as number,
			width: (r.width as number | null) ?? null,
			height: (r.height as number | null) ?? null,
			revision: r.revision as number,
			previewUrl: r.inline_preview
				? `${base}?variant=inline&v=${r.revision}`
				: null,
			downloadUrl: `${base}?v=${r.revision}`,
		});
	}
	for (const r of [
		...(disclaimers.results as Record<string, unknown>[]),
		...pgm,
	]) {
		byMarket.get(r.market_id as string)?.disclaimers.push({
			id: r.id as string,
			marketId: r.market_id as string,
			channel: r.channel as Version,
			variant: r.variant as string,
			body: r.body as string,
			badgeFileId: (r.badge_file_id as string | null) ?? null,
			aiLabelFileId: (r.ai_label_file_id as string | null) ?? null,
			version: r.version as number,
			status: r.status as DisclaimerView["status"],
			approvedBy: (r.approved_by as string | null) ?? null,
			approvedAt: (r.approved_at as string | null) ?? null,
			updatedAt: r.updated_at as string,
			updatedBy: r.updated_by as string,
			revision: r.revision as number,
		});
	}
	return [...byMarket.values()];
}

export async function getComplianceFileForMedia(db: D1Database, id: string) {
	return db
		.prepare(
			"SELECT object_key, original_filename, mime_type, inline_preview FROM compliance_files WHERE id = ?",
		)
		.bind(id)
		.first<{
			object_key: string;
			original_filename: string;
			mime_type: string;
			inline_preview: number;
		}>();
}

async function checkBadge(
	db: D1Database,
	marketId: string,
	badgeFileId: string | null,
	what = "licence badges",
): Promise<Result | null> {
	if (!badgeFileId) return null;
	const badge = await db
		.prepare(
			"SELECT 1 AS ok FROM compliance_files WHERE id = ? AND market_id = ? AND kind = 'badge'",
		)
		.bind(badgeFileId, marketId)
		.first();
	return badge
		? null
		: fail("validation", `Pick one of this market's ${what}.`);
}

/** The badge and the AI label must both be this market's images. */
async function checkImages(
	db: D1Database,
	marketId: string,
	input: { badgeFileId: string | null; aiLabelFileId?: string | null },
) {
	return (
		(await checkBadge(db, marketId, input.badgeFileId)) ??
		(await checkBadge(db, marketId, input.aiLabelFileId ?? null, "images"))
	);
}

function checkBody(body: string): Result | null {
	const { unknown } = disclaimerPlaceholders(body);
	return unknown.length > 0
		? fail(
				"validation",
				`Unknown placeholder: ${unknown.map((p) => `{${p}}`).join(", ")}.`,
			)
		: null;
}

/** Creates a draft. Its version follows the highest existing one for the same market, channel and variant. */
export async function createDisclaimer(
	db: D1Database,
	input: {
		marketId: string;
		channel: Version;
		variant: string;
		body: string;
		badgeFileId: string | null;
		aiLabelFileId?: string | null;
	},
	editor: string,
): Promise<Result<{ id: string }>> {
	const { table, same, params } = store(input.channel);
	const scope = params(input.marketId, input.variant);
	const market = await db
		.prepare("SELECT 1 AS ok FROM markets WHERE id = ?")
		.bind(input.marketId)
		.first();
	if (!market) return fail("validation", "Pick a market.");
	const bad =
		checkBody(input.body) ?? (await checkImages(db, input.marketId, input));
	if (bad && !bad.ok) return bad;
	let draft: number | null;
	try {
		draft = await db
			.prepare(
				`SELECT version FROM ${table} WHERE ${same} AND status = 'draft'`,
			)
			.bind(...scope)
			.first<number>("version");
	} catch (error) {
		if (isMissingSchema(error)) return fail("upstream", PGM_NOT_READY);
		throw error;
	}
	if (draft !== null)
		return fail(
			"duplicate",
			`Version ${draft} of this disclaimer is still a draft. Edit or approve it instead.`,
		);
	const id = newId();
	const now = nowIso();
	try {
		const pgm = input.channel === "pgm";
		await db
			.prepare(
				`INSERT INTO ${table} (id, market_id, ${pgm ? "" : "channel, "}variant, body, badge_file_id,
					ai_label_file_id, version, status, created_at, updated_at, updated_by)
				VALUES (?, ?, ${pgm ? "" : "?, "}?, ?, ?, ?,
					(SELECT COALESCE(MAX(version), 0) + 1 FROM ${table} WHERE ${same}),
					'draft', ?, ?, ?)`,
			)
			.bind(
				id,
				input.marketId,
				...(pgm ? [] : [input.channel]),
				input.variant,
				input.body.trim(),
				input.badgeFileId,
				input.aiLabelFileId ?? null,
				...scope,
				now,
				now,
				editor,
			)
			.run();
	} catch (error) {
		if (isUniqueFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok({ id });
}

/** Only drafts can change; approved text is fixed so every render can be traced to it. */
export async function updateDisclaimer(
	db: D1Database,
	input: {
		id: string;
		revision: number;
		body: string;
		badgeFileId: string | null;
		aiLabelFileId?: string | null;
	},
	editor: string,
): Promise<Result> {
	const row = await findDisclaimer(db, input.id);
	if (!row) return fail("not_found", "Disclaimer not found.");
	const { table } = store(row.channel);
	if (row.status !== "draft")
		return fail(
			"validation",
			"Approved and retired versions can't change. Start a new version instead.",
		);
	const bad =
		checkBody(input.body) ?? (await checkImages(db, row.market_id, input));
	if (bad && !bad.ok) return bad;
	try {
		await db.batch([
			guard(
				db,
				`EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND revision = ? AND status = 'draft')`,
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE ${table} SET body = ?, badge_file_id = ?, ai_label_file_id = ?,
						revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(
					input.body.trim(),
					input.badgeFileId,
					input.aiLabelFileId ?? null,
					nowIso(),
					editor,
					input.id,
				),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

/** Approves a draft and retires the version it replaces, atomically. */
export async function approveDisclaimer(
	db: D1Database,
	input: { id: string; revision: number },
	editor: string,
): Promise<Result> {
	const row = await findDisclaimer(db, input.id);
	if (!row) return fail("not_found", "Disclaimer not found.");
	const { table, same, params } = store(row.channel);
	const now = nowIso();
	try {
		await db.batch([
			guard(
				db,
				`EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND revision = ? AND status = 'draft')`,
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE ${table} SET status = 'retired', revision = revision + 1, updated_at = ?, updated_by = ?
					WHERE ${same} AND status = 'approved'`,
				)
				.bind(now, editor, ...params(row.market_id, row.variant)),
			db
				.prepare(
					`UPDATE ${table} SET status = 'approved', approved_by = ?, approved_at = ?,
						revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(editor, now, now, editor, input.id),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

/** Starts a new draft from an approved or retired version's text. */
export async function newDisclaimerVersion(
	db: D1Database,
	id: string,
	editor: string,
): Promise<Result<{ id: string }>> {
	const row = await findDisclaimer(db, id);
	if (!row) return fail("not_found", "Disclaimer not found.");
	return createDisclaimer(
		db,
		{
			marketId: row.market_id,
			channel: row.channel,
			variant: row.variant,
			body: row.body,
			badgeFileId: row.badge_file_id,
			aiLabelFileId: row.ai_label_file_id,
		},
		editor,
	);
}

/** Deletes a draft. Approved and retired versions are kept as the audit trail. */
export async function deleteDisclaimer(
	db: D1Database,
	id: string,
): Promise<Result> {
	const row = await findDisclaimer(db, id);
	if (!row) return ok();
	if (row.status !== "draft")
		return fail(
			"validation",
			"Only drafts can be deleted. Approved and retired versions are kept as a record.",
		);
	await db
		.prepare(
			`DELETE FROM ${store(row.channel).table} WHERE id = ? AND status = 'draft'`,
		)
		.bind(id)
		.run();
	return ok();
}

// What ads show ----------------------------------------------------------------

interface ImageRow {
	object_key: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
}

/**
 * Everything an ad in a market and version shows for compliance: the
 * approved disclaimer variants (one per language, "default" first; PSMM
 * and YouTube PGM without their own use the OSMM ones, as markets like
 * Spain share one), every badge of the market in order, all shown
 * together, and the shared AI label when the market uses it (European
 * markets). Badges belong to the market, so every version shows them.
 * With `brandId`, the brand's own texts in the market (a licence that
 * differs per brand, 0057) replace the market's for their language.
 */
export async function adCompliance(
	db: D1Database,
	marketId: string,
	channel: Version,
	brandId?: string | null,
) {
	const [variants, badges, label, markets] = await db.batch([
		db
			.prepare(
				`SELECT channel, variant, body FROM disclaimers
				WHERE market_id = ? AND channel IN (?, 'osmm') AND status = 'approved'
				ORDER BY variant = 'default' DESC, variant`,
			)
			// PGM's own texts come from their table below; OSMM's are its fallback.
			.bind(marketId, channel === "pgm" ? "osmm" : channel),
		db
			.prepare(
				`SELECT object_key, mime_type, byte_size, width, height FROM compliance_files
				WHERE market_id = ? AND kind = 'badge' ORDER BY display_order, id`,
			)
			.bind(marketId),
		db
			.prepare(
				`SELECT s.object_key, s.mime_type, s.byte_size, s.width, s.height
				FROM shared_compliance_files s JOIN markets m ON m.id = ? AND m.ai_label = 1
				WHERE s.kind = 'ai_label'`,
			)
			.bind(marketId),
		db
			.prepare("SELECT ai_label, badge_sizes FROM markets WHERE id = ?")
			.bind(marketId),
	]);
	const market = markets.results[0] as
		| { ai_label: number; badge_sizes: string | null }
		| undefined;
	const all = variants.results as {
		channel: Version;
		variant: string;
		body: string;
	}[];
	const pgmOwn =
		channel === "pgm"
			? await unlessMissing(
					async () =>
						(
							await db
								.prepare(
									`SELECT variant, body FROM pgm_disclaimers
								WHERE market_id = ? AND status = 'approved'
								ORDER BY variant = 'default' DESC, variant`,
								)
								.bind(marketId)
								.all<{ variant: string; body: string }>()
						).results,
				)
			: [];
	const brand = brandId ? await brandDisclaimers(db, marketId, brandId) : [];
	// Texts named `warning-…` are the market's warning box (Spain), shown in
	// turn by every ad, not a text a person picks: the channel's own, else
	// OSMM's, in name order.
	const boxed = (c: Version) =>
		all
			.filter((v) => v.channel === c && isWarningVariant(v.variant))
			.sort((a, b) => (a.variant < b.variant ? -1 : 1))
			.map((v) => warningTextOf(v.body));
	const warnings = channel === "pgm" ? [] : boxed(channel);
	return {
		variants: resolveVariants(channel, all, pgmOwn, brand).filter(
			(v) => !isWarningVariant(v.variant),
		),
		warnings: warnings.length ? warnings : boxed("osmm"),
		badges: badges.results as unknown as ImageRow[],
		aiLabel: (label.results[0] as unknown as ImageRow | undefined) ?? null,
		/** Whether the market uses the AI label at all. */
		usesAiLabel: market?.ai_label === 1,
		/** How large the badges show in each format. */
		badgeSizes: parseBadgeSizes(market?.badge_sizes),
	};
}

/** A brand's own disclaimers in a market; none before migration 0057. */
export function brandDisclaimers(
	db: D1Database,
	marketId: string,
	brandId: string,
) {
	return unlessMissing(
		async () =>
			(
				await db
					.prepare(
						"SELECT channel, variant, body FROM brand_disclaimers WHERE market_id = ? AND brand_id = ?",
					)
					.bind(marketId, brandId)
					.all<DisclaimerText>()
			).results,
	);
}

/**
 * The terms behind a market's welcome offer: the PSMM text in "default",
 * the brand's when it has one.
 */
export async function offerTermsFor(
	db: D1Database,
	marketId: string,
	brandId: string | null,
) {
	const own = brandId ? await brandDisclaimers(db, marketId, brandId) : [];
	const brand = own.find(
		(v) => v.channel === "psmm" && v.variant === "default",
	);
	if (brand) return brand.body;
	const row = await db
		.prepare(
			"SELECT body FROM disclaimers WHERE market_id = ? AND channel = 'psmm' AND variant = 'default' AND status = 'approved'",
		)
		.bind(marketId)
		.first<{ body: string }>();
	return row?.body ?? null;
}

/** How large a market's badges show in each format; {} is the template's size. */
export async function setBadgeSizes(
	db: D1Database,
	input: { marketId: string; sizes: BadgeSizes },
): Promise<Result> {
	const empty = Object.keys(input.sizes).length === 0;
	const result = await db
		.prepare("UPDATE markets SET badge_sizes = ? WHERE id = ?")
		.bind(empty ? null : JSON.stringify(input.sizes), input.marketId)
		.run();
	return result.meta.changes ? ok() : fail("not_found", "Market not found.");
}

/** The campaign's language variant if approved, else "default", else any. */
export function pickDisclaimer(
	variants: { variant: string; body: string }[],
	wanted: string | null | undefined,
) {
	return variants.find((v) => v.variant === wanted) ?? variants[0] ?? null;
}

/** Whether a market's campaigns can switch the shared AI label on. */
export async function setMarketAiLabel(
	db: D1Database,
	input: { marketId: string; on: boolean },
): Promise<Result> {
	const result = await db
		.prepare("UPDATE markets SET ai_label = ? WHERE id = ?")
		.bind(input.on ? 1 : 0, input.marketId)
		.run();
	return result.meta.changes ? ok() : fail("not_found", "Market not found.");
}

/**
 * Moves a badge one place earlier or later. Badges show in this order on
 * every ad of the market; the order is rewritten as 0, 1, 2… on each move.
 */
export async function moveComplianceFile(
	db: D1Database,
	input: { id: string; direction: "earlier" | "later" },
): Promise<Result> {
	const file = await db
		.prepare("SELECT market_id FROM compliance_files WHERE id = ?")
		.bind(input.id)
		.first<{ market_id: string }>();
	if (!file) return fail("not_found", "Badge not found.");
	const { results } = await db
		.prepare(
			"SELECT id FROM compliance_files WHERE market_id = ? AND kind = 'badge' ORDER BY display_order, id",
		)
		.bind(file.market_id)
		.all<{ id: string }>();
	const ids = results.map((r) => r.id);
	const at = ids.indexOf(input.id);
	const to = input.direction === "earlier" ? at - 1 : at + 1;
	if (to < 0 || to >= ids.length) return ok();
	[ids[at], ids[to]] = [ids[to], ids[at]];
	await db.batch(
		ids.map((id, i) =>
			db
				.prepare("UPDATE compliance_files SET display_order = ? WHERE id = ?")
				.bind(i, id),
		),
	);
	return ok();
}
