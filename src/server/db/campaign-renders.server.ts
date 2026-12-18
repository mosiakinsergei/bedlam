import { badgeScaleFor } from "#/features/automation/badge-sizes";
import {
	formatsFor,
	isValidFormat,
	parseZones,
	renderFormatOf,
	rulesChannel,
	type Version,
	validZones,
	versionOf,
} from "#/features/automation/formats";
import type { TextStyleLike } from "#/features/automation/text-style-css";
import { showsWin } from "#/features/automation/win-limits";
import { placeholderProblems } from "#/features/campaigns/placeholder";
import {
	parseRenderSettings,
	type RenderRequest,
	textsFor,
	textWords,
	tweaksFor,
} from "#/features/campaigns/render-settings";
import {
	resolveGameplay,
	showsWinAmount,
	winSegment,
} from "#/features/campaigns/script";
import {
	offerForBrand,
	offerLayoutFor,
	parseStaticCopy,
	parseStaticSettings,
} from "#/features/campaigns/static";
import {
	amountOf,
	copyProblems,
	hasRule,
	offerAllowed,
} from "#/features/compliance/rules";
import type { ManifestAsset } from "#/features/manifest/schema";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { houseStyles } from "#/render/house-styles";
import { FILE_PREFIX, fileName, type RenderSpec } from "#/render/spec";
import {
	type FormatId,
	isWideFormat,
	type Rect,
	type RenderImage,
	type RenderProps,
	type StyleRole,
} from "#/render/types";
import { boxedFormat } from "#/render/warning-box";
import { getBrandKit } from "./brand-kits.server";
import { builtSlotForRender } from "./campaign-built-slots.server";
import { pickedSlot, sourceMoment } from "./campaign-slots.server";
import { soundForRender } from "./campaign-sounds.server";
import {
	approvedManifest,
	manifestById,
	parseScript,
} from "./campaigns.server";
import { adCompliance, pickDisclaimer } from "./compliance.server";
import { getMarketRules } from "./market-rules.server";
import {
	clearGuards,
	guard,
	isGuardFailure,
	newId,
	nowIso,
} from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * The finished videos of a campaign. Pressing Render resolves everything the
 * template needs (kit, manifest, compliance, the chosen still and clip) into
 * one spec per ad format, queues them, and asks the render Worker to start.
 * The render Worker (render/) writes each MP4 to R2 and updates its row.
 */

/** The render Worker's RPC entrypoint, bound as RENDERER. */
export interface Renderer {
	start(campaignId: string): Promise<void>;
	/** Static ads; missing on a render Worker from before them. */
	startStills?(campaignId: string): Promise<void>;
	/**
	 * Makes the queued WebM previews of MOV files; missing on a render
	 * Worker from before them. Its cron finds queued previews anyway.
	 */
	startPreviews?(): Promise<void>;
	/**
	 * Queues After Effects copies of WebM originals (R2 keys) and says where
	 * each stands; missing on a render Worker from before them (the call
	 * then throws, which reads as "unavailable").
	 */
	convertForAe?(
		keys: string[],
	): Promise<Record<string, "queued" | "converting" | "failed">>;
}

type RenderStatus = "queued" | "rendering" | "done" | "failed";

interface RenderRow {
	id: string;
	campaign_id: string;
	batch_id: string;
	format_id: FormatId;
	status: RenderStatus;
	object_key: string | null;
	byte_size: number | null;
	error: string | null;
	started_at: string | null;
	finished_at: string | null;
	created_at: string;
	progress: number | null;
	spec_filename: string | null;
	channel: Version | null;
	has_sound: number | null;
}

export interface RenderView {
	id: string;
	formatId: FormatId;
	/** The version (text layout, disclaimer, formats) the video was made in. */
	channel: Version;
	status: RenderStatus;
	/** 0–1 while rendering, as last reported by the render container. */
	progress: number | null;
	error: string | null;
	byteSize: number | null;
	mediaUrl: string | null;
	downloadUrl: string | null;
	startedAt: string | null;
	finishedAt: string | null;
	createdAt: string;
	/** The video has the campaign's music and effects. */
	sound: boolean;
}

const toView = (r: RenderRow): RenderView => ({
	id: r.id,
	formatId: r.format_id,
	channel: r.channel ?? "osmm",
	status: r.status,
	progress: r.progress,
	error: r.error,
	byteSize: r.byte_size,
	mediaUrl: r.object_key ? `/media/campaign-renders/${r.id}` : null,
	downloadUrl: r.object_key
		? `/media/campaign-renders/${r.id}?download=1`
		: null,
	startedAt: r.started_at,
	finishedAt: r.finished_at,
	createdAt: r.created_at,
	sound: r.has_sound === 1,
});

