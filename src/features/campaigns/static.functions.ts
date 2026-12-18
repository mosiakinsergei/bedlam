import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { requireUser } from "#/server/auth/guards.server";
import {
	getAiKeys,
	getDb,
	getMedia,
	getRenderer,
} from "#/server/config.server";
import { listMarketRules } from "#/server/db/market-rules.server";
import { slotImageChoices } from "#/server/db/slot-images.server";
import * as statics from "#/server/db/static-campaigns.server";
import { listWinLimits } from "#/server/db/win-limits.server";
import {
	artEdit,
	disclaimerChoice,
	formatArtInput,
	gameLogoInput,
	imageRef,
	offerSave,
	staticRef,
	staticRenderInput,
	staticSave,
} from "./static";

/** Brands (with a logo to show), markets and win rules for New campaign. */
export const getNewCampaignDataFn = createServerFn().handler(async () => {
	await requireUser();
	const db = getDb();
	const [brands, markets] = await db.batch([
		db.prepare(
			`SELECT b.id, b.name, (SELECT f.id FROM brand_files f WHERE f.brand_id = b.id
				AND f.kind IN ('logo_light', 'logo_dark') ORDER BY f.kind = 'logo_light' DESC LIMIT 1) AS logo_id,
				(SELECT json_group_array(bm.market_id) FROM brand_markets bm WHERE bm.brand_id = b.id) AS market_ids
			FROM brands b WHERE b.archived_at IS NULL ORDER BY b.name COLLATE NOCASE`,
		),
		db.prepare(
			`SELECT m.id, m.code, m.name, l.language FROM markets m
			LEFT JOIN market_locales l ON l.market_id = m.id ORDER BY m.name COLLATE NOCASE`,
		),
	]);
	return {
		brands: (
			brands.results as {
				id: string;
				name: string;
				logo_id: string | null;
				market_ids: string | null;
			}[]
		).map((b) => ({
			id: b.id,
			name: b.name,
			logoUrl: b.logo_id ? `/media/brand/${b.logo_id}?variant=inline` : null,
			/** The markets the brand runs in, listed first in New campaign. */
			marketIds: JSON.parse(b.market_ids ?? "[]") as string[],
		})),
		markets: markets.results as {
			id: string;
			code: string;
			name: string;
			language: string | null;
		}[],
		winLimits: await listWinLimits(db),
		marketRules: await listMarketRules(db),
	};
});

export const getStaticFn = createServerFn()
	.validator(staticRef)
	.handler(async ({ data }) => {
		const { isAdmin } = await requireUser();
		const part = await statics.getStaticPart(getDb(), data.id, isAdmin);
		if (!part) throw notFound();
		return {
			...part,
			setup: {
				ai: Boolean(getAiKeys().openrouterKey),
				render: getRenderer() !== null,
			},
		};
	});

export const startStaticFn = createServerFn({ method: "POST" })
	.validator(staticRef)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.startStatic(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
		);
	});

export const selectImageFn = createServerFn({ method: "POST" })
	.validator(imageRef)
	.handler(async ({ data }) => {
		await requireUser();
		return statics.selectImage(getDb(), data);
	});

/** Changes an art option with every model the person picked, at once. */
export const editArtFn = createServerFn({ method: "POST" })
	.validator(artEdit)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.editArt(getDb(), getMedia(), data, email, getAiKeys());
	});

/** PSMM: the welcome offer from the market's disclaimer, when there is none. */
export const suggestOfferFn = createServerFn({ method: "POST" })
	.validator(staticRef)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.suggestOffer(getDb(), data.id, email, getAiKeys());
	});

/**
 * The YouTube PGM version's 16:9 art from the pick (fal.ai Bria Expand),
 * only for a campaign with that version; `again` makes a new one beside it.
 */
export const makeWideFn = createServerFn({ method: "POST" })
	.validator(staticRef.extend({ again: z.boolean().default(false) }))
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.makeWide(
			getDb(),
			getMedia(),
			data.id,
			email,
			getAiKeys(),
			data.again,
		);
	});

export const saveStaticFn = createServerFn({ method: "POST" })
	.validator(staticSave)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.saveStatic(getDb(), data, email);
	});

/** Paints the art out where it leaves gaps in one format. */
export const expandForFormatFn = createServerFn({ method: "POST" })
	.validator(formatArtInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.expandForFormat(
			getDb(),
			getMedia(),
			data,
			email,
			getAiKeys(),
		);
	});

/** The channel's formats' props for the editor's live preview. */
export const getStaticPreviewFn = createServerFn()
	.validator(staticRef)
	.handler(async ({ data }) => {
		await requireUser();
		return statics.staticPreviewSpecs(getDb(), data.id);
	});

export const startStaticRendersFn = createServerFn({ method: "POST" })
	.validator(staticRenderInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.startStaticRenders(
			getDb(),
			data.id,
			data.fileType,
			email,
			getRenderer(),
		);
	});

export const getStaticRendersFn = createServerFn()
	.validator(staticRef)
	.handler(async ({ data }) => {
		await requireUser();
		return statics.getStaticRenders(getDb(), data.id);
	});

/** The game logo every format shows, static and video; null: automatic. */
export const setGameLogoFn = createServerFn({ method: "POST" })
	.validator(gameLogoInput)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.setGameLogo(getDb(), data, email);
	});

/** PSMM: the one welcome offer the static ads and the video show. */
export const saveOfferFn = createServerFn({ method: "POST" })
	.validator(offerSave)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.saveOffer(getDb(), data, email);
	});

/** The disclaimer language and AI label switch, shared with the videos. */
export const setDisclaimerFn = createServerFn({ method: "POST" })
	.validator(disclaimerChoice)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.setDisclaimer(getDb(), data, email);
	});

/** The game's slot images, for slot-led static art. */
export const getSlotImagesFn = createServerFn()
	.validator(z.object({ gameId: idSchema }))
	.handler(async ({ data }) => {
		await requireUser();
		return slotImageChoices(getDb(), data.gameId);
	});

/** Picks the slot image slot-led static art is built on (null: the first). */
export const setSlotImageFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id: idSchema,
			revision: z.number().int().positive(),
			slotAssetId: idSchema.nullable(),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireUser();
		return statics.setSlotImage(getDb(), data, email);
	});
