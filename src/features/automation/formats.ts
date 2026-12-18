import { z } from "zod";
import type { FormatId, RenderFormat } from "#/render/types";

/** Paid (PSMM) and organic (OSMM) social media: what a campaign is made for. */
export const CHANNELS = ["osmm", "psmm"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = {
	osmm: "OSMM (organic)",
	psmm: "PSMM (paid)",
};

/**
 * Channels an ad format can carry zones for, and the versions a campaign
 * can show: OSMM, PSMM and YouTube PGM. PGM is never a campaign's channel;
 * a person adds it to a campaign as an extra version (owner, 2026-10-23).
 */
export const ZONE_CHANNELS = ["osmm", "psmm", "pgm"] as const;
export type ZoneChannel = (typeof ZONE_CHANNELS)[number];
export const ZONE_CHANNEL_LABELS: Record<ZoneChannel, string> = {
	...CHANNEL_LABELS,
	pgm: "PGM (YouTube)",
};

/** Every ad_formats row: the templates' formats, YouTube included. */
export type AdFormatId = FormatId;

/** A version a campaign shows and renders: OSMM, PSMM or YouTube PGM. */
export type Version = ZoneChannel;

/**
 * The version the editors show: PGM once a person added it and switched
 * to it, otherwise the campaign's channel. `pgm_at`/`pgm_shown` are absent
 * on a database before migration 0046, which reads as no PGM version.
 */
export function versionOf(row: {
	channel: Channel;
	pgm_at?: string | null;
	pgm_shown?: number | null;
}): Version {
	return row.pgm_at && row.pgm_shown === 1 ? "pgm" : row.channel;
}

/**
 * The channel whose rules a version follows where it has none of its own:
 * PGM shows copy (no welcome offer) and uses OSMM's win rule. Its
 * disclaimers are its own when approved, else OSMM's (adCompliance).
 */
export const rulesChannel = (version: Version): Channel =>
	version === "pgm" ? "osmm" : version;

/**
 * The owner's sizes and safe zones (2026-10-23, docs/safe-zones.md): the
 * only valid channel × format pairs, in the order files are listed. Any
 * other pair (an OSMM square or 4:5, 1200x628 anywhere) is legacy: never
 * offered or rendered again, but old renders and settings that name it
 * still read.
 */
export const VALID_FORMATS = {
	psmm: ["stories", "reels", "portrait", "square"],
	osmm: ["reels", "stories"],
	pgm: ["youtube"],
} as const satisfies Record<ZoneChannel, readonly AdFormatId[]>;

/** Formats no channel uses any more; kept for old renders and settings. */
export const LEGACY_FORMATS: readonly AdFormatId[] = ["landscape"];

export function isValidFormat(channel: ZoneChannel, id: string): boolean {
	return (VALID_FORMATS[channel] as readonly string[]).includes(id);
}

/** The formats a campaign's files are made in for a version, in order. */
export function formatsFor(version: Version): FormatId[] {
	return [...VALID_FORMATS[version]];
}

/** The channels a format is valid for; empty for a legacy format. */
export function channelsOf(id: string): ZoneChannel[] {
	return ZONE_CHANNELS.filter((c) => isValidFormat(c, id));
}

/** x, y, width, height in pixels of the format's canvas. */
export type Rect = [number, number, number, number];

const rect = z.tuple([
	z.number().int().min(0),
	z.number().int().min(0),
	z.number().int().positive(),
	z.number().int().positive(),
]);

const channelZones = z.object({
	/** Where copy, logos, the offer and the disclaimer may sit. */
	safe: z.array(rect).min(1).max(6),
	offer: rect.nullable(),
	/** The disclaimer's own box; null: the bottom of the first safe box. */
	disclaimer: rect.nullable(),
	/**
	 * The part a cover shows where the platform crops it (the OSMM Reels
	 * cover in the profile grid). A guide only.
	 */
	cover: rect.optional(),
	/** false: the brand logo is left out (OSMM Stories). */
	brandLogo: z.boolean().optional(),
});
export type ChannelZones = z.infer<typeof channelZones>;

/**
 * Zones per channel. A format carries zones for the channels it was made
 * for; older rows carry OSMM zones for formats OSMM no longer uses, which
 * are kept as they were and never read for new files.
 */
export const zonesSchema = z
	.object({
		osmm: channelZones.optional(),
		psmm: channelZones.optional(),
		pgm: channelZones.optional(),
	})
	.refine((v) => ZONE_CHANNELS.some((c) => v[c]), "Add zones for a channel.");
export type Zones = z.infer<typeof zonesSchema>;

/** Every box must sit inside the canvas. Returns problems, empty when fine. */
export function checkZones(zones: Zones, width: number, height: number) {
	const problems: string[] = [];
	for (const channel of ZONE_CHANNELS) {
		const z = zones[channel];
		if (!z) continue;
		const boxes: [string, Rect | null | undefined][] = [
			...z.safe.map((r, i) => [`safe area ${i + 1}`, r] as [string, Rect]),
			["offer line", z.offer],
			["disclaimer", z.disclaimer],
			["cover", z.cover],
		];
		for (const [name, r] of boxes) {
			if (!r) continue;
			const [x, y, w, h] = r;
			if (x + w > width || y + h > height)
				problems.push(
					`${channel.toUpperCase()} ${name} runs past the ${width}×${height} canvas.`,
				);
		}
	}
	return problems;
}

export function parseZones(value: unknown): Zones | null {
	if (typeof value !== "string") return null;
	try {
		const parsed = zonesSchema.safeParse(JSON.parse(value));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

/**
 * A format's zones for a channel when the pair is valid; null for a legacy
 * pair (an OSMM square) or a row without that channel's zones.
 */
export function validZones(
	id: string,
	zones: Zones | null,
	channel: ZoneChannel,
): ChannelZones | null {
	if (!zones || !isValidFormat(channel, id)) return null;
	return zones[channel] ?? null;
}

/** What the templates read of a format for one channel. */
export function renderFormatOf(
	id: FormatId,
	size: { width: number; height: number },
	zones: ChannelZones,
): RenderFormat {
	return {
		id,
		width: size.width,
		height: size.height,
		safe: zones.safe,
		disclaimer: zones.disclaimer,
		offer: zones.offer,
		...(zones.brandLogo === false && { brandLogo: false }),
		...(zones.cover && { cover: zones.cover }),
	};
}

/**
 * Writes an amount the way a market does, e.g. 2500 → "2.500 kr" for DK.
 * Whole numbers only show decimals when they have a fraction.
 */
export function formatAmount(
	amount: number,
	locale: {
		amountPattern: string;
		thousandsSeparator: string;
		decimalSeparator: string;
	},
): string {
	const negative = amount < 0;
	const [whole, fraction] = Math.abs(amount).toFixed(2).split(".");
	const grouped = whole.replace(
		/\B(?=(\d{3})+(?!\d))/g,
		locale.thousandsSeparator,
	);
	const number =
		(negative ? "-" : "") +
		grouped +
		(fraction === "00" ? "" : locale.decimalSeparator + fraction);
	return locale.amountPattern.replace("{amount}", number);
}

/** Placeholders a disclaimer may contain, filled from the campaign. */
export const DISCLAIMER_PLACEHOLDERS = [
	"offer_pct",
	"max_bonus",
	"min_deposit",
	"wagering",
	"free_spins",
] as const;

/** Placeholders used in a disclaimer body, and any that aren't recognised. */
export function disclaimerPlaceholders(body: string) {
	const used = [...body.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]);
	const known = new Set<string>(DISCLAIMER_PLACEHOLDERS);
	return {
		used: [...new Set(used)],
		unknown: [...new Set(used.filter((p) => !known.has(p)))],
	};
}
