import { formatAmount, type Version } from "#/features/automation/formats";
import type { WinRule } from "#/features/automation/win-limits";
import { resolveVariants } from "#/features/compliance/disclaimer-texts";
import type {
	LibraryBrandText,
	LibraryMarket,
	LibraryOffer,
} from "#/server/db/disclaimer-library.server";
import type { Product } from "./schemas";

/** What the Disclaimers page shows for one market and brand, as cards. */

export const slugOf = (name: string) =>
	name
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

export interface BrandOption {
	slug: string;
	/** null: every brand without its own texts or offers. */
	id: string | null;
	name: string;
}

export const OTHER_BRANDS = "other";

/**
 * The brands with their own offers or texts in the market, then "Other
 * brands"; empty when every brand shares the market's.
 */
export function brandOptions(
	market: LibraryMarket,
	brands: { id: string; name: string }[],
): BrandOption[] {
	const own = new Set<string>();
	for (const t of market.brandTexts) own.add(t.brandId);
	for (const o of market.offers) if (o.brandId) own.add(o.brandId);
	if (own.size === 0) return [];
	return [
		...brands
			.filter((b) => own.has(b.id))
			.map((b) => ({ slug: slugOf(b.name), id: b.id, name: b.name })),
		{ slug: OTHER_BRANDS, id: null, name: "Other brands" },
	];
}

export interface TextBlock {
	/** "default", or a language such as "english". */
	variant: string;
	body: string;
	/** The brand's own text when it replaces the market's. */
	own: LibraryBrandText | null;
}

export type CardKind = "none" | "casino" | "sport" | "psmm" | "pgm";

export interface Card {
	kind: CardKind;
	title: string;
	/** Where the texts are used. */
	usage: string;
	channels: string[];
	/** The offer's headline; null where none is recorded. */
	offer: LibraryOffer | null;
	/** The product the card's offer is for, when it carries one. */
	product: Product | null;
	texts: TextBlock[];
	/** The terms are the sport offer's own, not a channel's disclaimer. */
	ownTerms: boolean;
}

function textsFor(
	market: LibraryMarket,
	channel: Version,
	brandId: string | null,
): TextBlock[] {
	const brand = brandId
		? market.brandTexts.filter((t) => t.brandId === brandId)
		: [];
	const resolved = resolveVariants(
		channel,
		market.texts.filter((t) => t.channel !== "pgm"),
		market.texts.filter((t) => t.channel === "pgm"),
		brand,
	);
	return resolved.map((v) => ({
		...v,
		own:
			brand.find((b) => b.variant === v.variant && b.body === v.body) ?? null,
	}));
}

/** The brand's offer for a product, else every brand's. */
export function offerFor(
	market: LibraryMarket,
	product: Product,
	brandId: string | null,
) {
	const of = (id: string | null) =>
		market.offers.find((o) => o.product === product && o.brandId === id);
	return (brandId ? of(brandId) : undefined) ?? of(null) ?? null;
}

const same = (a: TextBlock[], b: TextBlock[]) =>
	a.length === b.length &&
	a.every((t, i) => t.variant === b[i].variant && t.body === b[i].body);

export function cardsFor(
	market: LibraryMarket,
	brandId: string | null,
): Card[] {
	const osmm = textsFor(market, "osmm", brandId);
	const psmm = textsFor(market, "psmm", brandId);
	const cards: Card[] = [
		{
			kind: "none",
			title: "No welcome offer",
			usage: market.noWelcomeOffer
				? "Every ad in this market"
				: "OSMM, and any ad without an offer",
			channels: market.noWelcomeOffer ? ["OSMM", "PSMM"] : ["OSMM"],
			offer: null,
			product: null,
			texts: osmm,
			ownTerms: false,
		},
	];
	if (market.noWelcomeOffer) {
		if (!same(osmm, psmm))
			cards.push({
				kind: "psmm",
				title: "Paid social",
				usage: "PSMM ads",
				channels: ["PSMM"],
				offer: null,
				product: null,
				texts: psmm,
				ownTerms: false,
			});
	} else {
		cards.push({
			kind: "casino",
			title: "Casino welcome offer",
			usage: "PSMM with the casino offer. Campaigns use this text.",
			channels: ["PSMM"],
			offer: offerFor(market, "casino", brandId),
			product: "casino",
			texts: psmm,
			ownTerms: false,
		});
		const sport = offerFor(market, "sport", brandId);
		if (sport)
			cards.push({
				kind: "sport",
				title: "Sport welcome offer",
				usage: "Sportsbook ads with the sport offer",
				channels: ["PSMM"],
				offer: sport,
				product: "sport",
				texts: sport.terms
					? [{ variant: "default", body: sport.terms, own: null }]
					: psmm,
				ownTerms: Boolean(sport.terms),
			});
	}
	if (market.texts.some((t) => t.channel === "pgm"))
		cards.push({
			kind: "pgm",
			title: "YouTube",
			usage: "PGM in-stream ads",
			channels: ["PGM"],
			offer: null,
			product: null,
			texts: textsFor(market, "pgm", brandId),
			ownTerms: false,
		});
	return cards;
}

export interface WinLine {
	channels: string[];
	/** False: no win amount may appear on the slot. */
	showsWin: boolean;
	/** "Up to 100 kr", "900 kr to 1.000 kr", "No win amount" or "No limit set". */
	text: string;
}

/**
 * The win the slot may show, per channel, in the market's amounts. YouTube
 * follows OSMM's rule; channels with the same rule share a line.
 */
export function winLines(market: LibraryMarket): WinLine[] {
	const money = (n: number) =>
		market.amountFormat ? formatAmount(n, market.amountFormat) : String(n);
	const describe = (rule: WinRule | null) => {
		if (!rule) return "No limit set";
		if (!rule.showsWin) return "No win amount";
		if (rule.min !== null && rule.max !== null)
			return rule.min === rule.max
				? `Exactly ${money(rule.max)}`
				: `${money(rule.min)} to ${money(rule.max)}`;
		if (rule.max !== null) return `Up to ${money(rule.max)}`;
		if (rule.min !== null) return `At least ${money(rule.min)}`;
		return "Any amount";
	};
	const line = (channels: string[], rule: WinRule | null): WinLine => ({
		channels,
		showsWin: rule?.showsWin ?? true,
		text: describe(rule),
	});
	const { osmm, psmm } = market.win;
	if (describe(osmm) === describe(psmm))
		return [line(["OSMM", "PSMM", "YouTube"], osmm)];
	return [line(["OSMM", "YouTube"], osmm), line(["PSMM"], psmm)];
}

/**
 * A variant's name for people: "default" is the market's standard text, the
 * others a language or a version ("sport-odds" reads "Sport odds").
 */
export const variantLabel = (variant: string) =>
	variant === "default"
		? "Default"
		: (variant.charAt(0).toUpperCase() + variant.slice(1)).replace(/-/g, " ");

/** Everything a person might search a market by. */
export function marketHaystack(
	market: LibraryMarket,
	brands: { id: string; name: string }[],
) {
	const names = new Set(
		[
			...market.brandTexts.map((t) => t.brandId),
			...market.offers.map((o) => o.brandId),
		]
			.map((id) => brands.find((b) => b.id === id)?.name)
			.filter(Boolean),
	);
	return [
		market.name,
		market.code,
		...names,
		...market.texts.map((t) => t.body),
		...market.brandTexts.map((t) => t.body),
		...market.offers.flatMap((o) => [o.offer, o.terms ?? ""]),
	]
		.join("\n")
		.toLowerCase();
}
