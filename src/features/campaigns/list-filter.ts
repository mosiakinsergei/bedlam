import { z } from "zod";
import { normalizeName, slugify } from "#/lib/normalize";

/**
 * The Campaigns list's search and filters, kept in the URL like the
 * Library's. Every value is optional; anything invalid or unknown falls back
 * to "all" (and an empty search), so a stale link still opens the list. The
 * keys differ from the Library's `q` and `market`, which the root route
 * keeps across pages.
 */
export const CAMPAIGN_TYPES = ["static", "motion"] as const;
export const CHANNEL_FILTERS = ["osmm", "psmm", "later"] as const;
/** Finished (videos or files ready) or still being made. */
export const STATUS_FILTERS = ["ready", "working"] as const;

const slugParam = z
	.string()
	.trim()
	.toLowerCase()
	.regex(/^[a-z0-9-]{1,80}$/)
	.optional()
	.catch(undefined);

export const campaignsSearchSchema = z.object({
	search: z
		.string()
		.trim()
		.max(100)
		.transform((v) => v || undefined)
		.optional()
		.catch(undefined),
	/** Game slug. */
	game: slugParam,
	/** Brand name as a slug ("topbet"). */
	brand: slugParam,
	/** Market code ("dk", "ca-on"). */
	marketCode: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-]{1,32}$/)
		.optional()
		.catch(undefined),
	type: z.enum(CAMPAIGN_TYPES).optional().catch(undefined),
	/** OSMM, PSMM, or "later": not chosen yet. */
	channel: z.enum(CHANNEL_FILTERS).optional().catch(undefined),
	status: z.enum(STATUS_FILTERS).optional().catch(undefined),
});
export type CampaignsSearch = z.infer<typeof campaignsSearchSchema>;

export interface ListCampaign {
	id: string;
	game: { id: string; name: string; slug: string };
	brand: { id: string; name: string };
	market: { id: string; code: string; name: string };
	channel: "osmm" | "psmm";
	channelChosen: boolean;
	kind: (typeof CAMPAIGN_TYPES)[number];
	updatedAt: string;
	/** Where it stands; `next` is null once its videos or files are ready. */
	progress?: { next: unknown | null };
}

/** Its videos (or files, for a static campaign) are made. */
export const isReady = (c: ListCampaign) => c.progress?.next === null;

export interface CampaignsFilter {
	q: string;
	game: string | null;
	brand: string | null;
	market: string | null;
	type: (typeof CAMPAIGN_TYPES)[number] | null;
	channel: (typeof CHANNEL_FILTERS)[number] | null;
	status: (typeof STATUS_FILTERS)[number] | null;
}

export const brandSlug = (name: string) => slugify(name);

/** Drops filters that match no campaign's game, brand or market. */
export function resolveFilter(
	search: CampaignsSearch,
	campaigns: readonly ListCampaign[],
): CampaignsFilter {
	const has = (pick: (c: ListCampaign) => string, value: string | undefined) =>
		value && campaigns.some((c) => pick(c) === value) ? value : null;
	return {
		q: search.search?.trim() ?? "",
		game: has((c) => c.game.slug, search.game),
		brand: has((c) => brandSlug(c.brand.name), search.brand),
		market: has((c) => c.market.code, search.marketCode),
		type: search.type ?? null,
		channel: search.channel ?? null,
		status: search.status ?? null,
	};
}

/** What the search box matches: game, brand, market, channel and type. */
function haystack(c: ListCampaign) {
	return normalizeName(
		[
			c.game.name,
			c.brand.name,
			c.market.name,
			c.market.code,
			c.channelChosen ? c.channel : "",
			c.kind,
		].join(" "),
	);
}

export function filterCampaigns<T extends ListCampaign>(
	campaigns: readonly T[],
	f: CampaignsFilter,
): T[] {
	const words = normalizeName(f.q).split(" ").filter(Boolean);
	return campaigns.filter((c) => {
		if (f.game && c.game.slug !== f.game) return false;
		if (f.brand && brandSlug(c.brand.name) !== f.brand) return false;
		if (f.market && c.market.code !== f.market) return false;
		if (f.type && c.kind !== f.type) return false;
		if (f.channel === "later" && c.channelChosen) return false;
		if (
			f.channel &&
			f.channel !== "later" &&
			(!c.channelChosen || c.channel !== f.channel)
		)
			return false;
		if (f.status && isReady(c) !== (f.status === "ready")) return false;
		if (!words.length) return true;
		const text = haystack(c);
		return words.every((w) => text.includes(w));
	});
}

export interface GameGroup<T extends ListCampaign> {
	game: T["game"];
	count: number;
	/** How many of them are ready. */
	ready: number;
	brands: { brand: T["brand"]; ready: number; campaigns: T[] }[];
}

const collator = new Intl.Collator("en", {
	sensitivity: "base",
	numeric: true,
});

/**
 * Campaigns grouped by game, then by brand. Games come in order of their
 * latest change (as the list was ordered before grouping), brands A–Z, and
 * each brand's campaigns latest change first.
 */
export function groupCampaigns<T extends ListCampaign>(
	campaigns: readonly T[],
): GameGroup<T>[] {
	const sorted = [...campaigns].sort(
		(a, b) =>
			b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
	);
	const games = new Map<string, GameGroup<T>>();
	for (const c of sorted) {
		let group = games.get(c.game.id);
		if (!group) {
			group = { game: c.game, count: 0, ready: 0, brands: [] };
			games.set(c.game.id, group);
		}
		group.count++;
		let brand = group.brands.find((b) => b.brand.id === c.brand.id);
		if (!brand) {
			brand = { brand: c.brand, ready: 0, campaigns: [] };
			group.brands.push(brand);
		}
		brand.campaigns.push(c);
		if (isReady(c)) {
			group.ready++;
			brand.ready++;
		}
	}
	for (const group of games.values())
		group.brands.sort((a, b) => collator.compare(a.brand.name, b.brand.name));
	return [...games.values()];
}
