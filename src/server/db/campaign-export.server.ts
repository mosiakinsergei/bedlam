import { type Version, versionOf } from "#/features/automation/formats";
import { fail, ok, type Result } from "#/lib/result";
import type { AeCopyState } from "#/render/ae-copy";
import type { RenderSpec } from "#/render/spec";
import type { FormatId, RenderProps } from "#/render/types";
import { aeCopyStates, webmFiles } from "../storage/ae-footage.server";
import {
	asPreviewSpecs,
	buildRenderSpecs,
	getRenders,
	previewUrl,
	type Renderer,
} from "./campaign-renders.server";

/**
 * The After Effects copy of a WebM the videos use, by the original's
 * preview URL: where the export downloads it and whether it is made yet.
 */
export type AeFootage = Record<string, { url: string; state: AeCopyState }>;

/**
 * What the After Effects export needs beyond the preview: the names the
 * package is called by, Bedlam's finished renders to compare against, and
 * the brand fonts' file names. Every URL is an authenticated same-origin
 * media URL; nothing about prompts or generation jobs is included.
 */
export interface AeExportInfo {
	brand: string;
	market: string;
	game: string;
	/** The version laid out: OSMM, PSMM or YouTube PGM. */
	channel: Version;
	specs: { formatId: FormatId; props: RenderProps; trim: string[] }[];
	/** The latest finished render per format (its media URL). */
	references: Partial<Record<FormatId, string>>;
	/** Brand font files by id: the name they were uploaded with. */
	fonts: Record<string, { filename: string }>;
	/** AE copies of the WebM footage (AE imports no WebM), asked for here. */
	aeFootage: AeFootage;
}

/** The AE copies of `specs`' WebM files, asking for the missing ones. */
async function footageOf(
	bucket: R2Bucket,
	renderer: Renderer | null,
	campaignId: string,
	specs: RenderSpec[],
): Promise<AeFootage> {
	const files = webmFiles(specs);
	const states = await aeCopyStates(bucket, renderer, [...files.values()]);
	const footage: AeFootage = {};
	for (const [name, key] of files) {
		const url = previewUrl(campaignId, name);
		footage[url] = { url: `${url}?ae=1`, state: states[key] ?? "unavailable" };
	}
	return footage;
}

/** Where the AE copies stand, for the export waiting on them. */
export async function aeFootageInfo(
	db: D1Database,
	bucket: R2Bucket,
	renderer: Renderer | null,
	campaignId: string,
): Promise<Result<AeFootage>> {
	const built = await buildRenderSpecs(db, campaignId, { checks: [] });
	if (!built.ok) return built;
	return ok(await footageOf(bucket, renderer, campaignId, built.value));
}

export async function aeExportInfo(
	db: D1Database,
	bucket: R2Bucket,
	renderer: Renderer | null,
	campaignId: string,
): Promise<Result<AeExportInfo>> {
	const campaign = await db
		.prepare(
			`SELECT c.*, g.name AS game_name, b.name AS brand_name, m.code AS market_code
			FROM campaigns c JOIN games g ON g.id = c.game_id JOIN brands b ON b.id = c.brand_id
			JOIN markets m ON m.id = c.market_id WHERE c.id = ?`,
		)
		.bind(campaignId)
		.first<{
			brand_id: string;
			channel: "osmm" | "psmm";
			pgm_at?: string | null;
			pgm_shown?: number | null;
			game_name: string;
			brand_name: string;
			market_code: string;
		}>();
	if (!campaign) return fail("not_found", "Campaign not found.");
	const built = await buildRenderSpecs(db, campaignId, { checks: [] });
	if (!built.ok) return built;
	const specs = asPreviewSpecs(campaignId, built.value);
	const renders = await getRenders(db, campaignId);
	const references: AeExportInfo["references"] = {};
	// The renders of the version the export is laid out for.
	const version = versionOf(campaign);
	for (const r of renders)
		if (r.status === "done" && r.mediaUrl && r.channel === version)
			references[r.formatId] = r.mediaUrl;
	const fontIds = [
		...new Set(specs.flatMap((s) => s.props.brand.fonts.map((f) => f.id))),
	];
	const fonts: AeExportInfo["fonts"] = {};
	if (fontIds.length) {
		const { results } = await db
			.prepare(
				`SELECT id, original_filename FROM brand_files
				WHERE brand_id = ? AND kind = 'font' AND id IN (SELECT value FROM json_each(?))`,
			)
			.bind(campaign.brand_id, JSON.stringify(fontIds))
			.all<{ id: string; original_filename: string }>();
		for (const row of results)
			fonts[row.id] = { filename: row.original_filename };
	}
	return ok({
		brand: campaign.brand_name,
		market: campaign.market_code,
		game: campaign.game_name,
		channel: version,
		specs,
		references,
		fonts,
		aeFootage: await footageOf(bucket, renderer, campaignId, built.value),
	});
}
