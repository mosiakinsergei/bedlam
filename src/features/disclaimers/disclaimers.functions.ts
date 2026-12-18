import { createServerFn } from "@tanstack/react-start";
import { requireAdmin, requireUser } from "#/server/auth/guards.server";
import { getDb } from "#/server/config.server";
import * as library from "#/server/db/disclaimer-library.server";
import { getAiLabel } from "#/server/storage/shared-compliance.server";
import { brandDisclaimerInput, byId, offerInput } from "./schemas";

/** Everyone reads the approved disclaimers; admins edit offers and brands' texts. */
export const getDisclaimerLibraryFn = createServerFn().handler(async () => {
	const { isAdmin } = await requireUser();
	const [data, aiLabel] = await Promise.all([
		library.getDisclaimerLibrary(getDb()),
		getAiLabel(getDb()),
	]);
	return {
		...data,
		isAdmin,
		aiLabel: aiLabel
			? {
					filename: aiLabel.original_filename,
					previewUrl: aiLabel.inline_preview
						? `/media/compliance/ai-label?variant=inline&v=${aiLabel.id}`
						: null,
					downloadUrl: `/media/compliance/ai-label?v=${aiLabel.id}`,
				}
			: null,
	};
});

export const saveOfferFn = createServerFn({ method: "POST" })
	.validator(offerInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return library.saveOffer(getDb(), data, email);
	});

export const deleteOfferFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return library.deleteOffer(getDb(), data.id);
	});

export const saveBrandDisclaimerFn = createServerFn({ method: "POST" })
	.validator(brandDisclaimerInput)
	.handler(async ({ data }) => {
		const { email } = await requireAdmin();
		return library.saveBrandDisclaimer(getDb(), data, email);
	});

export const deleteBrandDisclaimerFn = createServerFn({ method: "POST" })
	.validator(byId)
	.handler(async ({ data }) => {
		await requireAdmin();
		return library.deleteBrandDisclaimer(getDb(), data.id);
	});