/**
 * Each format's video per version (OSMM, PSMM, then YouTube PGM), in format
 * order: one set of visuals renders them all, and making one doesn't hide
 * the others. Per format the newest render in progress shows; otherwise the
 * newest finished one, so rendering 4:5 again keeps Reels and Stories in
 * view (owner, 2026-10-26: they "disappeared" when the list showed only the
 * newest batch); a failure shows only where no video was made yet. The
 * version is read from the spec; old renders in 1200x628 still list.
 */
export async function getRenders(db: D1Database, campaignId: string) {
	const { results } = await db
		.prepare(
			`SELECT id, campaign_id, batch_id, format_id, status, object_key, byte_size, error,
				started_at, finished_at, created_at, progress, spec_filename, channel, has_sound
			FROM (
				SELECT r.id, r.campaign_id, r.batch_id, r.format_id, r.status, r.object_key, r.byte_size,
					r.error, r.started_at, r.finished_at, r.created_at, r.progress, NULL AS spec_filename,
					coalesce(json_extract(r.spec, '$.props.channel'), 'osmm') AS channel,
					coalesce(json_type(r.spec, '$.props.sound') = 'object', 0) AS has_sound,
					row_number() OVER (
						PARTITION BY coalesce(json_extract(r.spec, '$.props.channel'), 'osmm'), r.format_id
						ORDER BY CASE r.status WHEN 'queued' THEN 0 WHEN 'rendering' THEN 0
							WHEN 'done' THEN 1 ELSE 2 END, r.created_at DESC
					) AS pick
				FROM campaign_renders r
				WHERE r.campaign_id = ?1
			)
			WHERE pick = 1
			ORDER BY channel, (SELECT display_order FROM ad_formats f WHERE f.id = format_id)`,
		)
		.bind(campaignId)
		.all<RenderRow>();
	return results.map(toView);
}

export async function getRenderFile(db: D1Database, id: string) {
	return db
		.prepare(
			`SELECT object_key, json_extract(spec, '$.filename') AS filename
			FROM campaign_renders WHERE id = ? AND status = 'done'`,
		)
		.bind(id)
		.first<{ object_key: string; filename: string }>();
}

const slug = (s: string) =>
	s
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

/** Symbols that read as money: coins, money bags, cash, currency. */
const MONEY =
	/\b(coins?|money|cash|dollars?|euros?|banknotes?|bills?|money-?bags?|gold-?bars?|currency)\b/i;

export interface FileRow {
	object_key: string;
	mime_type: string;
	byte_size: number;
	width: number | null;
	height: number | null;
}

/**
 * Everything the channel's videos need, or the reasons they can't be made yet.
 * Exported for tests; `startRenders` is the entry point.
 */
