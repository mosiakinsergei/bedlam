import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdmin } from "#/server/auth/guards.server";
import {
	getConfig,
	getDb,
	getMedia,
	getRenderer,
} from "#/server/config.server";
import * as catalog from "#/server/db/catalog.server";
import { getGameDetail } from "#/server/db/content.server";
import { sweepStorageOrphans } from "#/server/storage/assets.server";
import { abortStaleBrandVideoUploads } from "#/server/storage/brand-files.server";
import {
	abortStaleMotionUploads,
	queueMotionPreviews,
} from "#/server/storage/motion.server";
import { nudgePreviews } from "#/server/storage/motion-previews.server";
import {
	brandInput,
	brandUpdate,
	gameInput,
	gameUpdate,
	idSchema,
	marketInput,
	marketUpdate,
	providerInput,
	providerUpdate,
	rankingInput,
} from "./schemas";

const byId = z.object({ id: idSchema });

// Lists -------------------------------------------------------------------

export const getAdminGames = createServerFn().handler(async () => {
	await requireAdmin();
	return catalog.listGamesForAdmin(getDb());
});

/** Everything the game editor needs in one authenticated round trip. */
export const getAdminEditorData = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		const db = getDb();
		const slug = await db
			.prepare("SELECT slug FROM games WHERE id = ?")
			.bind(data.id)
			.first<string>("slug");
		const game = slug
			? await getGameDetail(db, slug, { includeArchived: true })
			: null;
		if (!game) throw notFound();
		const [providers, markets, brands] = await Promise.all([
			catalog.listProviders(db),
			catalog.listMarkets(db),
			catalog.listBrands(db),
		]);
		return {
			game,
			providers,
			markets,
			brands,
			maxUploadBytes: getConfig().maxUploadBytes,
			maxMotionBytes: getConfig().maxMotionBytes,
		};
	});

export const getTaxonomy = createServerFn().handler(async () => {
	await requireAdmin();
	const db = getDb();
	const [providers, markets, brands] = await Promise.all([
		catalog.listProviders(db),
		catalog.listMarkets(db),
		catalog.listBrands(db),
	]);
	return { providers, markets, brands };
});

// Providers ----------------------------------------------------------------

export const createProviderFn = createServerFn({ method: "POST" })
	.validator(providerInput)
	.handler(async ({ data }) =>
		catalog.createProvider(getDb(), data, (await requireAdmin()).email),
	);

export const updateProviderFn = createServerFn({ method: "POST" })
	.validator(providerUpdate)
	.handler(async ({ data }) =>
		catalog.updateProvider(getDb(), data, (await requireAdmin()).email),
	);

export const deleteProviderFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return catalog.deleteProvider(getDb(), data.id);
	});

// Markets ------------------------------------------------------------------

export const createMarketFn = createServerFn({ method: "POST" })
	.validator(marketInput)
	.handler(async ({ data }) =>
		catalog.createMarket(getDb(), data, (await requireAdmin()).email),
	);

export const updateMarketFn = createServerFn({ method: "POST" })
	.validator(marketUpdate)
	.handler(async ({ data }) =>
		catalog.updateMarket(getDb(), data, (await requireAdmin()).email),
	);

export const deleteMarketFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return catalog.deleteMarket(getDb(), data.id);
	});

export const getMarketRankingFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		const ranking = await catalog.getMarketRanking(getDb(), data.id);
		if (!ranking) throw notFound();
		return ranking;
	});

export const saveMarketRankingFn = createServerFn({ method: "POST" })
	.validator(rankingInput)
	.handler(async ({ data }) =>
		catalog.saveMarketRanking(getDb(), data, (await requireAdmin()).email),
	);

// Brands -------------------------------------------------------------------

export const createBrandFn = createServerFn({ method: "POST" })
	.validator(brandInput)
	.handler(async ({ data }) =>
		catalog.createBrand(getDb(), data, (await requireAdmin()).email),
	);

export const updateBrandFn = createServerFn({ method: "POST" })
	.validator(brandUpdate)
	.handler(async ({ data }) =>
		catalog.updateBrand(getDb(), data, (await requireAdmin()).email),
	);

export const deleteBrandFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return catalog.deleteBrand(getDb(), data.id);
	});

// Games --------------------------------------------------------------------

export const createGameFn = createServerFn({ method: "POST" })
	.validator(gameInput)
	.handler(async ({ data }) =>
		catalog.createGame(getDb(), data, (await requireAdmin()).email),
	);

export const updateGameFn = createServerFn({ method: "POST" })
	.validator(gameUpdate)
	.handler(async ({ data }) =>
		catalog.updateGame(getDb(), data, (await requireAdmin()).email),
	);

export const archiveGameFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) =>
		catalog.archiveGame(getDb(), data.id, (await requireAdmin()).email),
	);

export const restoreGameFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) =>
		catalog.restoreGame(getDb(), data.id, (await requireAdmin()).email),
	);

// Storage maintenance ------------------------------------------------------

export const sweepStorageFn = createServerFn({ method: "POST" }).handler(
	async () => {
		await requireAdmin();
		await abortStaleMotionUploads(getDb(), getMedia());
		await abortStaleBrandVideoUploads(getDb(), getMedia());
		return { removed: await sweepStorageOrphans(getDb(), getMedia()) };
	},
);

/**
 * Backfill: queues a WebM preview for every MOV file without one (uploaded
 * before previews, or whose last try failed).
 */
export const queueMotionPreviewsFn = createServerFn({ method: "POST" }).handler(
	async () => {
		await requireAdmin();
		const queued = await queueMotionPreviews(getDb());
		if (queued > 0) await nudgePreviews(getRenderer());
		return { queued };
	},
);
