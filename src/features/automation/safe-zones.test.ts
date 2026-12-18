import { describe, expect, it } from "vitest";
import { disclaimerBox, layoutFor } from "#/render/layout";
import { staticLayoutFor } from "#/render/static";
import type { FormatId, Rect } from "#/render/types";
import { createTestD1 } from "../../../test/d1";
import {
	CHANNELS,
	channelsOf,
	formatsFor,
	isValidFormat,
	parseZones,
	renderFormatOf,
	rulesChannel,
	VALID_FORMATS,
	validZones,
	versionOf,
	ZONE_CHANNELS,
	type ZoneChannel,
	type Zones,
	zonesSchema,
} from "./formats";

/**
 * The owner's safe zones (2026-10-23), measured in pixels from the PNGs in
 * the safe-zone pack; docs/safe-zones.md has the same table.
 */
const MEASURED: Record<
	string,
	{
		size: [number, number];
		zones: Partial<Record<ZoneChannel, unknown>>;
	}
> = {
	stories: {
		size: [1080, 1920],
		zones: {
			osmm: {
				safe: [[65, 145, 950, 1725]],
				offer: null,
				disclaimer: null,
				brandLogo: false,
			},
			psmm: {
				safe: [[65, 145, 950, 1432]],
				offer: null,
				disclaimer: [65, 1741, 950, 141],
			},
		},
	},
	reels: {
		size: [1080, 1920],
		zones: {
			osmm: {
				safe: [
					[60, 222, 960, 806],
					[170, 1028, 740, 507],
				],
				offer: null,
				disclaimer: [170, 1535, 740, 135],
				cover: [0, 285, 1080, 1350],
			},
			psmm: {
				safe: [
					[60, 119, 960, 888],
					[170, 1007, 740, 355],
				],
				offer: null,
				disclaimer: [170, 1362, 740, 118],
			},
		},
	},
	portrait: {
		size: [1080, 1350],
		zones: {
			psmm: { safe: [[33, 33, 1014, 1284]], offer: null, disclaimer: null },
		},
	},
	square: {
		size: [1080, 1080],
		zones: {
			psmm: { safe: [[33, 33, 1014, 1014]], offer: null, disclaimer: null },
		},
	},
	youtube: {
		size: [1920, 1080],
		zones: {
			pgm: {
				safe: [
					[644, 0, 1073, 133],
					[644, 133, 1276, 50],
					[0, 183, 1920, 675],
				],
				offer: null,
				disclaimer: [705, 858, 871, 222],
			},
		},
	},
};

async function storedFormats() {
	const db = createTestD1();
	const { results } = await db
		.prepare("SELECT id, width, height, zones, channels FROM ad_formats")
		.all<{
			id: string;
			width: number;
			height: number;
			zones: string;
			channels: string;
		}>();
	return results.map((r) => ({ ...r, parsed: parseZones(r.zones) }));
}

/** Whether every point of `r` lies in one of `rects` (2 px grid). */
function covered(r: Rect, rects: Rect[]) {
	const [x, y, w, h] = r;
	const hit = (px: number, py: number) =>
		rects.some(
			([sx, sy, sw, sh]) =>
				px >= sx && px <= sx + sw && py >= sy && py <= sy + sh,
		);
	for (let px = x; px <= x + w; px += 2)
		for (let py = y; py <= y + h; py += 2) if (!hit(px, py)) return false;
	return hit(x + w, y + h);
}

const overlaps = (a: Rect, b: Rect) =>
	a[0] < b[0] + b[2] &&
	b[0] < a[0] + a[2] &&
	a[1] < b[1] + b[3] &&
	b[1] < a[1] + a[3];

describe("the owner's format list", () => {
	it("is the only valid set", () => {
		expect(VALID_FORMATS).toEqual({
			psmm: ["stories", "reels", "portrait", "square"],
			osmm: ["reels", "stories"],
			pgm: ["youtube"],
		});
		expect(isValidFormat("osmm", "square")).toBe(false);
		expect(isValidFormat("osmm", "portrait")).toBe(false);
		expect(isValidFormat("psmm", "landscape")).toBe(false);
		expect(isValidFormat("osmm", "landscape")).toBe(false);
		expect(isValidFormat("psmm", "square")).toBe(true);
		expect(formatsFor("osmm")).toEqual(["reels", "stories"]);
		expect(channelsOf("landscape")).toEqual([]);
		expect(channelsOf("reels")).toEqual(["osmm", "psmm"]);
	});

	it("never hands out zones for a legacy pair", () => {
		const legacy: Zones = {
			osmm: { safe: [[135, 0, 810, 945]], offer: null, disclaimer: null },
			psmm: { safe: [[33, 33, 1014, 1014]], offer: null, disclaimer: null },
		};
		expect(validZones("square", legacy, "osmm")).toBeNull();
		expect(validZones("square", legacy, "psmm")?.safe).toEqual([
			[33, 33, 1014, 1014],
		]);
		expect(validZones("landscape", legacy, "psmm")).toBeNull();
		expect(validZones("reels", null, "psmm")).toBeNull();
	});

	it("reads zones for one channel only, and needs at least one", () => {
		expect(
			zonesSchema.safeParse({
				pgm: { safe: [[0, 0, 10, 10]], offer: null, disclaimer: null },
			}).success,
		).toBe(true);
		expect(zonesSchema.safeParse({}).success).toBe(false);
	});
});

