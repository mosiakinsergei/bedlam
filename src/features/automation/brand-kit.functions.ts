import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { requireAdmin } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import * as kits from "#/server/db/brand-kits.server";
import { getModels } from "#/server/db/campaigns.server";
import { listBrands } from "#/server/db/catalog.server";
import {
	deleteBrandFile,
	updateBrandFile,
} from "#/server/storage/brand-files.server";
import {
	adFormatUpdate,
	brandFileUpdate,
	marketLocaleInput,
	textStyleInput,
	textStyleUpdate,
} from "./schemas";

const byId = z.object({ id: idSchema });

export const getBrandKitFn = createServerFn()
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		const kit = await kits.getBrandKit(getDb(), data.id);
		if (!kit) throw notFound();
		const { maxUploadBytes, maxMotionBytes } = getConfig();
		// Videos upload in parts, so they share the motion file limit.
		return { ...kit, maxUploadBytes, maxVideoBytes: maxMotionBytes };
	});

export const setBrandPanelColorFn = createServerFn({ method: "POST" })
	.validator(
		z.object({
			id: idSchema,
			color: z
				.string()
				.regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #0A1F44")
				.nullable(),
		}),
	)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return kits.setBrandPanelColor(getDb(), data, email);
	});

export const getBrandKitIndexFn = createServerFn().handler(async () => {
	await requireAdmin();
	const db = getDb();
	const [brands, counts] = await Promise.all([
		listBrands(db),
		kits.brandKitCounts(db),
	]);
	return brands.map((b) => ({
		id: b.id,
		name: b.name,
		archived: b.archived,
		files: counts[b.id]?.files ?? 0,
		styles: counts[b.id]?.styles ?? 0,
	}));
});

export const updateBrandFileFn = createServerFn({ method: "POST" })
	.validator(brandFileUpdate)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return updateBrandFile(getDb(), data, email);
	});

export const deleteBrandFileFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return deleteBrandFile(getDb(), getMedia(), data.id);
	});

export const createTextStyleFn = createServerFn({ method: "POST" })
	.validator(textStyleInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return kits.createTextStyle(getDb(), data, email);
	});

export const updateTextStyleFn = createServerFn({ method: "POST" })
	.validator(textStyleUpdate)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return kits.updateTextStyle(getDb(), data, email);
	});

export const deleteTextStyleFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return kits.deleteTextStyle(getDb(), data.id);
	});

export const getAutomationSettingsFn = createServerFn().handler(async () => {
	await requireAdmin();
	const [settings, models] = await Promise.all([
		kits.getAutomationSettings(getDb()),
		getModels(getDb()),
	]);
	return { ...settings, models };
});

export const updateAdFormatFn = createServerFn({ method: "POST" })
	.validator(adFormatUpdate)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return kits.updateAdFormat(getDb(), data, email);
	});

export const saveMarketLocaleFn = createServerFn({ method: "POST" })
	.validator(marketLocaleInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return kits.saveMarketLocale(getDb(), data, email);
	});
