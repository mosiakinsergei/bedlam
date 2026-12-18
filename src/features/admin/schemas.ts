import { z } from "zod";
import { GAME_CATEGORIES } from "#/features/games/categories";
import { parseProviderUrl } from "#/features/games/provider-links";

const name = z.string().trim().min(1, "Required").max(120);
const aliases = z.array(z.string().trim().max(120)).max(30).default([]);
export const idSchema = z.string().trim().min(1).max(64);
export const revisionSchema = z.number().int().positive();

export const providerInput = z.object({ name, aliases });
export const providerUpdate = providerInput.extend({
	id: idSchema,
	revision: revisionSchema,
});

export const marketInput = z.object({
	code: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-]{1,32}$/, "Use 1–32 letters, numbers, or dashes"),
	name,
});
export const marketUpdate = marketInput.extend({
	id: idSchema,
	revision: revisionSchema,
});

export const brandInput = z.object({
	name,
	/** The markets the brand runs in; left out, they stay as they are. */
	marketIds: z.array(idSchema).max(50).optional(),
});
export const brandUpdate = brandInput.extend({
	id: idSchema,
	revision: revisionSchema,
	archived: z.boolean().default(false),
});

const providerUrl = z
	.string()
	.trim()
	.max(2000)
	.transform((value, ctx) => {
		if (!value) return null;
		const url = parseProviderUrl(value);
		if (!url) {
			ctx.addIssue({
				code: "custom",
				message: "Use an https link to a known provider website",
			});
			return z.NEVER;
		}
		return url;
	});

export const gameInput = z.object({
	name,
	providerId: idSchema,
	category: z.enum(GAME_CATEGORIES).default("slot"),
	aliases,
	providerUrl: providerUrl.optional(),
	slug: z
		.string()
		.trim()
		.toLowerCase()
		.regex(
			/^[a-z0-9]+(?:-[a-z0-9]+)*$/,
			"Lowercase letters, numbers and single dashes",
		)
		.max(80)
		.optional(),
});
export const gameUpdate = gameInput.extend({
	id: idSchema,
	revision: revisionSchema,
	slug: gameInput.shape.slug.unwrap(),
	// Required on update so an omitted field never resets a live game to slot.
	category: z.enum(GAME_CATEGORIES),
	// Required so an omitted field never clears a recorded link; "" clears it.
	providerUrl,
});

export const rankingInput = z.object({
	marketId: idSchema,
	revision: revisionSchema,
	gameIds: z.array(idSchema).max(1000),
});

export type ProviderInput = z.input<typeof providerInput>;
export type ProviderUpdate = z.input<typeof providerUpdate>;
export type MarketInput = z.infer<typeof marketInput>;
export type MarketUpdate = z.infer<typeof marketUpdate>;
export type BrandInput = z.infer<typeof brandInput>;
export type BrandUpdate = z.input<typeof brandUpdate>;
// providerUrl arrives validated: a normalized URL, or null to clear it.
type ParsedProviderUrl = { providerUrl?: string | null };
export type GameInput = Omit<z.input<typeof gameInput>, "providerUrl"> &
	ParsedProviderUrl;
export type GameUpdate = Omit<z.input<typeof gameUpdate>, "providerUrl"> &
	ParsedProviderUrl;
export type RankingInput = z.infer<typeof rankingInput>;
