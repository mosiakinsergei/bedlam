import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";
import { badgeSizes } from "#/features/automation/badge-sizes";
import { marketRulesInput } from "#/features/compliance/rules";
import { requireAdmin } from "#/server/auth/guards.server";
import { getConfig, getDb, getMedia } from "#/server/config.server";
import * as compliance from "#/server/db/compliance.server";
import {
	listMarketRules,
	saveMarketRules,
} from "#/server/db/market-rules.server";
import { listWinLimits, saveWinLimit } from "#/server/db/win-limits.server";
import {
	deleteComplianceFile,
	updateComplianceFile,
} from "#/server/storage/brand-files.server";
import { getAiLabel } from "#/server/storage/shared-compliance.server";
import {
	brandFileUpdate,
	disclaimerInput,
	disclaimerRef,
	disclaimerUpdate,
	winLimitInput,
} from "./schemas";

/** Market compliance: licence badges, disclaimers and win limits, shared by every brand. */

const byId = z.object({ id: idSchema });

export const getComplianceFn = createServerFn().handler(async () => {
	await requireAdmin();
	const aiLabel = await getAiLabel(getDb());
	return {
		markets: await compliance.getCompliance(getDb()),
		rules: await listMarketRules(getDb()),
		aiLabel: aiLabel
			? {
					filename: aiLabel.original_filename,
					width: aiLabel.width,
					height: aiLabel.height,
					previewUrl: aiLabel.inline_preview
						? `/media/compliance/ai-label?variant=inline&v=${aiLabel.id}`
						: null,
				}
			: null,
		winLimits: await listWinLimits(getDb()),
		maxUploadBytes: getConfig().maxUploadBytes,
	};
});

export const updateComplianceFileFn = createServerFn({ method: "POST" })
	.validator(brandFileUpdate)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return updateComplianceFile(getDb(), data, email);
	});

export const deleteComplianceFileFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return deleteComplianceFile(getDb(), getMedia(), data.id);
	});

export const createDisclaimerFn = createServerFn({ method: "POST" })
	.validator(disclaimerInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return compliance.createDisclaimer(getDb(), data, email);
	});

export const updateDisclaimerFn = createServerFn({ method: "POST" })
	.validator(disclaimerUpdate)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return compliance.updateDisclaimer(getDb(), data, email);
	});

export const approveDisclaimerFn = createServerFn({ method: "POST" })
	.validator(disclaimerRef)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return compliance.approveDisclaimer(getDb(), data, email);
	});

export const newDisclaimerVersionFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return compliance.newDisclaimerVersion(getDb(), data.id, email);
	});

export const deleteDisclaimerFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return compliance.deleteDisclaimer(getDb(), data.id);
	});

export const saveWinLimitFn = createServerFn({ method: "POST" })
	.validator(winLimitInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return saveWinLimit(getDb(), data, email);
	});

export const setMarketAiLabelFn = createServerFn({ method: "POST" })
	.validator(z.object({ marketId: idSchema, on: z.boolean() }))
	.handler(async ({ data }) => {
		await requireAdmin();
		return compliance.setMarketAiLabel(getDb(), data);
	});

/** How large a market's badges show in each ad format. */
export const setBadgeSizesFn = createServerFn({ method: "POST" })
	.validator(z.object({ marketId: idSchema, sizes: badgeSizes }))
	.handler(async ({ data }) => {
		await requireAdmin();
		return compliance.setBadgeSizes(getDb(), data);
	});

export const moveComplianceFileFn = createServerFn({ method: "POST" })
	.validator(
		z.object({ id: idSchema, direction: z.enum(["earlier", "later"]) }),
	)
	.handler(async ({ data }) => {
		await requireAdmin();
		return compliance.moveComplianceFile(getDb(), data);
	});

/** A market's rules for the AI and the checks before rendering. */
export const saveMarketRulesFn = createServerFn({ method: "POST" })
	.validator(marketRulesInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return saveMarketRules(getDb(), data, email);
	});
