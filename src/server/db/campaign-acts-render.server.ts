import {
	formatsFor,
	isValidFormat,
	type Version,
	versionOf,
} from "#/features/automation/formats";
import {
	assemblyOf,
	parseActs,
	textPlaceOf,
	textTiming,
} from "#/features/campaigns/acts";
import { placeholderProblems } from "#/features/campaigns/placeholder";
import { parseRenderSettings } from "#/features/campaigns/render-settings";
import {
	copyProblems,
	hasRule,
	offerAllowed,
} from "#/features/compliance/rules";
import { fail, ok, type Result } from "#/lib/result";
import type { ActShot, ActsAdProps } from "#/render/acts-timing";
import { FILE_PREFIX, fileName, type RenderFile } from "#/render/spec";
import type { FormatId, RenderImage } from "#/render/types";
import {
	type ActJobRow,
	campaignRow,
	isActs,
	jobsOf,
	pickedStill,
} from "./campaign-acts.server";
import type { Renderer } from "./campaign-renders.server";
import { soundForRender } from "./campaign-sounds.server";
import { approvedManifest } from "./campaigns.server";
import { adCompliance } from "./compliance.server";
import { getMarketRules } from "./market-rules.server";
import { buildStaticSpecs } from "./static-campaigns.server";
import { newId, nowIso } from "./util.server";

/**
 * The assembled video of a campaign in acts: everything the ActsAd
 * composition needs, per format, for the live preview and for the files.
 * The frame around the acts (brand logo, copy or welcome offer, disclaimer,
 * badges, AI label, formats and their safe zones) is the static ad's, built
 * by the same code, so compliance applies exactly as it does there.
 */

/** What the app queues for one video in acts (kind "acts"). */
export interface ActsRenderSpec {
	kind: "acts";
	formatId: FormatId;
	props: ActsAdProps;
	files: Record<string, RenderFile>;
	/** Images whose transparent padding the container trims (the logos). */
	trim: string[];
	filename: string;
}

/** The stills' size: the picture every act is placed as. */
const ART = { width: 1024, height: 1536 };
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_BACKGROUND_BYTES = 20 * 1024 * 1024;

const pickedClip = (jobs: ActJobRow[], actId: string) =>
	jobs.find(
		(j) =>
			j.act_id === actId &&
			j.kind === "clip" &&
			j.aspect === "tall" &&
			j.selected === 1 &&
			j.status === "done" &&
			j.object_key,
	);

interface Stored {
	object_key: string;
	mime_type: string;
	byte_size: number;
}

/** The game's background for the closing, when it has a described one. */
async function closingBackground(db: D1Database, gameId: string) {
	const manifest = (await approvedManifest(db, gameId))?.body;
	const asset = manifest?.assets.find((a) => a.role === "background");
	if (!asset) return null;
	const row = await db
		.prepare(
			`SELECT object_key, mime_type, byte_size, width, height FROM assets
			WHERE id = ? AND game_id = ?`,
		)
		.bind(asset.assetId, gameId)
		.first<Stored & { width: number | null; height: number | null }>();
	return row &&
		IMAGE_TYPES.has(row.mime_type) &&
		row.byte_size <= MAX_BACKGROUND_BYTES
		? { ...row, assetId: asset.assetId }
		: null;
}

/** A footage act's file: the video itself, or a MOV's WebM preview. */
async function footageFile(
	db: D1Database,
	gameId: string,
	motionFileId: string,
): Promise<Stored | null> {
	const row = await db
		.prepare(
			`SELECT object_key, mime_type, byte_size, inline_playback, preview_status, preview_key,
				preview_byte_size FROM motion_files WHERE id = ? AND game_id = ?`,
		)
		.bind(motionFileId, gameId)
		.first<
			Stored & {
				inline_playback: number;
				preview_status: string | null;
				preview_key: string | null;
				preview_byte_size: number | null;
			}
		>();
	if (!row) return null;
	if (row.inline_playback === 1) return row;
	return row.preview_status === "ready" && row.preview_key
		? {
				object_key: row.preview_key,
				mime_type: "video/webm",
				byte_size: row.preview_byte_size ?? 0,
			}
		: null;
}

