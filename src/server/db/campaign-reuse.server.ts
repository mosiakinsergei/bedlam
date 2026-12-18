import {
	showsWin,
	suggestWinAmount,
	type WinRule,
	winAmountProblem,
} from "#/features/automation/win-limits";
import { offerParts } from "#/features/campaigns/approved-offer";
import {
	PLACEHOLDER_LINES,
	PLACEHOLDER_OFFER,
} from "#/features/campaigns/placeholder";
import {
	parseRenderSettings,
	type RenderSettings,
} from "#/features/campaigns/render-settings";
import {
	type CampaignScript,
	gameplayProblems,
	resolveGameplay,
} from "#/features/campaigns/script";
import { RECORDING, SLOT_MODELS } from "#/features/campaigns/slot-models";
import { parseSoundSettings } from "#/features/campaigns/sound";
import {
	parseStaticCopy,
	parseStaticSettings,
	type StaticCopy,
} from "#/features/campaigns/static";
import { fitSlotWin, marketMoney } from "#/features/slot-studio/market-win";
import { fail, ok, type Result } from "#/lib/result";
import type { SceneSpec } from "#/render/built-slot/schema";
import { winText } from "../ai/slot-input";
import { bestEffortDelete, stage, unstage } from "../storage/assets.server";
import { gameWinTitle } from "./campaign-built-slots.server";
import { editSlot, sourceMoment, startSlots } from "./campaign-slots.server";
import { type AiDeps, campaignManifest, parseScript } from "./campaigns.server";
import { approvedCasinoOffer } from "./disclaimer-library.server";
import { EXPAND_MODEL } from "./static-campaigns.server";
import { newId, nowIso } from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * Reuse: a finished campaign made again for another brand, market or channel
 * as it is (owner, 2026-10-15). The picked pictures, clips and art are copied;
 * the copy becomes a placeholder the person writes when the brand or market
 * changes; the logo, fonts, disclaimer, badges and AI label follow the new
 * brand and market when files are made. The reels keep the picked take when
 * the win reads the same; otherwise every slot model makes new takes and the
 * picked one is edited to the new win, for the person to pick from.
 */

export interface ReuseInput {
	id: string;
	brandId: string;
	marketId: string;
	channel: "osmm" | "psmm";
}

interface SourceRow {
	id: string;
	game_id: string;
	brand_id: string;
	market_id: string;
	channel: "osmm" | "psmm";
	win_amount: number;
	brief: string;
	manifest_id: string | null;
	script: string | null;
	script_model: string | null;
	script_written_at: string | null;
	render_settings: string | null;
	focus: string | null;
	starts_with: string;
	static_copy: string | null;
	static_settings: string | null;
	ai_label: number;
	image_model: string | null;
	video_model: string | null;
	game_logo_id: string | null;
	hero_asset_id: string | null;
	slot_asset_id: string | null;
	slot_method: "built" | "ai" | null;
	sound_settings?: string | null;
}

interface BuiltSlotRow {
	spec: string;
	history: string;
	history_index: number | null;
	approved_spec: string | null;
	approved_at: string | null;
	approved_by: string | null;
}

interface Locale {
	language: string;
	currency: string;
	amount_pattern: string;
	thousands_separator: string;
}

/** A copied file: where it is, where the copy goes. */
interface Copy {
	from: string;
	to: string;
}

/** The new key for a copy, in the new campaign's folder, same extension. */
function copyKey(key: string, campaignId: string, folder: string) {
	const ext = key.includes(".") ? key.slice(key.lastIndexOf(".")) : "";
	return `campaigns/${campaignId}/${folder}${newId()}${ext}`;
}

/**
 * Rows in source order, each after the parent it was made from: the copies
 * are inserted and stamped in this order, so a parent is never missing or
 * newer than its child, whatever timestamps or ids tie.
 */
function parentsFirst<T extends Record<string, unknown>>(
	rows: T[],
	parentKey: string,
) {
	const byId = new Map(rows.map((r) => [r.id, r]));
	const done = new Set<unknown>();
	const ordered: T[] = [];
	const visit = (row: T) => {
		if (done.has(row.id)) return;
		done.add(row.id);
		const parent = byId.get(row[parentKey]);
		if (parent) visit(parent);
		ordered.push(row);
	};
	for (const row of rows) visit(row);
	return ordered;
}

