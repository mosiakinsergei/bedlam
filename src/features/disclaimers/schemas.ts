import { z } from "zod";
import { idSchema } from "#/features/admin/schemas";

/** What a welcome offer is for: the casino or the sportsbook. */
export const PRODUCTS = ["casino", "sport"] as const;
export type Product = (typeof PRODUCTS)[number];

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
	z
		.string()
		.trim()
		.max(max)
		.nullable()
		.transform((v) => (v ? v : null));

/** Adds (no `id`) or changes a welcome offer. */
export const offerInput = z
	.object({
		id: idSchema.optional(),
		revision: z.number().int().positive().optional(),
		marketId: idSchema,
		brandId: idSchema.nullable(),
		product: z.enum(PRODUCTS),
		offer: text(500),
		terms: optionalText(4000),
		note: optionalText(500),
	})
	.refine((o) => o.product === "sport" || o.terms === null, {
		message: "A casino offer's terms are the market's PSMM disclaimer.",
		path: ["terms"],
	});
export type OfferInput = z.infer<typeof offerInput>;

/** Adds (no `id`) or changes a brand's own disclaimer in a market. */
export const brandDisclaimerInput = z.object({
	id: idSchema.optional(),
	revision: z.number().int().positive().optional(),
	marketId: idSchema,
	brandId: idSchema,
	channel: z.enum(["osmm", "psmm"]),
	variant: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-]{1,40}$/, "Use letters, digits or dashes."),
	body: text(4000),
});
export type BrandDisclaimerInput = z.infer<typeof brandDisclaimerInput>;

export const byId = z.object({ id: idSchema });

/**
 * The page's shareable state: the market's code (`geo`, as the library's
 * own `market` is kept across pages) and a brand's slug.
 */
export const disclaimersSearch = z.object({
	geo: z.string().max(32).optional().catch(undefined),
	brand: z.string().max(80).optional().catch(undefined),
});