/**
 * The specs of the version shown, one per format, or why they can't be
 * made. For the preview (`forFiles` false) an act without a video shows its
 * still and the checks that only matter for files are returned in `checks`
 * instead of refusing.
 */
export async function buildActsSpecs(
	db: D1Database,
	campaignId: string,
	opts: { forFiles: boolean; checks?: string[] },
): Promise<Result<ActsRenderSpec[]>> {
	const row = await campaignRow(db, campaignId);
	if (!row) return fail("not_found", "Campaign not found.");
	if (!isActs(row))
		return fail("validation", "This campaign's video isn't made in acts.");
	const script = parseActs(row.acts);
	if (!script) return fail("validation", "Write the script first.");
	const jobs = await jobsOf(db, campaignId);
	const assembly = assemblyOf(
		parseRenderSettings(row.render_settings).acts,
		script,
	);
	const problems: string[] = [];
	const checks = opts.forFiles ? problems : (opts.checks ?? []);

	const files: Record<string, RenderFile> = {};
	const ref = (r: Stored) => {
		const name = fileName(r.object_key, r.mime_type);
		files[name] = { key: r.object_key, mime: r.mime_type, bytes: r.byte_size };
		return FILE_PREFIX + name;
	};
	const stored = (j: ActJobRow): Stored => ({
		object_key: j.object_key ?? "",
		mime_type: j.mime_type ?? "",
		byte_size: j.byte_size ?? 0,
	});

	const shots: ActShot[] = [];
	for (const [i, act] of script.acts.entries()) {
		const label = `Act ${i + 1} (${act.title})`;
		const base = {
			id: act.id,
			seconds: act.seconds,
			transition: assembly.transitions[act.id],
		};
		if (act.kind === "footage") {
			const file = act.footage
				? await footageFile(db, row.game_id, act.footage.motionFileId)
				: null;
			if (!file || !act.footage) {
				problems.push(`${label}: pick the game video it plays.`);
				continue;
			}
			shots.push({
				...base,
				media: {
					kind: "video",
					url: ref(file),
					start: act.footage.start,
					rate: 1,
				},
			});
			continue;
		}
		const clip = pickedClip(jobs, act.id);
		const still = pickedStill(jobs, act.id);
		if (clip) {
			shots.push({
				...base,
				media: {
					kind: "video",
					url: ref(stored(clip)),
					start: assembly.trims[act.id],
					rate: assembly.speeds[act.id],
				},
			});
			continue;
		}
		checks.push(`${label} has no video yet.`);
		if (!still) {
			problems.push(`${label} has no still yet. Make the storyboard first.`);
			continue;
		}
		shots.push({ ...base, media: { kind: "image", url: ref(stored(still)) } });
	}
	if (!row.acts_approved_at) checks.push("Approve the storyboard.");
	if (problems.length) return fail("validation", problems.join(" "), problems);

	// The frame around the acts, from the static ad's builder, without its
	// file-only checks (they are about the static copy; ours follow).
	const frames = await buildStaticSpecs(db, campaignId, "png", false, {
		url: "",
		...ART,
	});
	if (!frames.ok) return frames;

	const channel: Version = versionOf(row);
	const rules = await getMarketRules(db, row.market_id);
	const withOffer = offerAllowed(channel, rules);
	const words = assembly.texts.flatMap((t) => t.lines);
	const first = frames.value[0]?.props;
	if (first && !first.disclaimer.text)
		checks.push(
			"This market has no approved disclaimer for this channel yet. An admin adds one under Compliance.",
		);
	if (withOffer && !first?.offer) checks.push("Write the welcome offer.");
	if (!withOffer)
		checks.push(
			...placeholderProblems(words),
			// A video in acts shows no win amount of the template's.
			...copyProblems(rules, words, false),
		);
	const compliance = await adCompliance(
		db,
		row.market_id,
		channel,
		row.brand_id,
	);
	const aiLabel = await db
		.prepare("SELECT ai_label FROM campaigns WHERE id = ?")
		.bind(campaignId)
		.first<{ ai_label: number }>();
	if (aiLabel?.ai_label === 1 && compliance.usesAiLabel && !compliance.aiLabel)
		checks.push(
			"No AI label image is uploaded. An admin adds it under Compliance, or switch the AI label off.",
		);
	if (opts.forFiles && problems.length)
		return fail("validation", problems.join(" "), [...new Set(problems)]);

	// The closing's picture: what the person chose (the game's background
	// or an act's still), else the game's background, else the first act's
	// still, so the logo never sits on an empty screen.
	const background = await closingBackground(db, row.game_id);
	const want = assembly.closing.background;
	const stillOf = (actId: string | undefined) =>
		actId ? pickedStill(jobs, actId) : undefined;
	const chosenStill = want && want !== "game" ? stillOf(want) : undefined;
	const fallbackStill = script.acts
		.map((a) => pickedStill(jobs, a.id))
		.find((j) => j?.object_key);
	const still = chosenStill ?? (background ? undefined : fallbackStill);
	const closingArt: RenderImage | null = still
		? { url: ref(stored(still)), ...ART }
		: background
			? {
					url: ref(background),
					width: background.width ?? 0,
					height: background.height ?? 0,
				}
			: null;
	// A still of the ad itself sits a little out of focus behind the logo
	// unless the person says otherwise; the game's background stays sharp.
	const closingLook = {
		blur: assembly.closing.blur ?? (still ? 0.3 : 0),
		dim: assembly.closing.dim ?? (still ? 0.35 : 0.2),
		logoSize: assembly.closing.logoSize ?? 1,
	};
	// The campaign's music and effects, when made and not switched off.
	const sound = await soundForRender(db, campaignId, ref);
	const noMoney =
		hasRule(rules, "no_money_imagery") || hasRule(rules, "no_real_money");
	const actFiles = { ...files };

	return ok(
		frames.value.map((frame) => {
			const p = frame.props;
			const place =
				assembly.place[frame.formatId as keyof typeof assembly.place] ?? {};
			const props: ActsAdProps = {
				...p,
				art: { url: shots[0]?.media.url ?? "", ...ART },
				gameLogo: null,
				win: null,
				copy: ["", ""],
				tweaks: place,
				acts: shots,
				closing: {
					seconds: script.closing.seconds,
					background: closingArt,
					...closingLook,
					logo: p.gameLogo,
				},
				texts: assembly.texts.map((t) => ({
					id: t.id,
					copy: t.lines,
					// PSMM shows the campaign's welcome offer in place of copy.
					offer: p.offer,
					tweaks: textPlaceOf(t, frame.formatId, place),
					timing: textTiming(t),
				})),
				noMoney,
				sound,
			};
			const used = new Set(
				JSON.stringify(props)
					.match(/file:[^"]+/g)
					?.map((u) => u.slice(FILE_PREFIX.length)),
			);
			const all = { ...frame.files, ...actFiles };
			return {
				kind: "acts" as const,
				formatId: frame.formatId,
				props,
				files: Object.fromEntries(
					Object.entries(all).filter(([name]) => used.has(name)),
				),
				trim: frame.trim.filter((name) => used.has(name)),
				filename: frame.filename.replace(/\.[a-z0-9]+$/i, ".mp4"),
			};
		}),
	);
}

export const actsPreviewUrl = (campaignId: string, name: string) =>
	`/media/acts-preview/${campaignId}/${encodeURIComponent(name)}`;

/**
 * The version's formats' props for the live preview, with file references
 * turned into authenticated URLs, and what the files will still ask for.
 */
export async function actsPreview(db: D1Database, campaignId: string) {
	const checks: string[] = [];
	const built = await buildActsSpecs(db, campaignId, {
		forFiles: false,
		checks,
	});
	if (!built.ok) return built;
	const url = (name: string) => actsPreviewUrl(campaignId, name);
	return ok({
		specs: built.value.map((spec) => ({
			formatId: spec.formatId,
			props: JSON.parse(
				JSON.stringify(spec.props).replace(/"file:([^"]+)"/g, (_, name) =>
					JSON.stringify(url(name)),
				),
			) as ActsAdProps,
			trim: spec.trim.map(url),
		})),
		checks: [...new Set(checks)],
		/** For the After Effects package's name. */
		names: await (async () => {
			const row = await campaignRow(db, campaignId);
			return {
				brand: row?.brand_name ?? "",
				market: row?.market_code ?? "",
				game: row?.game_name ?? "",
				channel: row ? versionOf(row) : "osmm",
			};
		})(),
		/** The game's own background, for the closing's choices; null without one. */
		gameBackgroundUrl: await (async () => {
			const row = await campaignRow(db, campaignId);
			const background = row ? await closingBackground(db, row.game_id) : null;
			return background ? `/media/${background.assetId}` : null;
		})(),
	});
}

