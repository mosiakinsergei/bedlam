import { z } from "zod";
import { badgeScaleFor } from "#/features/automation/badge-sizes";
import {
	formatsFor,
	parseZones,
	renderFormatOf,
	rulesChannel,
	type Version,
	validZones,
	versionOf,
} from "#/features/automation/formats";
import { showsWin } from "#/features/automation/win-limits";
import { offerParts } from "#/features/campaigns/approved-offer";
import { placeholderProblems } from "#/features/campaigns/placeholder";
import {
	brandLayouts,
	type CopyLines,
	copyLines,
	hasOffer,
	LOGO_KIND,
	type LogoVersion,
	type OfferInput,
	type OfferLayoutId,
	offerForBrand,
	offerLayoutFor,
	offerText,
	parseBrandOfferLayouts,
	parseStaticCopy,
	parseStaticSettings,
	type StaticCopy,
	type StaticSettings,
	staticTweaksFor,
} from "#/features/campaigns/static";
import {
	amountOf,
	copyProblems,
	hasRule,
	offerAllowed,
	visualRulesSentence,
} from "#/features/compliance/rules";
import type { ManifestAsset, ManifestBody } from "#/features/manifest/schema";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { FILE_PREFIX, fileName } from "#/render/spec";
import {
	ART_SIZE,
	artPlacement,
	expansionFor,
	leavesGaps,
	type StaticProps,
	type StaticRenderSpec,
	WIDE_ART_LEFT,
	WIDE_CANVAS,
} from "#/render/static";
import { type FormatId, isWideFormat, type RenderImage } from "#/render/types";
import { boxedFormat } from "#/render/warning-box";
import * as fal from "../ai/fal.server";
import {
	chatJson,
	generateImage,
	parseJsonReply,
	UpstreamError,
} from "../ai/openrouter.server";
import { winText } from "../ai/slot-input";
import { toDataUrl } from "../campaigns/prompt.server";
import {
	buildOfferMessages,
	buildStaticStartMessages,
	STATIC_ART_RULES,
	STATIC_SLOT_ART_RULES,
} from "../campaigns/static-prompt.server";
import { bestEffortDelete, stage, unstage } from "../storage/assets.server";
import {
	brandRender,
	type FileRow,
	type Renderer,
} from "./campaign-renders.server";
import {
	type AiDeps,
	approvedManifest,
	assetDataUrl,
	campaignModels,
	getModels,
	imageUrls,
	MAX_IMAGE_BYTES,
	OWN_ART_MODEL,
	referenceFor,
} from "./campaigns.server";
import {
	adCompliance,
	offerTermsFor,
	pickDisclaimer,
} from "./compliance.server";
import { approvedCasinoOffer } from "./disclaimer-library.server";
import { getMarketRules } from "./market-rules.server";
import { slotImageChoices } from "./slot-images.server";
import {
	clearGuards,
	guard,
	isGuardFailure,
	newId,
	nowIso,
} from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * The static part of a campaign (docs/design/static-campaigns.md): art in
 * three shapes from the image model, copy suggested in the brand's voice,
 * the editor's settings, and one still per ad format from the render Worker.
 */

/** The render Worker's static entry point (render/src/index.ts). */
export type StillRenderer = Pick<Renderer, "startStills">;

/** Stored image shapes; new art is always tall (older rows may be square or wide). */
type ArtShape = "tall" | "square" | "wide";

const CONCEPTS = 3;
/** Expands the picked art to 16:9 for YouTube (PGM), keeping its pixels. */
export const EXPAND_MODEL = "fal-ai/bria/expand";
/** Most art images a campaign keeps per shape. */
const MAX_IMAGES = 24;

interface ImageRow {
	id: string;
	campaign_id: string;
	shape: ArtShape;
	source: string;
	parent_id: string | null;
	request: string | null;
	model: string | null;
	prompt: string | null;
	object_key: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
	selected: number;
	created_at: string;
}

export interface ImageView {
	id: string;
	shape: ArtShape;
	source: string;
	parentId: string | null;
	request: string | null;
	mediaUrl: string;
	width: number | null;
	height: number | null;
	selected: boolean;
	/** The wide version Bria Expand made from its parent (16:9 for PGM). */
	expanded: boolean;
	/** The person's own art, uploaded in New campaign. */
	own: boolean;
	/** A person's change of another option: the model that made it. */
	editedWith: string | null;
	createdAt: string;
	/** Model and prompt, for admins only. */
	details: { model: string | null; prompt: string | null } | null;
}

const toImageView = (r: ImageRow, admin: boolean): ImageView => ({
	id: r.id,
	shape: r.shape,
	source: r.source,
	parentId: r.parent_id,
	request: r.request,
	mediaUrl: `/media/campaign-images/${r.id}`,
	width: r.width,
	height: r.height,
	selected: r.selected === 1,
	expanded: r.shape === "wide" && r.model === EXPAND_MODEL,
	own: r.model === OWN_ART_MODEL,
	editedWith: r.source === "edit" ? r.model : null,
	createdAt: r.created_at,
	details: admin ? { model: r.model, prompt: r.prompt } : null,
});

interface StaticCampaignRow {
	id: string;
	/** The character a person picked; null: the AI's choice. */
	hero_asset_id: string | null;
	/** Slot-led: the slot image a person picked; null: the first found. */
	slot_asset_id: string | null;
	win_amount: number;
	game_id: string;
	brand_id: string;
	market_id: string;
	channel: "osmm" | "psmm";
	channel_chosen: number;
	/** The YouTube PGM version (0046); absent before that migration. */
	pgm_at?: string | null;
	pgm_shown?: number | null;
	brief: string;
	focus: "character" | "slot" | null;
	starts_with: "static" | "video";
	static_copy: string | null;
	static_settings: string | null;
	ai_label: number;
	game_logo_id: string | null;
	revision: number;
	game_name: string;
	game_slug: string;
	provider_name: string;
	brand_name: string;
	market_code: string;
	market_name: string;
	language: string | null;
}

const STATIC_SELECT = `SELECT c.id, c.game_id, c.brand_id, c.market_id, c.channel, c.channel_chosen, c.brief, c.focus,
	c.starts_with, c.static_copy, c.static_settings, c.ai_label, c.game_logo_id, c.hero_asset_id,
	c.slot_asset_id, c.win_amount, c.revision,
	g.name AS game_name, g.slug AS game_slug, p.name AS provider_name, b.name AS brand_name,
	m.code AS market_code, m.name AS market_name, l.language,
	c.* -- with the PGM columns where migration 0046 has run
	FROM campaigns c JOIN games g ON g.id = c.game_id JOIN providers p ON p.id = g.provider_id
	JOIN brands b ON b.id = c.brand_id JOIN markets m ON m.id = c.market_id
	LEFT JOIN market_locales l ON l.market_id = c.market_id`;

async function campaignRow(db: D1Database, id: string) {
	return db
		.prepare(`${STATIC_SELECT} WHERE c.id = ?`)
		.bind(id)
		.first<StaticCampaignRow>();
}

async function imagesOf(db: D1Database, campaignId: string) {
	const { results } = await db
		.prepare(
			"SELECT * FROM campaign_images WHERE campaign_id = ? ORDER BY created_at DESC, id",
		)
		.bind(campaignId)
		.all<ImageRow>();
	return results;
}

const selectedOf = (images: ImageRow[], shape: ArtShape) =>
	images.find((i) => i.shape === shape && i.selected === 1) ?? null;

/** The newest wide expansion of a tall image (older AI recompositions don't count). */
const expansionOf = (images: ImageRow[], tall: ImageRow | null) =>
	tall
		? (images.find(
				(i) =>
					i.shape === "wide" &&
					i.parent_id === tall.id &&
					i.model === EXPAND_MODEL,
			) ?? null)
		: null;

// Page ------------------------------------------------------------------------