async function localeOf(db: D1Database, marketId: string) {
	return db
		.prepare(
			"SELECT language, currency, amount_pattern, thousands_separator FROM market_locales WHERE market_id = ?",
		)
		.bind(marketId)
		.first<Locale>();
}

/** The win as a slot take shows it, or null where none shows. */
function shownWin(rule: WinRule | null, amount: number, locale: Locale | null) {
	return showsWin(rule)
		? winText(
				amount,
				locale
					? {
							pattern: locale.amount_pattern,
							thousands: locale.thousands_separator,
						}
					: null,
			)
		: null;
}

export async function reuseCampaign(
	db: D1Database,
	bucket: R2Bucket,
	input: ReuseInput,
	editor: string,
	deps: AiDeps,
): Promise<Result<{ id: string; slots: "kept" | "remade" | "new" | "none" }>> {
	const source = await db
		.prepare("SELECT * FROM campaigns WHERE id = ?")
		.bind(input.id)
		.first<SourceRow>();
	if (!source) return fail("not_found", "Campaign not found.");
	if (
		source.brand_id === input.brandId &&
		source.market_id === input.marketId &&
		source.channel === input.channel
	)
		return fail(
			"validation",
			"Pick another brand, market or channel to reuse it for.",
		);
	const [brand, market] = await db.batch([
		db
			.prepare("SELECT id FROM brands WHERE id = ? AND archived_at IS NULL")
			.bind(input.brandId),
		db
			.prepare("SELECT id, name FROM markets WHERE id = ?")
			.bind(input.marketId),
	]);
	if (!brand.results.length) return fail("validation", "Choose a brand.");
	if (!market.results.length) return fail("validation", "Choose a market.");

	const sameMarket = source.market_id === input.marketId;
	// Copy is the brand's voice in the market's language.
	const newCopy = source.brand_id !== input.brandId || !sameMarket;
	const [fromLimit, toLimit, fromLocale, toLocale] = await Promise.all([
		getWinLimit(db, source.market_id, source.channel),
		getWinLimit(db, input.marketId, input.channel),
		localeOf(db, source.market_id),
		localeOf(db, input.marketId),
	]);

	// The win is the new market's: it stays only where the rule is the same
	// one (same market and channel); otherwise it starts inside the new
	// market's rule (owner, 2026-10-28: a Swedish 900-1000 never carries to
	// Denmark).
	const sameRule = sameMarket && source.channel === input.channel;
	const winAmount =
		sameRule && !winAmountProblem(toLimit, source.win_amount)
			? source.win_amount
			: suggestWinAmount(toLimit, 0.47);

	// The gameplay moment stays when it fits the new win rule (a market that
	// shows no win cuts before it); otherwise it is picked again.
	const script = parseScript(source.script);
	const settings = parseRenderSettings(source.render_settings);
	const manifest = await campaignManifest(
		db,
		source.game_id,
		source.manifest_id,
	);
	const resolved = manifest
		? resolveGameplay(manifest, settings.gameplay, script, showsWin(fromLimit))
		: null;
	const keepMoment =
		manifest !== null &&
		resolved !== null &&
		gameplayProblems(manifest, resolved.gameplay, showsWin(toLimit)).length ===
			0;

	// The offer is a fact, not the brand's voice: the new brand and market's
	// approved one when it splits without AI, else the placeholder.
	const approved = newCopy
		? await approvedCasinoOffer(db, input.marketId, input.brandId)
		: null;
	const newOffer = (approved && offerParts(approved)) || PLACEHOLDER_OFFER;

	const newScript: CampaignScript | null = script
		? {
				...script,
				language: toLocale?.language ?? script.language,
				// The moment lives in the settings now.
				gameplay: undefined,
				hook: newCopy
					? { ...script.hook, headline: PLACEHOLDER_LINES }
					: script.hook,
				packshot: newCopy
					? { ...script.packshot, headline: PLACEHOLDER_LINES }
					: script.packshot,
			}
		: null;
	const newSettings: RenderSettings = {
		...settings,
		copy: newCopy ? undefined : settings.copy,
		// Added texts keep their place and style; their words are the
		// person's to write again, like the copy.
		texts: newCopy
			? settings.texts?.map((t) => ({ ...t, text: PLACEHOLDER_LINES[0] }))
			: settings.texts,
		offer: newCopy && settings.offer ? newOffer : settings.offer,
		gameplay:
			keepMoment && resolved && !resolved.automatic
				? resolved.gameplay
				: undefined,
	};
	const staticCopy = parseStaticCopy(source.static_copy);
	const newStaticCopy: StaticCopy = newCopy
		? {
				lines: staticCopy.lines ? PLACEHOLDER_LINES : null,
				options: [],
				offer: staticCopy.offer ? newOffer : null,
				intros: [],
			}
		: staticCopy;
	const staticSettings = parseStaticSettings(source.static_settings);
	// Disclaimer variants are the market's.
	const newStaticSettings = sameMarket
		? staticSettings
		: { ...staticSettings, disclaimer: undefined };

	const id = newId();
	const now = nowIso();
	// Copies share one moment but keep the source's order, a millisecond
	// apart: random ids would otherwise decide which reads as newest.
	const at = (n: number) => new Date(Date.parse(now) + n).toISOString();
	const copies: Copy[] = [];
	const inserts: D1PreparedStatement[] = [];

	// The picked stills and clips of the hook and packshots.
	const { results: jobs } = await db
		.prepare(
			`SELECT * FROM campaign_jobs WHERE campaign_id = ? AND selected = 1 AND status = 'done'
				AND object_key IS NOT NULL ORDER BY created_at, id`,
		)
		.bind(source.id)
		.all<Record<string, string | number | null> & { object_key: string }>();
	const jobIds = new Map(jobs.map((j) => [j.id as string, newId()]));
	for (const [n, job] of parentsFirst(jobs, "parent_job_id").entries()) {
		const to = copyKey(job.object_key, id, "");
		copies.push({ from: job.object_key, to });
		inserts.push(
			db
				.prepare(
					`INSERT INTO campaign_jobs (id, campaign_id, kind, aspect, role, model, status, object_key,
						mime_type, byte_size, selected, prompt, parent_job_id, request, asset_ids,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					jobIds.get(job.id as string),
					id,
					job.kind,
					job.aspect,
					job.role,
					job.model,
					to,
					job.mime_type,
					job.byte_size,
					job.prompt,
					(job.parent_job_id && jobIds.get(job.parent_job_id as string)) ??
						null,
					job.request,
					job.asset_ids,
					at(n),
					at(n),
					editor,
				),
		);
	}

	// The picked static art of each shape, and the wide expansion of the tall.
	const { results: images } = await db
		.prepare(
			`SELECT * FROM campaign_images WHERE campaign_id = ? AND (selected = 1
				OR id = (SELECT w.id FROM campaign_images w JOIN campaign_images t ON t.id = w.parent_id
					WHERE w.campaign_id = ? AND w.shape = 'wide' AND t.shape = 'tall' AND t.selected = 1
						AND w.model = ?
					ORDER BY w.created_at DESC, w.id LIMIT 1))
			ORDER BY created_at, id`,
		)
		.bind(source.id, source.id, EXPAND_MODEL)
		.all<Record<string, string | number | null> & { object_key: string }>();
	const imageIds = new Map(images.map((i) => [i.id as string, newId()]));
	for (const [n, image] of parentsFirst(images, "parent_id").entries()) {
		const to = copyKey(image.object_key, id, "static/");
		copies.push({ from: image.object_key, to });
		inserts.push(
			db
				.prepare(
					`INSERT INTO campaign_images (id, campaign_id, shape, source, parent_id, request, asset_ids,
						model, prompt, object_key, mime_type, byte_size, width, height, selected,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, 'reuse', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					imageIds.get(image.id as string),
					id,
					image.shape,
					(image.parent_id && imageIds.get(image.parent_id as string)) ?? null,
					image.request,
					image.asset_ids,
					image.model,
					image.prompt,
					to,
					image.mime_type,
					image.byte_size,
					image.width,
					image.height,
					image.selected,
					at(n),
					at(n),
					editor,
				),
		);
	}

	// The picked take of the moment, when the moment stays. It stays picked
	// when the win reads the same; otherwise it is kept, unpicked, to edit.
	const fromWin = shownWin(fromLimit, source.win_amount, fromLocale);
	const toWin = shownWin(toLimit, winAmount, toLocale);
	const motion =
		keepMoment && resolved
			? manifest?.motion.find(
					(m) => m.motionFileId === resolved.gameplay.motionFileId,
				)
			: undefined;
	const moment =
		motion && resolved
			? sourceMoment(resolved.gameplay, motion.duration)
			: null;
	const take = moment
		? await db
				.prepare(
					`SELECT * FROM campaign_slots WHERE campaign_id = ? AND selected = 1 AND status = 'done'
						AND object_key IS NOT NULL AND model != ? AND motion_file_id = ?
						AND abs(source_start - ?) < 0.001 AND abs(source_end - ?) < 0.001`,
				)
				.bind(
					source.id,
					RECORDING,
					moment.motionFileId,
					moment.start,
					moment.end,
				)
				.first<
					Record<string, string | number | null> & {
						object_key: string;
						cutout_key: string | null;
					}
				>()
		: null;
	const sameWin = fromWin === toWin;
	const takeId = take ? newId() : null;
	if (take) {
		const to = copyKey(take.object_key, id, "slots/");
		copies.push({ from: take.object_key, to });
		const cut = take.cutout_key ? copyKey(take.cutout_key, id, "slots/") : null;
		if (take.cutout_key && cut) copies.push({ from: take.cutout_key, to: cut });
		inserts.push(
			db
				.prepare(
					`INSERT INTO campaign_slots (id, campaign_id, model, motion_file_id, source_start, source_end,
						prompt, status, object_key, mime_type, byte_size, width, height, seconds, selected,
						picked_at, request, cutout_status, cutout_key, cutout_mime, cutout_bytes,
						created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					takeId,
					id,
					take.model,
					take.motion_file_id,
					take.source_start,
					take.source_end,
					take.prompt,
					to,
					take.mime_type,
					take.byte_size,
					take.width,
					take.height,
					take.seconds,
					sameWin ? 1 : 0,
					sameWin ? take.picked_at : null,
					take.request,
					cut ? "done" : null,
					cut,
					cut ? take.cutout_mime : null,
					cut ? take.cutout_bytes : null,
					now,
					now,
					editor,
				),
		);
	}

	const scripted = newScript !== null;
	const campaign = db
		.prepare(
			`INSERT INTO campaigns (id, game_id, brand_id, market_id, channel, win_amount, brief, manifest_id,
				script, script_model, script_written_at, revision,
				render_settings, focus, starts_with, static_copy, static_settings, ai_label, parent_id,
				image_model, video_model, game_logo_id, hero_asset_id, slot_asset_id, slot_method,
				created_at, updated_at, updated_by)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			id,
			source.game_id,
			input.brandId,
			input.marketId,
			input.channel,
			winAmount,
			source.brief,
			source.manifest_id,
			newScript ? JSON.stringify(newScript) : null,
			source.script_model,
			source.script_written_at,
			JSON.stringify(newSettings),
			source.focus,
			source.starts_with,
			JSON.stringify(newStaticCopy),
			JSON.stringify(newStaticSettings),
			source.ai_label,
			source.id,
			source.image_model,
			source.video_model,
			source.game_logo_id,
			source.hero_asset_id,
			source.slot_asset_id,
			source.slot_method,
			now,
			now,
			editor,
		);

	// The slot builder's slot, draft and approval as they are: every version
	// shows the one edited last (campaign-built-slots), stored as the new
	// campaign's version.
	const built = await db
		.prepare(
			`SELECT spec, history, history_index, approved_spec, approved_at, approved_by
				FROM campaign_built_slots WHERE campaign_id = ? ORDER BY updated_at DESC LIMIT 1`,
		)
		.bind(source.id)
		.first<BuiltSlotRow>();
	const defaultWinTitle =
		built && !sameRule ? await gameWinTitle(db, source.game_id) : null;
	// Carried to another market or channel, its win meets the new rule: no
	// amount or win title where none may show, a new amount where the old one
	// breaks it, and the new market's currency.
	const fitted = (spec: string) =>
		JSON.stringify(
			fitSlotWin(JSON.parse(spec) as SceneSpec, toLimit, winAmount, {
				defaultTitle: defaultWinTitle,
				money: marketMoney(
					toLocale
						? {
								pattern: toLocale.amount_pattern,
								thousands: toLocale.thousands_separator,
							}
						: null,
				),
			}),
		);
	if (built)
		inserts.push(
			db
				.prepare(
					`INSERT INTO campaign_built_slots (campaign_id, version, spec, history, history_index,
						revision, approved_spec, approved_at, approved_by, created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					id,
					input.channel,
					sameRule ? built.spec : fitted(built.spec),
					built.history,
					built.history_index,
					built.approved_spec && !sameRule
						? fitted(built.approved_spec)
						: built.approved_spec,
					built.approved_at,
					built.approved_by,
					now,
					now,
					editor,
				),
		);

	// The sound as it is: the same game, the same music and effects. The
	// voice says the win title, which a new market's rule may change, so it
	// goes along only where the rule stays.
	const { results: sounds } = await db
		.prepare(
			`SELECT s.* FROM campaign_sounds s WHERE s.campaign_id = ? AND s.status = 'done'
				AND s.object_key IS NOT NULL AND s.created_at = (SELECT max(o.created_at)
					FROM campaign_sounds o WHERE o.campaign_id = s.campaign_id AND o.role = s.role
						AND o.status = 'done')
			ORDER BY s.created_at, s.id`,
		)
		.bind(source.id)
		.all<Record<string, string | number | null> & { object_key: string }>();
	for (const [n, sound] of sounds.entries()) {
		if (sound.role === "voice" && !sameRule) continue;
		const to = copyKey(sound.object_key, id, "sound/");
		copies.push({ from: sound.object_key, to });
		inserts.push(
			db
				.prepare(
					`INSERT INTO campaign_sounds (id, campaign_id, role, status, request, object_key, mime_type,
						byte_size, seconds, created_at, created_by, updated_at)
					VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					newId(),
					id,
					sound.role,
					sound.request,
					to,
					sound.mime_type,
					sound.byte_size,
					sound.seconds,
					at(n),
					editor,
					at(n),
				),
		);
	}
	if (source.sound_settings) {
		const settings = parseSoundSettings(source.sound_settings);
		inserts.push(
			db
				.prepare("UPDATE campaigns SET sound_settings = ? WHERE id = ?")
				.bind(
					JSON.stringify(sameRule ? settings : { ...settings, voice: false }),
					id,
				),
		);
	}

	// Staged, written, then committed with the records (see assets.server).
	if (copies.length)
		await db.batch(
			copies.map((c) => stage(db, c.to, "campaign reuse pending")),
		);
	try {
		for (const c of copies) {
			const object = await bucket.get(c.from);
			if (!object) throw new Missing(c.from);
			await bucket.put(c.to, await object.arrayBuffer(), {
				httpMetadata: object.httpMetadata,
			});
		}
		await db.batch([
			campaign,
			...inserts,
			...copies.map((c) => unstage(db, c.to)),
		]);
	} catch (error) {
		await bestEffortDelete(
			db,
			bucket,
			copies.map((c) => c.to),
		);
		if (error instanceof Missing)
			return fail("validation", "One of the campaign's files is missing.");
		throw error;
	}

	// The reels: kept, remade around the new win, or left to slot production
	// (which starts on its own for a new moment once the page opens).
	if (!scripted) return ok({ id, slots: "none" });
	if (!take) return ok({ id, slots: "new" });
	if (sameWin) return ok({ id, slots: "kept" });
	if (deps.falKey) {
		await startSlots(
			db,
			bucket,
			id,
			editor,
			deps,
			SLOT_MODELS.map((m) => m.id),
		);
		await editSlot(
			db,
			bucket,
			{
				campaignId: id,
				slotId: takeId as string,
				request: toWin
					? `The win banner reads "${fromWin ?? ""}"; make it read exactly "${toWin}" instead, in the same lettering.`
					: "Remove the win banner and any amount.",
			},
			editor,
			deps,
		);
	}
	return ok({ id, slots: "remade" });
}

class Missing extends Error {}
