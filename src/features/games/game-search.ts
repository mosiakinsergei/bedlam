import { z } from "zod";

export const GAME_TABS = ["assets", "motion", "projects"] as const;
export type GameTab = (typeof GAME_TABS)[number];

const id = z.string().trim().min(1).max(64).optional().catch(undefined);

/** Deep-linkable game page state; invalid values fall back to defaults. */
export const gameSearchSchema = z.object({
	tab: z
		.preprocess(
			// Raw and edited screencasts used to be separate tabs; keep old links working.
			(v) => (v === "raw" || v === "edited" ? "motion" : v),
			z.enum(GAME_TABS).optional(),
		)
		.catch(undefined),
	/** Add-content mode: upload files and add links and projects. */
	edit: z.boolean().optional().catch(undefined),
	project: id,
	brand: id,
	pmarket: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-]{1,32}$/)
		.optional()
		.catch(undefined),
});