/** Everything the static tab shows. */
export async function getStaticPart(
	db: D1Database,
	campaignId: string,
	admin: boolean,
) {
	const row = await campaignRow(db, campaignId);
	if (!row) return null;
	const version = versionOf(row);
	const [images, variants, logos, gameLogos, market, sharedLabel, brand] =
		await Promise.all([
			imagesOf(db, campaignId),
			adCompliance(db, row.market_id, version, row.brand_id),
			db
				.prepare(
					"SELECT kind FROM brand_files WHERE brand_id = ? AND kind IN ('logo_light', 'logo_dark')",
				)
				.bind(row.brand_id)
				.all<{ kind: string }>(),
			gameLogoChoices(db, row.game_id),
			db
				.prepare("SELECT ai_label FROM markets WHERE id = ?")
				.bind(row.market_id)
				.first<{ ai_label: number }>(),
			db
				.prepare(
					"SELECT 1 AS ok FROM shared_compliance_files WHERE kind = 'ai_label'",
				)
				.first(),
			db
				.prepare("SELECT offer_layouts FROM brands WHERE id = ?")
				.bind(row.brand_id)
				.first<{ offer_layouts: string | null }>(),
		]);
	const kinds = new Set(logos.results.map((l) => l.kind));
	const settings = parseStaticSettings(row.static_settings);
	const stored = parseBrandOfferLayouts(brand?.offer_layouts ?? null);
	const offerLayouts = brandLayouts(stored);
	return {
		focus: row.focus,
		startsWith: row.starts_with,
		channel: row.channel,
		/** Whether a person chose OSMM or PSMM; files wait for it. */
		channelChosen: row.channel_chosen !== 0,
		/** The version shown: the channel, or YouTube PGM once added and picked. */
		version,
		/** Whether the campaign has the YouTube (PGM) version. */
		pgm: Boolean(row.pgm_at),
		copy: parseStaticCopy(row.static_copy),
		settings,
		/** The brand's own offer layouts, and the one in effect. */
		offerLayouts,
		offerLayout: offerLayoutFor(settings.offerLayout, stored),
		aiLabel: row.ai_label === 1,
		/** European markets: the campaign can switch the AI label on. */
		usesAiLabel: market?.ai_label === 1,
		/** PSMM where the market allows a welcome offer: the offer replaces the copy. */
		/** The market's rules, shown to people as a tooltip. */
		regulation: await getMarketRules(db, row.market_id),
		offerAllowed: offerAllowed(
			version,
			await getMarketRules(db, row.market_id),
		),
		/** Whether the shared AI label image is uploaded. */
		aiLabelUploaded: Boolean(sharedLabel),
		images: images.map((i) => toImageView(i, admin)),
		disclaimerVariants: variants.variants.map((v) => v.variant),
		logos: {
			light: kinds.has(LOGO_KIND.light),
			dark: kinds.has(LOGO_KIND.dark),
		},
		gameLogos,
		gameLogoId: gameLogos.some((l) => l.assetId === row.game_logo_id)
			? row.game_logo_id
			: null,
		/** Slot-led art: the game's slot images, and the person's pick. */
		slotImages: await slotImageChoices(db, row.game_id),
		slotAssetId: row.slot_asset_id,
		/** Whether this market shows a win amount, and the campaign's. */
		showsWin: showsWin(
			await getWinLimit(db, row.market_id, rulesChannel(version)),
		),
		winAmount: row.win_amount,
		renders: await getStaticRenders(db, campaignId),
	};
}

/** A person's pick of the slot image that slot-led art is built on. */
export async function setSlotImage(
	db: D1Database,
	input: { id: string; revision: number; slotAssetId: string | null },
	editor: string,
): Promise<Result> {
	const row = await campaignRow(db, input.id);
	if (!row) return fail("not_found", "Campaign not found.");
	if (
		input.slotAssetId &&
		!(await slotImageChoices(db, row.game_id)).some(
			(c) => c.assetId === input.slotAssetId,
		)
	)
		return fail("validation", "That isn't one of this game's slot images.");
	const result = await db
		.prepare(
			`UPDATE campaigns SET slot_asset_id = ?, revision = revision + 1, updated_at = ?, updated_by = ?
			WHERE id = ? AND revision = ?`,
		)
		.bind(input.slotAssetId, nowIso(), editor, input.id, input.revision)
		.run();
	return result.meta.changes === 1 ? ok() : fail("conflict", CONFLICT_MESSAGE);
}
export type StaticPart = NonNullable<Awaited<ReturnType<typeof getStaticPart>>>;

// Generation ------------------------------------------------------------------

const startReply = z.object({
	stills: z
		.array(
			z.object({
				idea: z.string().trim().max(120).optional(),
				prompt: z.string().trim().min(40).max(2000),
			}),
		)
		.min(CONCEPTS),
	copy: z.array(copyLines).min(1),
	offer: offerText.optional(),
	intros: z.array(z.string().trim().max(60)).max(6).optional(),
});

/**
 * The game's symbols to bring into the art, as its designers do: still-able
 * cut-outs with transparency, one per subject, signature (special) ones
 * first, then high, then low (the letters and numbers).
 */
export function artSymbols(manifest: ManifestBody, count: number) {
	const rank = (tier?: string) =>
		tier === "special" ? 0 : tier === "high" ? 1 : 2;
	const seen = new Set<string>();
	return manifest.assets
		.filter((a) => (a.role === "symbol" || a.role === "multiplier") && a.alpha)
		.sort((x, y) => rank(x.tier) - rank(y.tier))
		.filter((a) => !seen.has(a.subject) && Boolean(seen.add(a.subject)))
		.slice(0, count);
}

/** Roles that can be the hero of the art (never a logo, background or UI). */
const HERO_ROLES = new Set(["character", "symbol", "prop", "key_art"]);

/**
 * The hero asset for the art: a character, else a subject tagged for hooks,
 * else key art, else a high symbol.
 */
export function pickHero(manifest: ManifestBody): ManifestAsset | null {
	const a = manifest.assets;
	return (
		a.find((x) => x.role === "character" && x.alpha) ??
		a.find((x) => x.role === "character") ??
		a.find((x) => HERO_ROLES.has(x.role) && x.use_in.includes("hook")) ??
		a.find((x) => x.role === "key_art") ??
		a.find((x) => x.role === "symbol" && x.tier === "high") ??
		null
	);
}

/** Width and height from a PNG's header, or nulls. */
export function pngSize(bytes: Uint8Array) {
	if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50)
		return { width: null, height: null };
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { width: view.getUint32(16), height: view.getUint32(20) };
}