/** A file one of the campaign's acts videos uses, or null for anything else. */
export async function actsPreviewFile(
	db: D1Database,
	campaignId: string,
	name: string,
): Promise<RenderFile | null> {
	const built = await buildActsSpecs(db, campaignId, { forFiles: false });
	if (!built.ok) return null;
	for (const spec of built.value) if (spec.files[name]) return spec.files[name];
	return null;
}

/**
 * "Render videos" for a campaign in acts: the saved assembly, checked as
 * every file is, queued per format for the render Worker.
 */
export async function startActsRenders(
	db: D1Database,
	/** Without `formats`, every format of the version shown. */
	input: { id: string; formats?: FormatId[] },
	editor: string,
	renderer: Renderer | null,
): Promise<Result<{ batchId: string }>> {
	if (!renderer)
		return fail(
			"upstream",
			"Rendering isn't set up: deploy the render Worker (render/) and bind it as RENDERER.",
		);
	const row = await campaignRow(db, input.id);
	if (!row) return fail("not_found", "Campaign not found.");
	const channel = versionOf(row);
	const formats = input.formats ?? formatsFor(channel);
	const invalid = formats.filter((f) => !isValidFormat(channel, f));
	if (invalid.length)
		return fail(
			"validation",
			`${channel.toUpperCase()} isn't made in ${invalid.join(", ")}.`,
		);
	const busy = await db
		.prepare(
			`SELECT format_id FROM campaign_renders WHERE campaign_id = ? AND status IN ('queued', 'rendering')
				AND coalesce(json_extract(spec, '$.props.channel'), 'osmm') = ?`,
		)
		.bind(input.id, channel)
		.all<{ format_id: string }>();
	const making = busy.results
		.map((r) => r.format_id)
		.filter((f) => formats.includes(f as FormatId));
	// Asked for by name, a format on its way is refused; "all of them"
	// just leaves it alone.
	if (making.length && (input.formats || making.length === formats.length))
		return fail(
			"validation",
			`Already being made: ${making.join(", ")}.${input.formats ? " Pick the other formats." : ""}`,
		);
	const built = await buildActsSpecs(db, input.id, { forFiles: true });
	if (!built.ok) return built;
	const wanted = new Set(formats.filter((f) => !making.includes(f)));
	const specs = built.value.filter((s) => wanted.has(s.formatId));
	if (specs.length === 0)
		return fail("validation", "None of those formats is set up.");
	const batchId = newId();
	const now = nowIso();
	await db.batch([
		// Files are made in the version shown, which makes it the chosen one.
		db
			.prepare("UPDATE campaigns SET channel_chosen = 1 WHERE id = ?")
			.bind(input.id),
		...specs.map((spec, i) =>
			db
				.prepare(
					`INSERT INTO campaign_renders (id, campaign_id, batch_id, format_id, status, spec,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
				)
				.bind(
					newId(),
					input.id,
					batchId,
					spec.formatId,
					JSON.stringify(spec),
					new Date(Date.parse(now) + i).toISOString(),
					now,
					editor,
				),
		),
	]);
	try {
		await renderer.start(input.id);
	} catch (error) {
		await db
			.prepare(
				"UPDATE campaign_renders SET status = 'failed', error = ?, updated_at = ? WHERE batch_id = ? AND status = 'queued'",
			)
			.bind("The render Worker couldn't be reached.", nowIso(), batchId)
			.run();
		console.error("acts render start failed", error);
		return fail("upstream", "The render Worker couldn't be reached.");
	}
	return ok({ batchId });
}