describe("the migrated ad_formats rows", () => {
	it("hold the measured zones for every valid pair", async () => {
		const rows = await storedFormats();
		for (const [id, m] of Object.entries(MEASURED)) {
			const row = rows.find((r) => r.id === id);
			expect([id, row?.width, row?.height]).toEqual([id, ...m.size]);
			for (const channel of channelsOf(id))
				expect([id, channel, row?.parsed?.[channel]]).toEqual([
					id,
					channel,
					m.zones[channel],
				]);
		}
	});

	it("keep every row, mark 1200x628 legacy and mirror the app's list", async () => {
		const rows = await storedFormats();
		expect(rows.map((r) => r.id).sort()).toEqual([
			"landscape",
			"portrait",
			"reels",
			"square",
			"stories",
			"youtube",
		]);
		for (const r of rows) {
			expect(r.parsed).not.toBeNull();
			expect([r.id, JSON.parse(r.channels)]).toEqual([r.id, channelsOf(r.id)]);
		}
		// Old OSMM zones stay where they were, for renders made with them.
		const square = rows.find((r) => r.id === "square")?.parsed;
		expect(square?.osmm?.safe).toEqual([[135, 0, 810, 945]]);
	});

	it("leave the templates' text and logos inside the zones, clear of the disclaimer", async () => {
		const rows = await storedFormats();
		// PGM's YouTube layout included.
		for (const channel of ZONE_CHANNELS)
			for (const id of formatsFor(channel)) {
				const row = rows.find((r) => r.id === id);
				const z = row ? validZones(id, row.parsed, channel) : null;
				if (!row || !z) throw new Error(`${channel} ${id} has no zones`);
				const format = renderFormatOf(id as FormatId, row, z);
				const disclaimer = disclaimerBox(format);
				const video = layoutFor(format);
				const boxes: [string, Rect][] = [
					["headline", video.headline],
					["packshot headline", video.packHeadline],
					["packshot logo", video.packLogo],
				];
				for (const offer of [false, true]) {
					const still = staticLayoutFor(format, offer);
					boxes.push(
						[`static copy${offer ? " (offer)" : ""}`, still.copy],
						[`static game logo${offer ? " (offer)" : ""}`, still.gameLogo],
					);
					if (format.brandLogo !== false)
						boxes.push(["static logo", still.logo]);
				}
				if (format.brandLogo !== false) boxes.push(["logo", video.logo]);
				for (const [name, r] of boxes) {
					expect([channel, id, name, covered(r, format.safe)]).toEqual([
						channel,
						id,
						name,
						true,
					]);
					expect([channel, id, name, overlaps(r, disclaimer)]).toEqual([
						channel,
						id,
						name,
						false,
					]);
				}
				// The disclaimer box itself sits on the canvas.
				const [dx, dy, dw, dh] = disclaimer;
				expect(dx >= 0 && dy >= 0).toBe(true);
				expect(dx + dw <= format.width && dy + dh <= format.height).toBe(true);
			}
	});

	it("give PGM's YouTube format zones; PGM is a version, never a campaign's channel", async () => {
		const rows = await storedFormats();
		const youtube = rows.find((r) => r.id === "youtube");
		expect(Object.keys(youtube?.parsed ?? {})).toEqual(["pgm"]);
		expect(ZONE_CHANNELS).toContain("pgm");
		expect(CHANNELS as readonly string[]).not.toContain("pgm");
		expect(formatsFor("pgm")).toEqual(["youtube"]);
	});
});

describe("the version a campaign shows", () => {
	it("is PGM only once added and switched to", () => {
		expect(versionOf({ channel: "psmm" })).toBe("psmm");
		expect(versionOf({ channel: "osmm", pgm_at: null, pgm_shown: 0 })).toBe(
			"osmm",
		);
		expect(
			versionOf({ channel: "psmm", pgm_at: "2026-10-23", pgm_shown: 0 }),
		).toBe("psmm");
		expect(
			versionOf({ channel: "psmm", pgm_at: "2026-10-23", pgm_shown: 1 }),
		).toBe("pgm");
		// Shown without being added (never written by the app) reads as the channel.
		expect(versionOf({ channel: "osmm", pgm_at: null, pgm_shown: 1 })).toBe(
			"osmm",
		);
	});

	it("follows OSMM's rules where PGM has none of its own", () => {
		expect(rulesChannel("pgm")).toBe("osmm");
		expect(rulesChannel("psmm")).toBe("psmm");
		expect(rulesChannel("osmm")).toBe("osmm");
	});
});