export async function storeImage(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	image: {
		shape: ArtShape;
		source: string;
		parentId?: string | null;
		request?: string | null;
		assetIds?: string[];
		model: string;
		prompt: string;
		bytes: Uint8Array;
		/** Make it the selected one of its shape. */
		select: boolean;
		mime?: "image/png" | "image/jpeg" | "image/webp";
		/** Sizes for formats whose header pngSize can't read. */
		width?: number;
		height?: number;
	},
) {
	const id = newId();
	const mime = image.mime ?? "image/png";
	const ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[
		mime
	];
	const key = `campaigns/${campaignId}/static/${id}.${ext}`;
	await stage(db, key, "campaign image pending").run();
	try {
		await bucket.put(key, image.bytes, {
			httpMetadata: { contentType: mime },
		});
	} catch (error) {
		await bestEffortDelete(db, bucket, [key]);
		throw error;
	}
	const { width, height } =
		mime === "image/png"
			? pngSize(image.bytes)
			: { width: image.width ?? null, height: image.height ?? null };
	const now = nowIso();
	await db.batch([
		...(image.select
			? [
					db
						.prepare(
							"UPDATE campaign_images SET selected = 0 WHERE campaign_id = ? AND shape = ?",
						)
						.bind(campaignId, image.shape),
				]
			: []),
		db
			.prepare(
				`INSERT INTO campaign_images (id, campaign_id, shape, source, parent_id, request, asset_ids,
					model, prompt, object_key, mime_type, byte_size, width, height, selected,
					created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				campaignId,
				image.shape,
				image.source,
				image.parentId ?? null,
				image.request ?? null,
				image.assetIds ? JSON.stringify(image.assetIds) : null,
				image.model,
				image.prompt,
				key,
				mime,
				image.bytes.byteLength,
				width,
				height,
				image.select ? 1 : 0,
				now,
				now,
				editor,
			),
		unstage(db, key),
	]);
	return id;
}

const KEY_MISSING =
	"Image generation isn't set up: add the OPENROUTER_API_KEY secret to the Worker.";

/**
 * The first results of a static campaign: three art options (tall) and three
 * copy options, from one request to the script model and three to the image
 * model. The first art option and copy option are picked to start with.
 */
export async function startStatic(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result<{ images: number }>> {
	if (!deps.openrouterKey) return fail("upstream", KEY_MISSING);
	const row = await campaignRow(db, campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	const existing = (await imagesOf(db, campaignId)).filter(
		(i) => i.shape === "tall",
	);
	// With the person's own art, the AI writes the copy only (owner,
	// 2026-10-15: the art they have is the art).
	const ownArt = existing.some((i) => i.model === OWN_ART_MODEL);
	const slotLed = !ownArt && row.focus === "slot";
	if (!ownArt && existing.length + CONCEPTS > MAX_IMAGES)
		return fail(
			"validation",
			`That's the full set: a campaign keeps ${MAX_IMAGES} art options at most. Pick one of these.`,
		);
	const manifest = await approvedManifest(db, row.game_id);
	if (!manifest)
		return fail(
			"validation",
			"This game's images aren't described yet. Upload them under Add content (the AI describes each one).",
		);
	// Slot-led: the person's slot image, else the first; it is what the
	// image model edits.
	let slotRef: { assetId: string; url: string } | null = null;
	if (slotLed) {
		const choices = await slotImageChoices(db, row.game_id);
		const slotId =
			choices.find((c) => c.assetId === row.slot_asset_id)?.assetId ??
			choices[0]?.assetId;
		if (!slotId)
			return fail(
				"validation",
				"This game has no image of its slot (a clean gameplay screenshot). Add one to its static assets.",
			);
		slotRef = await referenceFor(
			db,
			bucket,
			manifest.body,
			slotId,
			row.game_id,
			MAX_IMAGE_BYTES,
		);
		if (!slotRef)
			return fail(
				"validation",
				"The slot image can't be used (too large, or not a still image). Pick another.",
			);
	}
	// The person's pick, else the AI's; slot-led art has a character only
	// when a person picked one.
	const picked =
		manifest.body.assets.find((a) => a.assetId === row.hero_asset_id) ?? null;
	const hero = ownArt
		? null
		: slotLed
			? picked
			: (picked ?? pickHero(manifest.body));
	// The hero's asset, or a still version of it (not an animated GIF).
	const heroRef = hero
		? await referenceFor(
				db,
				bucket,
				manifest.body,
				hero.assetId,
				row.game_id,
				MAX_IMAGE_BYTES,
			)
		: null;
	const heroUrl = heroRef?.url ?? null;
	if (!ownArt && !slotLed && (!hero || !heroRef || !heroUrl))
		return fail(
			"validation",
			hero
				? "The character has no still image the AI can use (only an animated GIF, or a file too large). Pick another character, or upload a PNG of it."
				: "This game has no character or key art the AI can use. Add one to its static assets.",
		);
	const backdrop = manifest.body.assets.find((a) => a.role === "background");
	const world = backdrop
		? await assetDataUrl(db, bucket, backdrop.assetId, row.game_id)
		: null;
	// The game's other assets, as its designers use them: symbol cut-outs
	// (signature ones first) and, slot-led, the reel dividers.
	const symbols: { assetId: string; url: string }[] = [];
	for (const a of ownArt ? [] : artSymbols(manifest.body, slotLed ? 4 : 2)) {
		const found = await referenceFor(
			db,
			bucket,
			manifest.body,
			a.assetId,
			row.game_id,
			MAX_IMAGE_BYTES,
		);
		if (found && !symbols.some((s) => s.assetId === found.assetId))
			symbols.push(found);
	}
	const dividerAsset = slotLed
		? manifest.body.assets.find(
				(a) =>
					a.role === "frame" &&
					a.alpha &&
					/\b(dividers?|columns?|separators?)\b/i.test(
						`${a.subject} ${a.description}`,
					),
			)
		: undefined;
	const dividers = dividerAsset
		? await referenceFor(
				db,
				bucket,
				manifest.body,
				dividerAsset.assetId,
				row.game_id,
				MAX_IMAGE_BYTES,
			)
		: null;
	const [styles, limit, rules] = await Promise.all([
		db
			.prepare("SELECT DISTINCT role FROM text_styles WHERE brand_id = ?")
			.bind(row.brand_id)
			.all<{ role: string }>(),
		getWinLimit(db, row.market_id, row.channel),
		getMarketRules(db, row.market_id),
	]);
	// Until someone chooses OSMM or PSMM, the AI writes both the copy and the
	// offer, so either layout is ready from the same art.
	const channelOpen = row.channel_chosen === 0;
	const withOffer = offerAllowed(channelOpen ? "psmm" : row.channel, rules);
	// The approved offer is used as written when it splits into the parts.
	const approved = withOffer
		? await approvedCasinoOffer(db, row.market_id, row.brand_id)
		: null;
	const exactOffer = approved ? offerParts(approved) : null;
	const messages = buildStaticStartMessages({
		game: { name: row.game_name, provider: row.provider_name },
		manifest: manifest.body,
		brand: {
			name: row.brand_name,
			styleRoles: styles.results.map((s) => s.role),
		},
		market: {
			code: row.market_code,
			name: row.market_name,
			language: row.language,
		},
		channel: row.channel,
		channelOpen,
		rules,
		showsWin: showsWin(limit),
		brief: row.brief,
		hero:
			heroRef && heroUrl ? { assetId: heroRef.assetId, url: heroUrl } : null,
		slot: slotRef,
		symbols,
		world,
		copyExamples: await imageUrls(db, bucket, row.brand_id, "copy", 6),
		offerTerms: withOffer
			? await offerTermsFor(db, row.market_id, row.brand_id)
			: null,
		approvedOffer: exactOffer ? null : approved,
	});
	const models = await campaignModels(db, campaignId);

	let reply: z.infer<typeof startReply> | null = null;
	try {
		for (let attempt = 0; attempt < 2 && !reply; attempt++) {
			const answer = await chatJson(
				deps.openrouterKey,
				models.scriptModel,
				messages,
				deps.fetcher,
			);
			try {
				const parsed = startReply.safeParse(parseJsonReply(answer.text));
				if (parsed.success) reply = parsed.data;
			} catch {
				// Not JSON: ask once more.
			}
		}
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	if (!reply)
		return fail(
			"upstream",
			"The AI didn't come back with art ideas and copy. Try again.",
		);

	// Copy first, so it shows even if every image fails.
	const copy = parseStaticCopy(row.static_copy);
	const options = reply.copy.slice(0, CONCEPTS);
	await db
		.prepare(
			"UPDATE campaigns SET static_copy = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(
			JSON.stringify({
				lines: copy.lines ?? options[0] ?? null,
				options,
				// A person's offer stays; the first one is the approved offer,
				// else the AI's reading of it or of the terms.
				offer: hasOffer(copy.offer)
					? copy.offer
					: (exactOffer ??
						(withOffer && reply.offer
							? { ...reply.offer, intro: approved ? reply.offer.intro : "" }
							: copy.offer)),
				intros: reply.intros?.slice(0, CONCEPTS) ?? copy.intros,
			}),
			nowIso(),
			editor,
			campaignId,
		)
		.run();
	if (ownArt) return ok({ images: 0 });

	const prompts = reply.stills
		.slice(0, CONCEPTS)
		.map(
			(s) =>
				`${s.prompt} ${slotLed ? STATIC_SLOT_ART_RULES : STATIC_ART_RULES}${visualRulesSentence(rules)}`,
		);
	// The references in order, and a line telling the image model which is
	// which. Slot-led: the screenshot (a guide), the world, the symbols, the
	// reel dividers, the character. Character-led: the hero, the symbols.
	const refs: { what: string; ref: { assetId: string; url: string } }[] =
		slotRef
			? [
					{ what: "the slot screenshot (a guide only)", ref: slotRef },
					...(world && backdrop
						? [
								{
									what: "the game's world",
									ref: { assetId: backdrop.assetId, url: world },
								},
							]
						: []),
					...symbols.map((ref) => ({ what: "a game symbol", ref })),
					...(dividers
						? [{ what: "the game's reel dividers", ref: dividers }]
						: []),
					...(heroRef && heroUrl
						? [
								{
									what: "the character",
									ref: { assetId: heroRef.assetId, url: heroUrl },
								},
							]
						: []),
				]
			: [
					...(heroRef && heroUrl
						? [
								{
									what: "the hero",
									ref: { assetId: heroRef.assetId, url: heroUrl },
								},
							]
						: []),
					...symbols.map((ref) => ({ what: "a game symbol", ref })),
				];
	const legend = ` References in order: ${refs.map((r, i) => `${i + 1} ${r.what}`).join("; ")}.`;
	const references = refs.map((r) => r.ref.url);
	const usedAssets = refs.map((r) => r.ref.assetId);
	const pickFirst = existing.length === 0;
	const outcomes = await Promise.allSettled(
		prompts.map(async (written, i) => {
			const prompt = `${written}${legend}`;
			const generated = await generateImage(
				deps.openrouterKey,
				models.imageModel,
				prompt,
				references,
				ART_SIZE,
				deps.fetcher,
			);
			return storeImage(db, bucket, campaignId, editor, {
				shape: "tall",
				source: "concept",
				assetIds: usedAssets,
				model: models.imageModel,
				prompt,
				bytes: generated.bytes,
				mime: generated.mime,
				width: generated.width ?? undefined,
				height: generated.height ?? undefined,
				select: false,
			}).then((id) => ({ id, i }));
		}),
	);
	const made = outcomes.flatMap((o) =>
		o.status === "fulfilled" ? [o.value] : [],
	);
	if (made.length === 0) {
		const reason = (outcomes[0] as PromiseRejectedResult).reason;
		if (reason instanceof UpstreamError)
			return fail("upstream", reason.message);
		throw reason;
	}
	if (pickFirst) {
		const first = made.sort((a, b) => a.i - b.i)[0];
		await db
			.prepare("UPDATE campaign_images SET selected = 1 WHERE id = ?")
			.bind(first.id)
			.run();
	}
	return ok({ images: made.length });
}

/** Picks an art option; every format uses it. */
export async function selectImage(
	db: D1Database,
	input: { campaignId: string; imageId: string },
): Promise<Result> {
	const image = await db
		.prepare(
			"SELECT id FROM campaign_images WHERE id = ? AND campaign_id = ? AND shape = 'tall'",
		)
		.bind(input.imageId, input.campaignId)
		.first<{ id: string }>();
	if (!image) return fail("not_found", "That image is gone.");
	await db.batch([
		db
			.prepare(
				"UPDATE campaign_images SET selected = 0 WHERE campaign_id = ? AND shape = 'tall'",
			)
			.bind(input.campaignId),
		db
			.prepare("UPDATE campaign_images SET selected = 1 WHERE id = ?")
			.bind(image.id),
	]);
	return ok();
}

/**
 * Changes an art option as a person asks ("night instead of day", "make the
 * gold brighter"): every model they picked edits the image at once, so they
 * can compare. Each result is a new art option that remembers its original;
 * none is picked for them.
 */
export async function editArt(
	db: D1Database,
	bucket: R2Bucket,
	input: {
		campaignId: string;
		imageId: string;
		request: string;
		models: string[];
	},
	editor: string,
	deps: AiDeps,
): Promise<Result<{ images: number; failed: number }>> {
	if (!deps.openrouterKey) return fail("upstream", KEY_MISSING);
	const request = input.request.trim();
	if (!request) return fail("validation", "Say what should change.");
	const models = [...new Set(input.models)];
	if (models.length === 0)
		return fail("validation", "Pick at least one model.");
	const images = await imagesOf(db, input.campaignId);
	const source = images.find(
		(i) => i.id === input.imageId && i.shape === "tall",
	);
	if (!source) return fail("not_found", "That art option is gone.");
	if (
		images.filter((i) => i.shape === "tall").length + models.length >
		MAX_IMAGES
	)
		return fail(
			"validation",
			`That's the full set: a campaign keeps ${MAX_IMAGES} art options at most. Pick one of these.`,
		);
	const object = await bucket.get(source.object_key);
	if (!object) return fail("not_found", "The art can't be read.");
	const art = toDataUrl(
		new Uint8Array(await object.arrayBuffer()),
		source.mime_type,
	);
	const row = await campaignRow(db, input.campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	const rules = await getMarketRules(db, row.market_id);
	const prompt = [
		`Edit the attached image: ${request}.`,
		"Keep everything else exactly as it is: the characters and objects as they are drawn, the composition and framing, the light, the colours and the art style.",
		"No text, letters, logos, numbers or UI.",
		visualRulesSentence(rules).trim(),
	]
		.filter(Boolean)
		.join(" ");
	const outcomes = await Promise.allSettled(
		models.map(async (model) => {
			const generated = await generateImage(
				deps.openrouterKey,
				model,
				prompt,
				[art],
				ART_SIZE,
				deps.fetcher,
			);
			return storeImage(db, bucket, input.campaignId, editor, {
				shape: "tall",
				source: "edit",
				parentId: source.id,
				request,
				model,
				prompt,
				bytes: generated.bytes,
				mime: generated.mime,
				width: generated.width ?? undefined,
				height: generated.height ?? undefined,
				select: false,
			});
		}),
	);
	const made = outcomes.filter((o) => o.status === "fulfilled").length;
	if (made === 0) {
		const reason = (outcomes[0] as PromiseRejectedResult).reason;
		if (reason instanceof UpstreamError)
			return fail("upstream", reason.message);
		throw reason;
	}
	return ok({ images: made, failed: models.length - made });
}

const WIDE_PROMPT =
	"Extend the scene naturally to the sides in exactly the same art style, lighting and colours, keeping it calm and uncluttered on the right. No text, letters, logos, numbers or UI.";

/**
 * The YouTube (PGM, 1920x1080) version of the picked art: Bria Expand keeps
 * the picture as it is, at full height near the left, and paints the scene
 * out to 16:9 around it. Only a campaign with the PGM version makes one
 * (owner, 2026-10-23: landscape is no longer part of the default pack).
 */
export async function makeWide(
	db: D1Database,
	bucket: R2Bucket,
	campaignId: string,
	editor: string,
	deps: AiDeps,
	again = false,
): Promise<Result<{ made: number }>> {
	if (!deps.falKey)
		return fail(
			"upstream",
			"The YouTube art isn't set up: add the FAL_KEY secret to the Worker.",
		);
	const row = await campaignRow(db, campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	if (!row.pgm_at)
		return fail("validation", "Add the YouTube (PGM) version first.");
	const images = await imagesOf(db, campaignId);
	const tall = selectedOf(images, "tall");
	if (!tall) return fail("validation", "Pick an art option first.");
	// Asked for again: a new expansion, which the newest-first order picks.
	if (!again && expansionOf(images, tall)) return ok({ made: 0 });
	const object = await bucket.get(tall.object_key);
	if (!object) return fail("not_found", "The picked art can't be read.");
	const [cw, ch] = WIDE_CANVAS;
	const tw = tall.width ?? 1024;
	const th = tall.height ?? 1536;
	const size: [number, number] = [Math.round((tw * ch) / th), ch];
	try {
		const source = await fal.upload(
			deps.falKey,
			await object.arrayBuffer(),
			tall.mime_type,
			`art-${tall.id}.png`,
			deps.fetcher,
		);
		const fileUrl = await fal.run(
			deps.falKey,
			EXPAND_MODEL,
			{
				image_url: source,
				canvas_size: [cw, ch],
				original_image_size: size,
				original_image_location: [Math.round(cw * WIDE_ART_LEFT), 0],
				prompt: WIDE_PROMPT,
				negative_prompt: "text, letters, logo, watermark, frame, border",
			},
			deps.fetcher,
		);
		const file = await (deps.fetcher ?? fetch)(fileUrl);
		if (!file.ok)
			throw new UpstreamError(
				`Fetching the YouTube art failed (${file.status}).`,
			);
		const type = file.headers.get("content-type") ?? "image/png";
		const bytes = new Uint8Array(await file.arrayBuffer());
		await storeImage(db, bucket, campaignId, editor, {
			shape: "wide",
			source: "recompose",
			parentId: tall.id,
			model: EXPAND_MODEL,
			prompt: WIDE_PROMPT,
			bytes,
			select: false,
			mime: type.includes("jpeg") ? "image/jpeg" : "image/png",
			width: cw,
			height: ch,
		});
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	return ok({ made: 1 });
}

/** The format's own painted-out art, while it was made from the pick. */
const fittedOf = (
	images: ImageRow[],
	tall: ImageRow | null,
	settings: StaticSettings,
	format: FormatId,
) => {
	const id = settings.formatArt?.[format];
	return (
		(id &&
			tall &&
			images.find((i) => i.id === id && i.parent_id === tall.id)) ||
		null
	);
};

const FIT_PROMPT =
	"Extend the scene naturally beyond its edges in exactly the same art style, lighting and colours. No text, letters, logos, numbers or UI.";
/** Bria Expand's largest side, in pixels. */
const FIT_MAX = 4096;

/**
 * Paints the art out where it leaves gaps in one format (owner,
 * 2026-10-28): Bria Expand keeps the art as placed, at its own resolution,
 * and fills the rest of the frame and whatever the art overhangs. The
 * format then shows the new picture, placed so the ad looks as it did with
 * the gaps filled; the other formats keep the pick.
 */
export async function expandForFormat(
	db: D1Database,
	bucket: R2Bucket,
	input: { id: string; format: FormatId },
	editor: string,
	deps: AiDeps,
): Promise<Result<{ imageId: string }>> {
	if (!deps.falKey)
		return fail(
			"upstream",
			"Expanding art isn't set up: add the FAL_KEY secret to the Worker.",
		);
	const row = await campaignRow(db, input.id);
	if (!row) return fail("not_found", "Campaign not found.");
	const images = await imagesOf(db, input.id);
	const tall = selectedOf(images, "tall");
	if (!tall) return fail("validation", "Pick an art option first.");
	const format = await db
		.prepare("SELECT width, height FROM ad_formats WHERE id = ?")
		.bind(input.format)
		.first<{ width: number; height: number }>();
	if (!format) return fail("not_found", "Format not found.");
	const settings = parseStaticSettings(row.static_settings);
	// What the format shows now: its own expansion, the YouTube art, or the pick.
	const wide = expansionOf(images, tall);
	const source =
		fittedOf(images, tall, settings, input.format) ??
		(isWideFormat(input.format) && wide ? wide : tall);
	const sw = source.width ?? 1024;
	const sh = source.height ?? 1536;
	const placed = artPlacement(
		{ width: sw, height: sh },
		format,
		staticTweaksFor(settings, input.format),
	);
	if (!leavesGaps(placed, format))
		return fail("validation", "The art already fills this format.");
	const plan = expansionFor(placed, format);
	// At the art's own resolution, within what Bria takes.
	const k = Math.min(
		sw / placed[2],
		FIT_MAX / Math.max(plan.canvas[0], plan.canvas[1]),
	);
	const px = (v: number) => Math.round(v * k);
	const canvas: [number, number] = [px(plan.canvas[0]), px(plan.canvas[1])];
	const object = await bucket.get(source.object_key);
	if (!object) return fail("not_found", "The art can't be read.");
	let imageId: string;
	try {
		const url = await fal.upload(
			deps.falKey,
			await object.arrayBuffer(),
			source.mime_type,
			`art-${source.id}.png`,
			deps.fetcher,
		);
		const fileUrl = await fal.run(
			deps.falKey,
			EXPAND_MODEL,
			{
				image_url: url,
				canvas_size: canvas,
				original_image_size: [px(plan.art[2]), px(plan.art[3])],
				original_image_location: [px(plan.art[0]), px(plan.art[1])],
				prompt: FIT_PROMPT,
				negative_prompt: "text, letters, logo, watermark, frame, border",
			},
			deps.fetcher,
		);
		const file = await (deps.fetcher ?? fetch)(fileUrl);
		if (!file.ok)
			throw new UpstreamError(
				`Fetching the expanded art failed (${file.status}).`,
			);
		const type = file.headers.get("content-type") ?? "image/png";
		imageId = await storeImage(db, bucket, input.id, editor, {
			// Square: art recomposed for one format (see 0025); never an option.
			shape: "square",
			source: "recompose",
			parentId: tall.id,
			model: EXPAND_MODEL,
			prompt: FIT_PROMPT,
			bytes: new Uint8Array(await file.arrayBuffer()),
			select: false,
			mime: type.includes("jpeg") ? "image/jpeg" : "image/png",
			width: canvas[0],
			height: canvas[1],
		});
	} catch (error) {
		if (error instanceof UpstreamError) return fail("upstream", error.message);
		throw error;
	}
	// The format shows the new picture where the old one was.
	const fresh = parseStaticSettings(
		(
			await db
				.prepare("SELECT static_settings FROM campaigns WHERE id = ?")
				.bind(input.id)
				.first<{ static_settings: string | null }>()
		)?.static_settings ?? null,
	);
	const next: StaticSettings = {
		...fresh,
		formatArt: { ...fresh.formatArt, [input.format]: imageId },
		[input.format]: { ...fresh[input.format], ...plan.tweaks },
	};
	await db
		.prepare(
			"UPDATE campaigns SET static_settings = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(JSON.stringify(next), nowIso(), editor, input.id)
		.run();
	return ok({ imageId });
}

/**
 * The campaign's welcome offer when there is none yet: the approved casino
 * offer for its brand and market (the Disclaimers page's), split into the
 * ad's parts as written. Only an approved offer that doesn't split, or a
 * market without one, goes to the AI, which reads the approved offer or
 * else the PSMM disclaimer's terms. A person's offer is never replaced.
 */
export async function suggestOffer(
	db: D1Database,
	campaignId: string,
	editor: string,
	deps: AiDeps,
): Promise<Result<{ offer: OfferInput | null }>> {
	const row = await campaignRow(db, campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	const copy = parseStaticCopy(row.static_copy);
	if (
		!offerAllowed(row.channel, await getMarketRules(db, row.market_id)) ||
		hasOffer(copy.offer)
	)
		return ok({ offer: copy.offer });
	const approved = await approvedCasinoOffer(db, row.market_id, row.brand_id);
	const exact = approved ? offerParts(approved) : null;
	if (exact) {
		await storeOffer(db, campaignId, copy, exact, editor);
		return ok({ offer: exact });
	}
	if (!deps.openrouterKey) return fail("upstream", KEY_MISSING);
	const terms = await offerTermsFor(db, row.market_id, row.brand_id);
	if (!approved && !terms)
		return fail(
			"validation",
			"The market has no approved offer or PSMM disclaimer to read. Type the offer in.",
		);
	const { scriptModel } = await getModels(db);
	const parsed = await (async () => {
		for (let attempt = 0; attempt < 2; attempt++) {
			try {
				const reply = await chatJson(
					deps.openrouterKey,
					scriptModel,
					buildOfferMessages({ approved, terms }, row.language, row.brand_name),
					deps.fetcher,
				);
				const offer = offerText.safeParse(parseJsonReply(reply.text));
				if (offer.success) return offer.data;
			} catch (error) {
				if (!(error instanceof UpstreamError)) throw error;
			}
		}
		return null;
	})();
	if (!parsed)
		return fail("upstream", "The AI couldn't read the offer. Type it in.");
	// Only the approved offer's own opening line is kept as the intro.
	const offer: OfferInput = { ...parsed, intro: approved ? parsed.intro : "" };
	await storeOffer(db, campaignId, copy, offer, editor);
	return ok({ offer });
}

async function storeOffer(
	db: D1Database,
	campaignId: string,
	copy: StaticCopy,
	offer: OfferInput,
	editor: string,
) {
	await db
		.prepare(
			"UPDATE campaigns SET static_copy = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(JSON.stringify({ ...copy, offer }), nowIso(), editor, campaignId)
		.run();
}

/**
 * Right after a campaign switches to PSMM: the approved offer, when it has
 * none and the approved one splits without AI. The editors ask the AI for
 * the rest (suggestOffer).
 */
export async function prefillApprovedOffer(
	db: D1Database,
	campaignId: string,
	editor: string,
) {
	const row = await campaignRow(db, campaignId);
	if (!row || hasOffer(parseStaticCopy(row.static_copy).offer)) return;
	if (!offerAllowed(row.channel, await getMarketRules(db, row.market_id)))
		return;
	const approved = await approvedCasinoOffer(db, row.market_id, row.brand_id);
	const exact = approved ? offerParts(approved) : null;
	if (exact)
		await storeOffer(
			db,
			campaignId,
			parseStaticCopy(row.static_copy),
			exact,
			editor,
		);
}

// Settings ----------------------------------------------------------------------

/** Saves the editor: settings, copy and the AI label switch, revision-checked. */
export async function saveStatic(
	db: D1Database,
	input: {
		id: string;
		revision: number;
		settings: StaticSettings;
		lines: CopyLines | null;
		offer?: OfferInput | null;
		/** Absent: as stored. */
		aiLabel?: boolean;
	},
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare(
			"SELECT static_copy, static_settings, ai_label FROM campaigns WHERE id = ?",
		)
		.bind(input.id)
		.first<{
			static_copy: string | null;
			static_settings: string | null;
			ai_label: number;
		}>();
	if (!row) return fail("not_found", "Campaign not found.");
	const copy = parseStaticCopy(row.static_copy);
	// The disclaimer's language is the disclaimer picker's to set; an editor
	// saving without one keeps it.
	const stored = parseStaticSettings(row.static_settings).disclaimer;
	const settings =
		input.settings.disclaimer === undefined && stored
			? { ...input.settings, disclaimer: stored }
			: input.settings;
	const aiLabel = input.aiLabel ?? row.ai_label === 1;
	const empty = Object.keys(settings).length === 0;
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM campaigns WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE campaigns SET static_settings = ?, static_copy = ?, ai_label = ?,
						revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(
					empty ? null : JSON.stringify(settings),
					JSON.stringify({
						...copy,
						lines: input.lines,
						offer: input.offer ?? copy.offer,
					}),
					aiLabel ? 1 : 0,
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

/**
 * PSMM: the campaign's one welcome offer and its arrangement, which the
 * static ads and the whole video show alike. Revision-checked.
 */
export async function saveOffer(
	db: D1Database,
	input: {
		id: string;
		revision: number;
		offer: OfferInput;
		layout: OfferLayoutId;
	},
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare(
			"SELECT channel, static_copy, static_settings FROM campaigns WHERE id = ?",
		)
		.bind(input.id)
		.first<{
			channel: string;
			static_copy: string | null;
			static_settings: string | null;
		}>();
	if (!row) return fail("not_found", "Campaign not found.");
	if (row.channel !== "psmm")
		return fail("validation", "Only PSMM campaigns carry a welcome offer.");
	const market = await db
		.prepare("SELECT market_id FROM campaigns WHERE id = ?")
		.bind(input.id)
		.first<{ market_id: string }>();
	if (
		market &&
		!offerAllowed(row.channel, await getMarketRules(db, market.market_id))
	)
		return fail("validation", "This market allows no welcome offer.");
	const copy = parseStaticCopy(row.static_copy);
	const settings = parseStaticSettings(row.static_settings);
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM campaigns WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE campaigns SET static_copy = ?, static_settings = ?,
						revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(
					JSON.stringify({ ...copy, offer: input.offer }),
					JSON.stringify({ ...settings, offerLayout: input.layout }),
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

// Specs -------------------------------------------------------------------------

/** Image types the renderer and the browser preview can draw. */
const DRAWABLE = new Set([
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/avif",
]);

/** The game's logos from its approved manifest that a render can draw. */
async function logoFiles(db: D1Database, gameId: string) {
	const manifest = await approvedManifest(db, gameId);
	const logos = manifest?.body.assets.filter((a) => a.role === "logo") ?? [];
	if (logos.length === 0) return [];
	const { results } = await db
		.prepare(
			`SELECT id, object_key, mime_type, byte_size, width, height, preview_key, preview_mime_type
			FROM assets WHERE game_id = ? AND id IN (SELECT value FROM json_each(?))`,
		)
		.bind(gameId, JSON.stringify(logos.map((a) => a.assetId)))
		.all<
			FileRow & {
				id: string;
				preview_key: string | null;
				preview_mime_type: string | null;
			}
		>();
	const byId = new Map(results.map((r) => [r.id, r]));
	// Manifest order, so the list reads the same everywhere.
	return logos.flatMap((a) => {
		const r = byId.get(a.assetId);
		if (!r) return [];
		const file: FileRow | null = DRAWABLE.has(r.mime_type)
			? r
			: r.preview_key &&
					r.preview_mime_type &&
					DRAWABLE.has(r.preview_mime_type)
				? {
						object_key: r.preview_key,
						mime_type: r.preview_mime_type,
						byte_size: 1,
						width: r.width,
						height: r.height,
					}
				: null;
		return file ? [{ asset: a, file }] : [];
	});
}

/** The logos a person can pick for a campaign, with a preview each. */
export async function gameLogoChoices(db: D1Database, gameId: string) {
	return (await logoFiles(db, gameId)).map(({ asset }) => ({
		assetId: asset.assetId,
		label: asset.subject.replaceAll("-", " "),
		previewUrl: `/media/${asset.assetId}?variant=preview`,
	}));
}

/**
 * The game logo for each shape: the campaign's pick in every format, or
 * without one, the widest for YouTube and the squarest elsewhere.
 */
export async function manifestLogos(
	db: D1Database,
	gameId: string,
	pickedId: string | null,
) {
	const all = await logoFiles(db, gameId);
	const picked = all.find((l) => l.asset.assetId === pickedId)?.file;
	if (picked) return { wide: picked, square: picked };
	const files = all.map((l) => l.file);
	const aspect = (f: FileRow) => (f.width && f.height ? f.width / f.height : 1);
	const wide = [...files].sort((a, b) => aspect(b) - aspect(a))[0] ?? null;
	const square =
		[...files].sort(
			(a, b) => Math.abs(Math.log(aspect(a))) - Math.abs(Math.log(aspect(b))),
		)[0] ?? null;
	return { wide, square };
}

const slug = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

/**
 * One spec per format from the saved state, or what's missing. The editor
 * previews these props (with its unsaved changes on top); the renderer draws
 * them.
 */
export async function buildStaticSpecs(
	db: D1Database,
	campaignId: string,
	imageFormat: "png" | "jpeg" = "png",
	/** Previews skip checks that only matter for the files. */
	forFiles = true,
	/**
	 * A video in acts borrows the ad's frame (brand, logos, copy or offer,
	 * compliance, formats) with its own picture in place of the static art,
	 * so no art needs to be picked.
	 */
	artInstead: RenderImage | null = null,
): Promise<Result<StaticRenderSpec[]>> {
	const row = await campaignRow(db, campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	// OSMM, PSMM or YouTube PGM (copy, OSMM's win rule, its own disclaimer
	// or OSMM's).
	const channel = versionOf(row);
	const settings = parseStaticSettings(row.static_settings);
	const copy = parseStaticCopy(row.static_copy);
	const problems: string[] = [];
	const files: StaticRenderSpec["files"] = {};
	const ref = (r: Pick<FileRow, "object_key" | "mime_type" | "byte_size">) => {
		const name = fileName(r.object_key, r.mime_type);
		files[name] = { key: r.object_key, mime: r.mime_type, bytes: r.byte_size };
		return FILE_PREFIX + name;
	};
	const image = (r: FileRow): RenderImage => ({
		url: ref(r),
		width: r.width ?? 0,
		height: r.height ?? 0,
	});

	const images = await imagesOf(db, campaignId);
	const tall = selectedOf(images, "tall");
	if (!tall && !artInstead) problems.push("Pick an art option.");
	const wide = expansionOf(images, tall);
	const gameLogos = await manifestLogos(db, row.game_id, row.game_logo_id);

	const { kit, kitRow, fonts, styles, offerArt } = await brandRender(
		db,
		row.brand_id,
		ref,
	);
	const version: LogoVersion = settings.logo ?? "light";
	const other: LogoVersion = version === "light" ? "dark" : "light";
	const logoFile =
		kit?.files.find((f) => f.kind === LOGO_KIND[version]) ??
		kit?.files.find((f) => f.kind === LOGO_KIND[other]) ??
		null;
	const logoRow = logoFile ? kitRow.get(logoFile.id) : undefined;
	// The free spins line's icon, from the brand kit.
	const spinsIconFile =
		kit?.files.find((f) => f.kind === "free_spins_icon") ?? null;
	const spinsIconRow = spinsIconFile ? kitRow.get(spinsIconFile.id) : undefined;
	if (!logoRow)
		problems.push("The brand has no logo yet. An admin adds it under Brands.");

	const compliance = await adCompliance(
		db,
		row.market_id,
		channel,
		row.brand_id,
	);
	const disclaimer = pickDisclaimer(compliance.variants, settings.disclaimer);
	const wantsAiLabel = row.ai_label === 1 && compliance.usesAiLabel;
	// The preview goes on without one (owner, 2026-10-27: nothing that only
	// the files need stops the work); the files need it.
	if (forFiles && !disclaimer)
		problems.push(
			"This market has no approved disclaimer for this channel yet. An admin adds one under Compliance.",
		);
	const rules = await getMarketRules(db, row.market_id);
	const withOffer = offerAllowed(channel, rules);
	const limit = await getWinLimit(db, row.market_id, rulesChannel(channel));
	// Art that already carries its own text and logo (a resize of an
	// existing ad) can go without them. The preview always has them, so the
	// editor's switches show at once; the files leave out what is off.
	const showCopy = !forFiles || (settings.showCopy ?? true);
	const showGameLogo = !forFiles || (settings.showGameLogo ?? true);
	if (forFiles && showCopy && withOffer && !copy.offer?.top.trim())
		problems.push("Write the welcome offer.");
	if (forFiles && showCopy) {
		const words =
			withOffer && copy.offer ? Object.values(copy.offer) : (copy.lines ?? []);
		problems.push(
			...placeholderProblems(words),
			...copyProblems(rules, words, showsWin(limit)),
		);
	}
	// Slot-led art only: a win amount over the slot (on unless switched
	// off), where the market shows one, within its limit and the offer.
	const withWin =
		row.focus === "slot" &&
		showsWin(limit) &&
		(!forFiles || (settings.win ?? true));
	if (forFiles && withWin) {
		const offerAmount = amountOf(copy.offer?.bottom || copy.offer?.top);
		if (
			withOffer &&
			hasRule(rules, "win_within_offer") &&
			offerAmount !== null &&
			row.win_amount > offerAmount
		)
			problems.push(
				`The win (${row.win_amount}) is bigger than the welcome offer (${offerAmount}). Change the win amount in the Slot section, or switch the win off.`,
			);
	}
	const win = withWin
		? await (async () => {
				const locale = await db
					.prepare(
						"SELECT amount_pattern, thousands_separator FROM market_locales WHERE market_id = ?",
					)
					.bind(row.market_id)
					.first<{
						amount_pattern: string | null;
						thousands_separator: string;
					}>();
				const manifest = await approvedManifest(db, row.game_id);
				return {
					text: winText(
						row.win_amount,
						locale
							? {
									pattern: locale.amount_pattern,
									thousands: locale.thousands_separator,
								}
							: null,
					),
					...(manifest?.body.game.win_style && {
						winStyle: manifest.body.game.win_style,
					}),
				};
			})()
		: null;
	if (forFiles && wantsAiLabel && !compliance.aiLabel)
		problems.push(
			"No AI label image is uploaded. An admin adds it under Compliance, or switch the AI label off.",
		);

	const { results: formatRows } = await db
		.prepare("SELECT id, width, height, zones FROM ad_formats")
		.all<{ id: FormatId; width: number; height: number; zones: string }>();

	if (problems.length) return fail("validation", problems.join(" "), problems);
	if ((!tall && !artInstead) || !logoRow || (forFiles && !disclaimer))
		return fail("validation", "Something the ads need is missing.");

	const logo = image(logoRow);
	const trim = new Set([logo.url.slice(FILE_PREFIX.length)]);
	const trimmed = (r: FileRow) => {
		const img = image(r);
		trim.add(img.url.slice(FILE_PREFIX.length));
		return img;
	};
	const base = `${slug(row.game_slug)}_${slug(row.brand_name)}_${slug(row.market_code)}_${channel}`;
	const ext = imageFormat === "jpeg" ? "jpg" : "png";
	const specs: StaticRenderSpec[] = [];
	const badges = compliance.badges.map((b) => image(b));
	// The owner's formats for the version only (2026-10-23).
	for (const id of formatsFor(channel)) {
		const format = formatRows.find((f) => f.id === id);
		const z = format ? validZones(id, parseZones(format.zones), channel) : null;
		if (!format || !z) continue;
		// A market's warning box (Spain) takes its place in the format; the
		// formats of a pack carry its warnings in turn.
		const boxed = boxedFormat(
			renderFormatOf(id, format, z),
			compliance.warnings,
			specs.length,
		);
		const props: StaticProps = {
			format: boxed.format,
			channel,
			brand: {
				name: row.brand_name,
				logo,
				fonts,
				styles,
				...(offerArt && { offerArt }),
			},
			art:
				artInstead ??
				image(
					// Checked above: without `artInstead` an art is picked.
					fittedOf(images, tall as NonNullable<typeof tall>, settings, id) ??
						(isWideFormat(id) && wide
							? wide
							: (tall as NonNullable<typeof tall>)),
				),
			gameLogo: (() => {
				const pick = isWideFormat(id) ? gameLogos.wide : gameLogos.square;
				return pick && showGameLogo ? trimmed(pick) : null;
			})(),
			copy: showCopy ? (copy.lines ?? ["", ""]) : ["", ""],
			offer:
				showCopy && withOffer && copy.offer
					? {
							text: offerForBrand(copy.offer, kit?.brand.offerLayouts ?? null),
							layout: offerLayoutFor(
								settings.offerLayout,
								kit?.brand.offerLayouts ?? null,
							),
							icon:
								spinsIconRow &&
								offerForBrand(
									copy.offer,
									kit?.brand.offerLayouts ?? null,
								).spins?.trim()
									? trimmed(spinsIconRow)
									: null,
						}
					: null,
			disclaimer: {
				text: disclaimer?.body ?? "",
				badge: badges[0] ?? null,
				badges,
				...badgeScaleFor(compliance.badgeSizes, id),
				...boxed.disclaimer,
			},
			aiLabel:
				wantsAiLabel && compliance.aiLabel ? image(compliance.aiLabel) : null,
			win,
			tweaks: staticTweaksFor(settings, id),
		};
		const used = new Set(
			JSON.stringify(props)
				.match(/file:[^"]+/g)
				?.map((u) => u.slice(FILE_PREFIX.length)),
		);
		specs.push({
			kind: "still",
			formatId: id,
			props,
			files: Object.fromEntries(
				Object.entries(files).filter(([name]) => used.has(name)),
			),
			trim: [...trim].filter((name) => used.has(name)),
			imageFormat,
			filename: `${base}_${id}.${ext}`,
		});
	}
	if (specs.length === 0)
		return fail("validation", "No ad formats are set up.");
	return ok(specs);
}

const staticPreviewUrl = (campaignId: string, name: string) =>
	`/media/static-preview/${campaignId}/${encodeURIComponent(name)}`;

/**
 * What the editor can switch to before saving: every brand logo version and
 * every approved disclaimer variant of the market and channel.
 */
async function staticAlternatives(db: D1Database, campaignId: string) {
	const row = await campaignRow(db, campaignId);
	if (!row) return null;
	const files: StaticRenderSpec["files"] = {};
	const ref = (r: Pick<FileRow, "object_key" | "mime_type" | "byte_size">) => {
		const name = fileName(r.object_key, r.mime_type);
		files[name] = { key: r.object_key, mime: r.mime_type, bytes: r.byte_size };
		return FILE_PREFIX + name;
	};
	const image = (r: FileRow): RenderImage => ({
		url: ref(r),
		width: r.width ?? 0,
		height: r.height ?? 0,
	});
	const { results: logoRows } = await db
		.prepare(
			"SELECT kind, object_key, mime_type, byte_size, width, height FROM brand_files WHERE brand_id = ? AND kind IN ('logo_light', 'logo_dark')",
		)
		.bind(row.brand_id)
		.all<FileRow & { kind: string }>();
	const logos: Partial<Record<LogoVersion, RenderImage>> = {};
	for (const version of ["light", "dark"] as const) {
		const r = logoRows.find((l) => l.kind === LOGO_KIND[version]);
		if (r) logos[version] = image(r);
	}
	const compliance = await adCompliance(
		db,
		row.market_id,
		versionOf(row),
		row.brand_id,
	);
	const badges = compliance.badges.map((b) => image(b));
	const disclaimers: Record<string, StaticProps["disclaimer"]> = {};
	for (const d of compliance.variants)
		disclaimers[d.variant] = {
			text: d.body,
			badge: badges[0] ?? null,
			badges,
		};
	return {
		files,
		logos,
		disclaimers,
		/** The AI label the campaign can switch on, or null where it can't. */
		aiLabel: compliance.aiLabel ? image(compliance.aiLabel) : null,
		trim: Object.values(logos).map((l) => l.url.slice(FILE_PREFIX.length)),
	};
}

const toPreview = <T>(campaignId: string, value: T): T =>
	JSON.parse(
		JSON.stringify(value).replace(/"file:([^"]+)"/g, (_, name) =>
			JSON.stringify(staticPreviewUrl(campaignId, name)),
		),
	) as T;

/**
 * The formats' props for the editor, the logo versions and disclaimers it
 * can switch to, with authenticated preview URLs.
 */
export async function staticPreviewSpecs(db: D1Database, campaignId: string) {
	const [built, alternatives] = await Promise.all([
		buildStaticSpecs(db, campaignId, "png", false),
		staticAlternatives(db, campaignId),
	]);
	if (!built.ok) return built;
	if (!alternatives) return fail("not_found", "Campaign not found.");
	const trims = new Set([
		...built.value.flatMap((spec) => spec.trim),
		...alternatives.trim,
	]);
	return ok({
		formats: built.value.map((spec) => ({
			formatId: spec.formatId,
			props: toPreview(campaignId, spec.props),
		})),
		logos: toPreview(campaignId, alternatives.logos),
		disclaimers: toPreview(campaignId, alternatives.disclaimers),
		aiLabel: toPreview(campaignId, alternatives.aiLabel),
		trim: [...trims].map((name) => staticPreviewUrl(campaignId, name)),
	});
}

/** A file the campaign's static ads use or can switch to, or null. */
export async function staticPreviewFile(
	db: D1Database,
	campaignId: string,
	name: string,
) {
	const [built, alternatives] = await Promise.all([
		buildStaticSpecs(db, campaignId, "png", false),
		staticAlternatives(db, campaignId),
	]);
	if (alternatives?.files[name]) return alternatives.files[name];
	if (!built.ok) return null;
	for (const spec of built.value) if (spec.files[name]) return spec.files[name];
	return null;
}

export async function getCampaignImageFile(db: D1Database, id: string) {
	return db
		.prepare(
			"SELECT object_key, mime_type, campaign_id FROM campaign_images WHERE id = ?",
		)
		.bind(id)
		.first<{ object_key: string; mime_type: string; campaign_id: string }>();
}

// Renders -----------------------------------------------------------------------

type RenderStatus = "queued" | "rendering" | "done" | "failed";

export interface StaticRenderView {
	id: string;
	batchId: string;
	formatId: FormatId;
	/** The version (text layout, disclaimer, formats) the file was made in. */
	channel: Version;
	fileType: "png" | "jpeg";
	status: RenderStatus;
	error: string | null;
	byteSize: number | null;
	mediaUrl: string | null;
	downloadUrl: string | null;
	createdAt: string;
}

/**
 * The latest batch of files per version (OSMM, PSMM, then YouTube PGM), in
 * format order, so making the PSMM files keeps the OSMM ones in view.
 */
export async function getStaticRenders(
	db: D1Database,
	campaignId: string,
): Promise<StaticRenderView[]> {
	const { results } = await db
		.prepare(
			`SELECT r.id, r.batch_id, r.format_id, r.file_type, r.status, r.error, r.byte_size,
				r.object_key, r.created_at,
				coalesce(json_extract(r.spec, '$.props.channel'), 'osmm') AS channel
			FROM static_renders r
			WHERE r.campaign_id = ?1 AND r.batch_id IN (
				SELECT (SELECT l.batch_id FROM static_renders l WHERE l.campaign_id = ?1
					AND coalesce(json_extract(l.spec, '$.props.channel'), 'osmm') = ch.channel
					ORDER BY l.created_at DESC LIMIT 1)
				FROM (SELECT 'osmm' AS channel UNION ALL SELECT 'psmm' UNION ALL SELECT 'pgm') ch)
			ORDER BY channel, (SELECT display_order FROM ad_formats f WHERE f.id = r.format_id)`,
		)
		.bind(campaignId)
		.all<{
			id: string;
			batch_id: string;
			channel: Version;
			format_id: FormatId;
			file_type: "png" | "jpeg";
			status: RenderStatus;
			error: string | null;
			byte_size: number | null;
			object_key: string | null;
			created_at: string;
		}>();
	return results.map((r) => ({
		id: r.id,
		batchId: r.batch_id,
		formatId: r.format_id,
		channel: r.channel,
		fileType: r.file_type,
		status: r.status,
		error: r.error,
		byteSize: r.byte_size,
		mediaUrl: r.object_key ? `/media/static-renders/${r.id}` : null,
		downloadUrl: r.object_key
			? `/media/static-renders/${r.id}?download=1`
			: null,
		createdAt: r.created_at,
	}));
}

export async function getStaticRenderFile(db: D1Database, id: string) {
	return db
		.prepare(
			`SELECT object_key, file_type, json_extract(spec, '$.filename') AS filename
			FROM static_renders WHERE id = ? AND status = 'done'`,
		)
		.bind(id)
		.first<{
			object_key: string;
			file_type: "png" | "jpeg";
			filename: string;
		}>();
}

/** Every finished file of a batch, for the ZIP download. */
export async function getStaticBatchFiles(db: D1Database, batchId: string) {
	const { results } = await db
		.prepare(
			`SELECT r.object_key, json_extract(r.spec, '$.filename') AS filename, c.game_id
			FROM static_renders r JOIN campaigns c ON c.id = r.campaign_id
			WHERE r.batch_id = ? AND r.status = 'done'`,
		)
		.bind(batchId)
		.all<{ object_key: string; filename: string; game_id: string }>();
	return results;
}

const ART_EXTENSIONS: Record<string, string> = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/avif": "avif",
};

/**
 * The picked art alone, without logos or text: its own size and its wide
 * version where one was made (16:9 for YouTube PGM; 1200x628 in older
 * campaigns, which still download). Empty until an art option is picked.
 */
export async function getArtOnlyFiles(db: D1Database, campaignId: string) {
	const row = await campaignRow(db, campaignId);
	if (!row) return [];
	const images = await imagesOf(db, campaignId);
	const tall = selectedOf(images, "tall");
	if (!tall) return [];
	const base = `${slug(row.game_slug)}_${slug(row.brand_name)}_${slug(row.market_code)}_art`;
	const file = (r: ImageRow, suffix: string) => ({
		object_key: r.object_key,
		filename: `${base}${suffix}.${ART_EXTENSIONS[r.mime_type] ?? "png"}`,
	});
	const wide = expansionOf(images, tall);
	return wide
		? [file(tall, ""), file(wide, wideSuffix(wide))]
		: [file(tall, "")];
}

/** "_youtube" for a 16:9 expansion, "_landscape" for an older 1200x628 one. */
export function wideSuffix(image: {
	width: number | null;
	height: number | null;
}) {
	const ratio =
		image.width && image.height ? image.width / image.height : 16 / 9;
	return Math.abs(ratio - 16 / 9) < 0.05 ? "_youtube" : "_landscape";
}

/** Queues one file per format and wakes the render Worker. */
export async function startStaticRenders(
	db: D1Database,
	campaignId: string,
	imageFormat: "png" | "jpeg",
	editor: string,
	renderer: StillRenderer | null,
): Promise<Result<{ batchId: string }>> {
	if (!renderer)
		return fail(
			"upstream",
			"Rendering isn't set up: deploy the render Worker (render/) and bind it as RENDERER.",
		);
	const busy = await db
		.prepare(
			"SELECT 1 AS busy FROM static_renders WHERE campaign_id = ? AND status IN ('queued', 'rendering') LIMIT 1",
		)
		.bind(campaignId)
		.first();
	if (busy) return fail("validation", "The files are already being made.");
	const chosen = await campaignRow(db, campaignId);
	// The PGM version doesn't wait for OSMM or PSMM to be chosen.
	if (chosen?.channel_chosen === 0 && versionOf(chosen) !== "pgm")
		return fail(
			"validation",
			"Choose OSMM or PSMM first: it decides the text layout and the disclaimer.",
		);
	const specs = await buildStaticSpecs(db, campaignId, imageFormat);
	if (!specs.ok) return specs;
	const batchId = newId();
	const now = nowIso();
	await db.batch(
		specs.value.map((spec, i) =>
			db
				.prepare(
					`INSERT INTO static_renders (id, campaign_id, batch_id, format_id, file_type, status, spec,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
				)
				.bind(
					newId(),
					campaignId,
					batchId,
					spec.formatId,
					imageFormat,
					JSON.stringify(spec),
					// Keeps format order for the queue.
					new Date(Date.parse(now) + i).toISOString(),
					now,
					editor,
				),
		),
	);
	try {
		// A render Worker from before static ads has no startStills (over RPC
		// the call then rejects).
		if (!renderer.startStills) throw new Error("startStills is missing");
		await renderer.startStills(campaignId);
	} catch (error) {
		await db
			.prepare(
				"UPDATE static_renders SET status = 'failed', error = ?, updated_at = ? WHERE batch_id = ? AND status = 'queued'",
			)
			.bind(
				"The renderer hasn't been updated for static ads yet.",
				nowIso(),
				batchId,
			)
			.run();
		console.error("still render start failed", error);
		return fail(
			"upstream",
			"The renderer hasn't been updated for static ads yet.",
		);
	}
	return ok({ batchId });
}

/**
 * Picks the game logo every format of the campaign shows, static and video;
 * null goes back to the automatic choice. Only the game's manifest logos.
 */
export async function setGameLogo(
	db: D1Database,
	input: { id: string; assetId: string | null },
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare("SELECT game_id FROM campaigns WHERE id = ?")
		.bind(input.id)
		.first<{ game_id: string }>();
	if (!row) return fail("not_found", "Campaign not found.");
	if (
		input.assetId &&
		!(await gameLogoChoices(db, row.game_id)).some(
			(l) => l.assetId === input.assetId,
		)
	)
		return fail("validation", "That isn't one of this game's logos.");
	await db
		.prepare(
			"UPDATE campaigns SET game_logo_id = ?, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(input.assetId, nowIso(), editor, input.id)
		.run();
	return ok();
}

/**
 * The campaign's disclaimer language and AI label switch, which the static
 * ads and the videos share. The language must be an approved variant.
 */
export async function setDisclaimer(
	db: D1Database,
	input: { id: string; variant: string; aiLabel: boolean },
	editor: string,
): Promise<Result> {
	const row = await campaignRow(db, input.id);
	if (!row) return fail("not_found", "Campaign not found.");
	const { variants } = await adCompliance(
		db,
		row.market_id,
		versionOf(row),
		row.brand_id,
	);
	if (!variants.some((v) => v.variant === input.variant))
		return fail("validation", "Pick one of the market's approved disclaimers.");
	const settings = parseStaticSettings(row.static_settings);
	await db
		.prepare(
			`UPDATE campaigns SET static_settings = ?, ai_label = ?, revision = revision + 1,
				updated_at = ?, updated_by = ? WHERE id = ?`,
		)
		.bind(
			JSON.stringify({ ...settings, disclaimer: input.variant }),
			input.aiLabel ? 1 : 0,
			nowIso(),
			editor,
			input.id,
		)
		.run();
	return ok();
}