export async function buildRenderSpecs(
	db: D1Database,
	campaignId: string,
	/**
	 * The working area's preview and the After Effects export: checks that
	 * only matter for finished files (placeholder copy, market wording, win
	 * rules, the disclaimer and AI label being set up) are collected here
	 * instead of refusing (owner, 2026-10-27: a reused campaign's preview was
	 * refused for its lorem ipsum, the copy written in that very preview).
	 * Without it, as for "Render videos", they refuse.
	 */
	opts: { checks?: string[] } = {},
): Promise<Result<RenderSpec[]>> {
	const campaign = await db
		.prepare(
			`SELECT c.*, g.slug AS game_slug, g.name AS game_name, b.name AS brand_name,
				m.code AS market_code
			FROM campaigns c JOIN games g ON g.id = c.game_id JOIN brands b ON b.id = c.brand_id
			JOIN markets m ON m.id = c.market_id WHERE c.id = ?`,
		)
		.bind(campaignId)
		.first<{
			game_id: string;
			brand_id: string;
			market_id: string;
			channel: "osmm" | "psmm";
			pgm_at?: string | null;
			pgm_shown?: number | null;
			win_amount: number;
			manifest_id: string | null;
			script: string | null;
			render_settings: string | null;
			game_logo_id: string | null;
			ai_label: number;
			static_copy: string | null;
			static_settings: string | null;
			game_slug: string;
			game_name: string;
			brand_name: string;
			market_code: string;
		}>();
	if (!campaign) return fail("not_found", "Campaign not found.");
	const script = parseScript(campaign.script);
	if (!script) return fail("validation", "Write the script first.");

	const settings = parseRenderSettings(campaign.render_settings);
	// The version shown: OSMM, PSMM, or YouTube PGM, which shows copy and
	// follows OSMM's win rule (rulesChannel).
	const version = versionOf(campaign);
	// PSMM shows the campaign's one welcome offer over the whole video, as on
	// the static ads. A video's own offer from before they were one is the
	// fallback.
	// Markets that allow no welcome offer (Ontario) show the copy instead.
	const rules = await getMarketRules(db, campaign.market_id);
	const staticOffer = parseStaticCopy(campaign.static_copy).offer;
	const offerText = staticOffer ?? settings.offer;
	const offer =
		offerAllowed(version, rules) && offerText?.top.trim()
			? {
					text: offerText,
					// Resolved against the brand's layouts once its kit is read.
					saved:
						parseStaticSettings(campaign.static_settings).offerLayout ??
						settings.offerLayout,
				}
			: null;
	const problems: string[] = [];
	/** A check for finished files: refuses renders, only noted for the preview. */
	const check = (...found: string[]) =>
		(opts.checks ?? problems).push(...found);
	const files: RenderSpec["files"] = {};
	const ref = (
		row: Pick<FileRow, "object_key" | "mime_type" | "byte_size">,
	) => {
		const name = fileName(row.object_key, row.mime_type);
		files[name] = {
			key: row.object_key,
			mime: row.mime_type,
			bytes: row.byte_size,
		};
		return FILE_PREFIX + name;
	};
	const image = (row: FileRow): RenderImage => ({
		url: ref(row),
		width: row.width ?? 0,
		height: row.height ?? 0,
	});

	// The chosen still and clip.
	const { results: jobs } = await db
		.prepare(
			`SELECT kind, aspect, role, object_key, mime_type, byte_size FROM campaign_jobs
			WHERE campaign_id = ? AND status = 'done' AND selected = 1 AND object_key IS NOT NULL`,
		)
		.bind(campaignId)
		.all<{
			kind: string;
			aspect: string;
			role: string;
			object_key: string;
			mime_type: string;
			byte_size: number;
		}>();
	const pick = (kind: string, aspect: string, role = "hook") =>
		jobs.find((j) => j.kind === kind && j.aspect === aspect && j.role === role);
	const packTall = pick("character_image", "tall", "packshot");
	const packWide = pick("character_image", "wide", "packshot");
	const still = pick("character_image", "tall");
	const clip = pick("hook_clip", "tall");
	// YouTube (PGM) opens on the wide clip once one is chosen (a reframe of
	// the vertical clip, or an older recomposed still and its own clip);
	// until then the vertical clip plays in its column.
	const wideClip = pick("hook_clip", "wide");
	const wideStill = pick("character_image", "wide") ?? still;
	const wide =
		wideClip && wideStill ? { still: wideStill, clip: wideClip } : null;
	if (!still) problems.push("Pick a character concept.");
	if (!clip) problems.push("Pick a hook clip.");

	// Game artwork from the manifest: logos, background, packshot hero.
	const manifest =
		(await approvedManifest(db, campaign.game_id))?.body ??
		(await manifestById(db, campaign.manifest_id));
	if (!manifest)
		return fail(
			"validation",
			"This game's pictures haven't been described by the AI yet. Open the game page to describe them.",
		);
	const assetIds = manifest.assets.map((a) => a.assetId);
	const { results: assetRows } = await db
		.prepare(
			`SELECT id, object_key, mime_type, byte_size, width, height, preview_key,
				preview_mime_type FROM assets
			WHERE game_id = ? AND id IN (SELECT value FROM json_each(?))`,
		)
		.bind(campaign.game_id, JSON.stringify(assetIds))
		.all<
			FileRow & {
				id: string;
				preview_key: string | null;
				preview_mime_type: string | null;
			}
		>();
	// Only images a browser can draw: source files such as PSD or TIFF are
	// used through their preview derivative, or left out without one.
	const assetById = new Map<string, FileRow & { id: string }>();
	for (const a of assetRows) {
		if (RENDER_IMAGE_TYPES.has(a.mime_type)) assetById.set(a.id, a);
		else if (
			a.preview_key &&
			a.preview_mime_type &&
			RENDER_IMAGE_TYPES.has(a.preview_mime_type)
		)
			assetById.set(a.id, {
				id: a.id,
				object_key: a.preview_key,
				mime_type: a.preview_mime_type,
				byte_size: 0,
				width: a.width,
				height: a.height,
			});
	}
	const withFile = (list: ManifestAsset[]) =>
		list
			.map((a) => ({ a, f: assetById.get(a.assetId) }))
			.filter((x): x is { a: ManifestAsset; f: FileRow & { id: string } } =>
				Boolean(x.f),
			);
	const aspect = (f: FileRow) => (f.width && f.height ? f.width / f.height : 1);
	const logos = withFile(manifest.assets.filter((a) => a.role === "logo"));
	// The campaign's pick in every format; without one, the widest logo for
	// YouTube and the squarest elsewhere.
	const pickedLogo = logos.find((l) => l.a.assetId === campaign.game_logo_id);
	const wideLogo =
		pickedLogo ?? [...logos].sort((x, y) => aspect(y.f) - aspect(x.f))[0];
	const squareLogo =
		pickedLogo ??
		[...logos].sort(
			(x, y) =>
				Math.abs(Math.log(aspect(x.f))) - Math.abs(Math.log(aspect(y.f))),
		)[0];
	const background = withFile(
		manifest.assets.filter((a) => a.role === "background"),
	)[0];
	const hero = withFile(
		manifest.assets.filter(
			(a) =>
				a.use_in.includes("packshot") &&
				(a.role === "symbol" || a.role === "prop" || a.role === "character"),
		),
	)[0];
	const noMoney =
		hasRule(rules, "no_money_imagery") || hasRule(rules, "no_real_money");
	// Cut-out symbols that burst out of the reels on the win: the game's
	// high and special symbols first, static images only, one per subject.
	const rank = (a: ManifestAsset) =>
		a.tier === "high" ? 0 : a.tier === "special" ? 1 : 2;
	const seen = new Set<string>();
	const symbols = withFile(
		manifest.assets.filter(
			(a) =>
				(a.role === "symbol" || a.role === "multiplier") &&
				a.alpha &&
				a.use_in.includes("win_module"),
		),
	)
		.filter(({ f }) => STILL_TYPES.has(f.mime_type))
		// Markets that forbid money imagery get no coin or money-bag symbols.
		.filter(({ a }) => !noMoney || !MONEY.test(`${a.subject} ${a.description}`))
		.sort((x, y) => rank(x.a) - rank(y.a))
		.filter(({ a }) => !seen.has(a.subject) && Boolean(seen.add(a.subject)))
		.slice(0, MAX_SYMBOLS);
	if (!background) problems.push("The manifest has no background.");

	// The market's on-screen win rule, checked again now in case it changed.
	const limit = await getWinLimit(
		db,
		campaign.market_id,
		rulesChannel(version),
	);
	const withWin = showsWin(limit);
	// The built slot, when the campaign uses it: its game's art goes in as
	// inputs, and the preview reads each file from its own media route.
	const browserUrls: Record<string, string> = {};
	const builtSlot = await builtSlotForRender(
		db,
		campaignId,
		version,
		(row, url) => {
			const name = ref(row);
			browserUrls[name.slice(FILE_PREFIX.length)] = url;
			return name;
		},
	);

	// Footage: the person's pick, an older script's, or the best spin. A
	// built slot plays its own spins and needs none (owner, 2026-10-26: the
	// preview was refused for a game without a described gameplay video).
	const resolved = resolveGameplay(
		manifest,
		settings.gameplay,
		script,
		withWin,
	);
	if (!resolved && !builtSlot)
		return fail(
			"validation",
			"The game has no described gameplay video yet. Upload one under Motion assets.",
		);
	const gameplay = builtSlot ? null : (resolved?.gameplay ?? null);
	const motion = gameplay
		? manifest.motion.find((m) => m.motionFileId === gameplay.motionFileId)
		: undefined;
	const motionRow = gameplay
		? await db
				.prepare(
					"SELECT object_key, mime_type, byte_size FROM motion_files WHERE id = ? AND game_id = ?",
				)
				.bind(gameplay.motionFileId, campaign.game_id)
				.first<Omit<FileRow, "width" | "height">>()
		: null;
	// The win's size never stops a render: the slot is where it is set, and
	// the market's rule is shown there (owner, 2026-10-28).
	// The win never above the welcome offer, where the market says so.
	const offerAmount = amountOf(offer?.text.bottom || offer?.text.top);
	if (
		withWin &&
		hasRule(rules, "win_within_offer") &&
		offerAmount !== null &&
		campaign.win_amount > offerAmount
	)
		check(
			`The win (${campaign.win_amount}) is bigger than the welcome offer (${offerAmount}). Change the win amount in the Slot section.`,
		);
	const words = offer
		? Object.values(offer.text).filter((v): v is string => Boolean(v))
		: [
				...(settings.copy?.headline ?? script.hook.headline),
				...(settings.copy?.packshot ?? script.packshot.headline),
			];
	// Texts a person added show in every version, beside the copy or offer.
	words.push(...textWords(settings));
	check(...placeholderProblems(words), ...copyProblems(rules, words, withWin));
	// A moment without a win plays without the count-up (owner, 2026-10-23);
	// only a win amount in a market that allows none on screen stops it.
	const segment =
		gameplay && withWin ? winSegment(manifest, gameplay, withWin) : null;
	if (gameplay && (!motion || !motionRow))
		problems.push("The gameplay video is missing.");
	if (gameplay && !withWin && showsWinAmount(manifest, gameplay))
		check(
			"This market shows no win amount, so the gameplay must stop before the win appears. Pick an earlier moment under Gameplay.",
		);

	// Brand kit.
	const { kit, kitRow, fonts, styles, offerArt } = await brandRender(
		db,
		campaign.brand_id,
		ref,
	);
	const kitFile = (kind: string) =>
		kit?.files.find((f) => f.kind === kind) ?? null;
	// The template draws on dark art: the kit's logo for dark backgrounds
	// ("logo_light") first.
	const brandLogo = kitFile("logo_light") ?? kitFile("logo_dark");
	if (!brandLogo)
		problems.push("The brand has no logo yet. An admin adds it under Brands.");
	// The free spins line's icon, from the brand kit.
	const spinsIconFile = kitFile("free_spins_icon");
	const spinsIconRow = spinsIconFile ? kitRow.get(spinsIconFile.id) : undefined;

	// Compliance: the campaign's disclaimer language, every badge of the
	// market, and the AI label when the campaign switches it on.
	const compliance = await adCompliance(
		db,
		campaign.market_id,
		version,
		campaign.brand_id,
	);
	const disclaimer = pickDisclaimer(
		compliance.variants,
		parseStaticSettings(campaign.static_settings).disclaimer,
	);
	if (!disclaimer)
		check(
			"This market has no approved disclaimer for this channel yet. An admin adds one under Compliance.",
		);
	const wantsAiLabel = campaign.ai_label === 1 && compliance.usesAiLabel;
	if (wantsAiLabel && !compliance.aiLabel)
		check(
			"No AI label image is uploaded. An admin adds it under Compliance, or switch the AI label off.",
		);
	const locale = await db
		.prepare(
			"SELECT thousands_separator, decimal_separator FROM market_locales WHERE market_id = ?",
		)
		.bind(campaign.market_id)
		.first<{ thousands_separator: string; decimal_separator: string }>();

	const { results: formatRows } = await db
		.prepare("SELECT id, width, height, zones FROM ad_formats")
		.all<{ id: FormatId; width: number; height: number; zones: string }>();

	if (problems.length) return fail("validation", problems.join(" "), problems);
	if (
		!still ||
		!clip ||
		!background ||
		(!builtSlot && (!motion || !motionRow)) ||
		!brandLogo
	)
		return fail("validation", "Something the videos need is missing.");

	const brandLogoRow = kitRow.get(brandLogo.id);
	if (!brandLogoRow) return fail("validation", "The brand logo can't be read.");
	// The slot take picked in the preview, made from this gameplay moment.
	const slot =
		gameplay && motion
			? await pickedSlot(
					db,
					campaignId,
					sourceMoment(gameplay, motion.duration),
				)
			: null;
	const crop: Rect = !motion
		? [0, 0, 1, 1]
		: motion.crop
			? clampCrop(motion.crop, motion.width, motion.height)
			: [0, 0, motion.width, motion.height];
	const trim = new Set<string>();
	const trimmed = (row: FileRow) => {
		const img = image(row);
		trim.add(img.url.slice(FILE_PREFIX.length));
		return img;
	};
	const base = `${slug(campaign.game_slug)}_${slug(campaign.brand_name)}_${slug(campaign.market_code)}_${version}`;
	// The campaign's music and effects, placed on each video's own events.
	const sound = await soundForRender(db, campaignId, ref);
	// The described spin the gameplay moment shows, so its sounds land on it.
	const spin =
		gameplay && motion
			? motion.segments.find(
					(s) =>
						s.events.spin_start >= gameplay.start - 0.05 &&
						s.events.spin_start < gameplay.end,
				)?.events
			: undefined;

	const specs: RenderSpec[] = [];
	const badges = compliance.badges.map((b) => image(b));
	// The owner's formats for the version only (2026-10-23).
	for (const id of formatsFor(version)) {
		const row = formatRows.find((f) => f.id === id);
		const z = row ? validZones(id, parseZones(row.zones), version) : null;
		if (!row || !z) continue;
		const wideFormat = isWideFormat(id);
		// A market's warning box (Spain) takes its place in the format.
		const boxed = boxedFormat(
			renderFormatOf(id, row, z),
			compliance.warnings,
			specs.length,
		);
		const props: RenderProps = {
			format: boxed.format,
			channel: version,
			brand: {
				name: campaign.brand_name,
				logo: image(brandLogoRow),
				fonts,
				styles,
				...(offerArt && { offerArt }),
			},
			game: {
				name: campaign.game_name,
				// The game logo is optional: switched off, or the game has none.
				logo:
					settings.showGameLogo === false
						? null
						: (() => {
								const pick = wideFormat ? wideLogo : squareLogo;
								return pick ? trimmed(pick.f) : null;
							})(),
				background: image(background.f),
				packHero: hero ? trimmed(hero.f) : null,
				symbols: symbols.map(({ f }) => trimmed(f)),
				...(manifest.game.win_style && {
					winStyle: manifest.game.win_style,
				}),
			},
			hook: {
				image: image({
					...(wideFormat && wide ? wide.still : still),
					width: null,
					height: null,
				}),
				clip: {
					url: ref(wideFormat && wide ? wide.clip : clip),
					width: 0,
					height: 0,
					seconds: 0,
				},
			},
			packshot: (() => {
				const pack = wideFormat ? (packWide ?? packTall) : packTall;
				return pack ? image({ ...pack, width: null, height: null }) : null;
			})(),
			footage: {
				// A picked take or the built slot plays instead, so the recording isn't sent.
				url: slot || builtSlot || !motionRow ? "" : ref(motionRow),
				width: motion?.width ?? 1,
				height: motion?.height ?? 1,
				crop,
				start: gameplay?.start ?? 0,
				end: gameplay?.end ?? 1,
				playbackRate: 1,
				win: segment?.win
					? { start: segment.win.start, amount: campaign.win_amount }
					: null,
				events: spin
					? { spinStart: spin.spin_start, reelStops: spin.reel_stops }
					: null,
				...(builtSlot && { built: builtSlot }),
				...(!builtSlot &&
					slot?.object_key &&
					slot.mime_type && {
						// The take cut out of its background when that is done, set into
						// the scene; the take as made otherwise.
						clip:
							slot.cutout_status === "done" &&
							slot.cutout_key &&
							slot.cutout_mime
								? {
										url: ref({
											object_key: slot.cutout_key,
											mime_type: slot.cutout_mime,
											byte_size: slot.cutout_bytes ?? 0,
										}),
										width: slot.width ?? 0,
										height: slot.height ?? 0,
										seconds: slot.seconds ?? 0,
										transparent: true,
									}
								: {
										url: ref({
											object_key: slot.object_key,
											mime_type: slot.mime_type,
											byte_size: slot.byte_size ?? 0,
										}),
										width: slot.width ?? 0,
										height: slot.height ?? 0,
										seconds: slot.seconds ?? 0,
									},
					}),
			},
			copy: {
				headline: settings.copy?.headline ?? script.hook.headline,
				packshot: settings.copy?.packshot ?? script.packshot.headline,
			},
			disclaimer: {
				text: disclaimer?.body ?? "",
				badge: badges[0] ?? null,
				badges,
				...badgeScaleFor(compliance.badgeSizes, id),
				...boxed.disclaimer,
			},
			aiLabel:
				wantsAiLabel && compliance.aiLabel ? image(compliance.aiLabel) : null,
			// No gold coins in the win where the market forbids money imagery.
			noMoney,
			offer: offer && {
				text: offerForBrand(offer.text, kit?.brand.offerLayouts ?? null),
				layout: offerLayoutFor(offer.saved, kit?.brand.offerLayouts ?? null),
				icon:
					spinsIconRow &&
					offerForBrand(
						offer.text,
						kit?.brand.offerLayouts ?? null,
					).spins?.trim()
						? trimmed(spinsIconRow)
						: null,
			},
			locale: {
				thousandsSeparator: locale?.thousands_separator ?? ".",
				decimalSeparator: locale?.decimal_separator ?? ",",
			},
			tweaks: tweaksFor(settings, id),
			copyLook: settings.copyLook,
			texts: textsFor(settings, id),
			sound,
		};
		const used = new Set(
			JSON.stringify(props)
				.match(/file:[^"]+/g)
				?.map((u) => u.slice(FILE_PREFIX.length)),
		);
		specs.push({
			formatId: id,
			props,
			files: Object.fromEntries(
				Object.entries(files).filter(([name]) => used.has(name)),
			),
			trim: [...trim].filter((name) => used.has(name)),
			filename: `${base}_${id}.mp4`,
			...(builtSlot && { browserUrls }),
		});
	}
	if (specs.length === 0)
		return fail("validation", "No ad formats are set up.");
	return ok(specs);
}

/**
 * The brand kit as a render reads it: its files by id, its fonts as render
 * file references, and a text style for every role (the kit's own, with house
 * styles in the brand's font for the rest). Shared with static ads.
 */
export async function brandRender(
	db: D1Database,
	brandId: string,
	ref: (row: Pick<FileRow, "object_key" | "mime_type" | "byte_size">) => string,
) {
	const kit = await getBrandKit(db, brandId);
	const { results: kitRows } = await db
		.prepare(
			"SELECT id, kind, object_key, mime_type, byte_size, width, height FROM brand_files WHERE brand_id = ?",
		)
		.bind(brandId)
		.all<FileRow & { id: string; kind: string }>();
	const kitRow = new Map(kitRows.map((r) => [r.id, r]));
	const fonts = kitRows
		.filter((r) => r.kind === "font")
		.map((r) => ({ id: r.id, url: ref(r) }));
	const styles: Partial<Record<StyleRole, TextStyleLike>> = {};
	const owned = new Set<StyleRole>();
	for (const s of kit?.styles ?? []) {
		if (styles[s.role]) continue;
		const { id: _id, revision: _r, role: _role, name: _n, ...style } = s;
		styles[s.role] = style;
		owned.add(s.role);
	}
	for (const [role, house] of Object.entries(
		houseStyles(fonts[0]?.id ?? null),
	)) {
		if (owned.has(role as StyleRole)) continue;
		const { name: _n, ...style } = house;
		styles[role as StyleRole] = style;
	}
	// The offer box and its ribbon, for brands whose offer sits on them.
	const art = (kind: "offer_box" | "offer_ribbon"): RenderImage | null => {
		const file = kit?.files.find((f) => f.kind === kind);
		const row = file ? kitRow.get(file.id) : undefined;
		return row
			? { url: ref(row), width: row.width ?? 0, height: row.height ?? 0 }
			: null;
	};
	const box = art("offer_box");
	const ribbon = art("offer_ribbon");
	const offerArt = box || ribbon ? { box, ribbon } : null;
	return { kit, kitRow, fonts, styles, offerArt };
}

/** Most symbols thrown out of the reels on a win. */
const MAX_SYMBOLS = 5;
/** Image types the renderer and the browser preview can draw. */
const RENDER_IMAGE_TYPES = new Set([
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/avif",
]);
/** Image types the render reads as a single still frame. */
const STILL_TYPES = new Set(["image/png", "image/webp", "image/avif"]);

function clampCrop([x, y, w, h]: Rect, width: number, height: number): Rect {
	const cx = Math.min(Math.max(0, x), width - 1);
	const cy = Math.min(Math.max(0, y), height - 1);
	return [cx, cy, Math.min(w, width - cx), Math.min(h, height - cy)];
}

/**
 * Saves what the working area shows: its placement and copy, the version
 * (OSMM or PSMM) and, for PSMM where the market allows one, the welcome
 * offer as typed. One write against the revision the person saw, so the
 * render never uses settings someone else changed in between.
 */
export async function saveWorkingState(
	db: D1Database,
	input: Omit<RenderRequest, "formats">,
	editor: string,
): Promise<Result> {
	const row = await db
		.prepare("SELECT * FROM campaigns WHERE id = ?")
		.bind(input.id)
		.first<{
			market_id: string;
			static_copy: string | null;
			static_settings: string | null;
			pgm_at?: string | null;
		}>();
	if (!row) return fail("not_found", "Campaign not found.");
	if (input.channel === "pgm" && !row.pgm_at)
		return fail("validation", "Add the YouTube (PGM) version first.");
	const empty = Object.values(input.settings).every(
		(t) => !t || (typeof t === "object" && Object.keys(t).length === 0),
	);
	const offer =
		input.offer?.text.top.trim() &&
		offerAllowed(input.channel, await getMarketRules(db, row.market_id))
			? input.offer
			: null;
	const now = nowIso();
	try {
		await db.batch([
			guard(
				db,
				"EXISTS (SELECT 1 FROM campaigns WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			// PGM shows beside the channel (OSMM or PSMM), which stays as it is.
			input.channel === "pgm"
				? db
						.prepare(
							`UPDATE campaigns SET render_settings = ?, pgm_shown = 1,
								revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
						)
						.bind(
							empty ? null : JSON.stringify(input.settings),
							now,
							editor,
							input.id,
						)
				: db
						.prepare(
							`UPDATE campaigns SET render_settings = ?, channel = ?, channel_chosen = 1,${row.pgm_at ? " pgm_shown = 0," : ""}
								revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?`,
						)
						.bind(
							empty ? null : JSON.stringify(input.settings),
							input.channel,
							now,
							editor,
							input.id,
						),
			...(offer
				? [
						db
							.prepare(
								"UPDATE campaigns SET static_copy = ?, static_settings = ? WHERE id = ?",
							)
							.bind(
								JSON.stringify({
									...parseStaticCopy(row.static_copy),
									offer: offer.text,
								}),
								JSON.stringify({
									...parseStaticSettings(row.static_settings),
									offerLayout: offer.layout,
								}),
								input.id,
							),
					]
				: []),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

/**
 * "Render videos": saves the working area as it stands, then queues the
 * formats it asks for, in its version, and wakes the render Worker.
 */
export async function startRenders(
	db: D1Database,
	input: RenderRequest,
	editor: string,
	renderer: Renderer | null,
): Promise<Result<{ batchId: string }>> {
	if (!renderer)
		return fail(
			"upstream",
			"Rendering isn't set up: deploy the render Worker (render/) and bind it as RENDERER.",
		);
	const campaignId = input.id;
	// Only a format already on its way is turned away (owner, 2026-10-26:
	// a failed Stories couldn't be made again while Reels rendered).
	const busy = await db
		.prepare(
			`SELECT format_id FROM campaign_renders WHERE campaign_id = ? AND status IN ('queued', 'rendering')
				AND coalesce(json_extract(spec, '$.props.channel'), 'osmm') = ?`,
		)
		.bind(campaignId, input.channel)
		.all<{ format_id: string }>();
	const making = busy.results
		.map((r) => r.format_id)
		.filter((f) => input.formats.includes(f as FormatId));
	if (making.length)
		return fail(
			"validation",
			`Already being made: ${making.join(", ")}. Pick the other formats.`,
		);
	// Only the version's own formats (VALID_FORMATS); legacy ones never render.
	const invalid = input.formats.filter((f) => !isValidFormat(input.channel, f));
	if (invalid.length)
		return fail(
			"validation",
			`${input.channel.toUpperCase()} isn't made in ${invalid.join(", ")}.`,
		);
	const saved = await saveWorkingState(db, input, editor);
	if (!saved.ok) return saved;
	const built = await buildRenderSpecs(db, campaignId);
	if (!built.ok) return built;
	const wanted = new Set(input.formats);
	const specs = {
		value: built.value.filter((spec) => wanted.has(spec.formatId)),
	};
	if (specs.value.length === 0)
		return fail("validation", "None of those formats is set up.");
	const batchId = newId();
	const now = nowIso();
	await db.batch(
		specs.value.map((spec, i) =>
			db
				.prepare(
					`INSERT INTO campaign_renders (id, campaign_id, batch_id, format_id, status, spec,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
				)
				.bind(
					newId(),
					campaignId,
					batchId,
					spec.formatId,
					JSON.stringify(spec),
					// Keeps format order for the queue.
					new Date(Date.parse(now) + i).toISOString(),
					now,
					editor,
				),
		),
	);
	try {
		await renderer.start(campaignId);
	} catch (error) {
		await db
			.prepare(
				"UPDATE campaign_renders SET status = 'failed', error = ?, updated_at = ? WHERE batch_id = ? AND status = 'queued'",
			)
			.bind("The render Worker couldn't be reached.", nowIso(), batchId)
			.run();
		console.error("render start failed", error);
		return fail("upstream", "The render Worker couldn't be reached.");
	}
	return ok({ batchId });
}

const STALE_RENDER_MS = 12 * 60 * 1000;
const STALE_QUEUE_MS = 60 * 1000;

/**
 * Wakes the render Worker again when its queue looks stuck: a video
 * "rendering" for longer than any render takes, or videos waiting with
 * nothing rendering. The runner retries an interrupted video once.
 */
export async function nudgeRenders(
	campaignId: string,
	renders: RenderView[],
	renderer: Renderer | null,
	now = Date.now(),
) {
	if (!renderer) return false;
	const age = (iso: string | null) => (iso ? now - Date.parse(iso) : 0);
	const rendering = renders.filter((r) => r.status === "rendering");
	const stuck =
		rendering.some((r) => age(r.startedAt) > STALE_RENDER_MS) ||
		(rendering.length === 0 &&
			renders.some(
				(r) => r.status === "queued" && age(r.createdAt) > STALE_QUEUE_MS,
			));
	if (!stuck) return false;
	try {
		await renderer.start(campaignId);
		return true;
	} catch (error) {
		console.error("render nudge failed", error);
		return false;
	}
}

/** Where the campaign page's live preview reads a render file. */
export const previewUrl = (campaignId: string, name: string) =>
	`/media/render-preview/${campaignId}/${encodeURIComponent(name)}`;

/**
 * The channel's formats' props for the live preview on the campaign page, with
 * file references turned into authenticated preview URLs. Image sizes and
 * trims the container would measure are left for the browser to measure.
 */
export async function previewSpecs(
	db: D1Database,
	campaignId: string,
): Promise<
	Result<{
		specs: { formatId: FormatId; props: RenderProps; trim: string[] }[];
		/** What "Render videos" will still ask for. */
		checks: string[];
	}>
> {
	const checks: string[] = [];
	const built = await buildRenderSpecs(db, campaignId, { checks });
	if (!built.ok) return built;
	return ok({
		specs: asPreviewSpecs(campaignId, built.value),
		checks: [...new Set(checks)],
	});
}

/** Built specs with their file references turned into preview URLs. */
export function asPreviewSpecs(campaignId: string, specs: RenderSpec[]) {
	return specs.map((spec) => ({
		formatId: spec.formatId,
		props: JSON.parse(
			JSON.stringify(spec.props).replace(/"file:([^"]+)"/g, (_, name) =>
				JSON.stringify(
					spec.browserUrls?.[name] ?? previewUrl(campaignId, name),
				),
			),
		) as RenderProps,
		trim: spec.trim.map((name) => previewUrl(campaignId, name)),
	}));
}

/** A file one of the campaign's formats uses, or null for anything else. */
export async function previewFile(
	db: D1Database,
	campaignId: string,
	name: string,
): Promise<RenderSpec["files"][string] | null> {
	const built = await buildRenderSpecs(db, campaignId, { checks: [] });
	if (!built.ok) return null;
	for (const spec of built.value) if (spec.files[name]) return spec.files[name];
	return null;
}
