import type { Version } from "#/features/automation/formats";
import { versionOf } from "#/features/automation/formats";
import {
	describeWinLimit,
	suggestWinAmount,
	type WinRule,
	winAmountProblem,
} from "#/features/automation/win-limits";
import { fitSlotWin, marketMoney } from "#/features/slot-studio/market-win";
import {
	type MethodChoice,
	methodChoice,
	type SlotMethod,
} from "#/features/slot-studio/method";
import { withTopWinTier } from "#/features/slot-studio/win-title";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { checkSpec, type SlotCatalog, specTimeline } from "#/render/built-slot";
import type { BuiltGame } from "#/render/built-slot/scene";
import type { SceneSpec } from "#/render/built-slot/schema";
import {
	type GameSlot,
	getGameSlot,
	type SlotFileRow,
} from "./slot-studio.server";
import { clearGuards, guard, isGuardFailure, nowIso } from "./util.server";
import { getWinLimit } from "./win-limits.server";

/**
 * A campaign's slot: the method (built from game art, or AI remake) and, for
 * the built slot, each version's scene spec with the history of prompts and
 * edits that led to it. The default spec is the game's, made in Slot Lab.
 */

export const HISTORY_LIMIT = 60;

export interface HistoryEntry {
	at: string;
	by: string;
	kind: "default" | "prompt" | "edit" | "option" | "place" | "discard";
	/** The designer's words (prompt entries). */
	prompt?: string;
	/** What the model says it changed. */
	summary?: string;
	/** What the model couldn't do ("Couldn't do"). */
	notSupported?: string[];
	spec: SceneSpec;
}

export interface BuiltSlotState {
	/** The campaign whose slot this is; null for a slot of the Slot builder tool. */
	campaignId: string | null;
	gameId: string;
	version: Version;
	/**
	 * The version whose stored row holds the campaign's built slot. Every
	 * version shows the same slot (owner, 2026-10-26: OSMM, PSMM and PGM are
	 * identical but for copy and disclaimer), so this is the row edited last,
	 * whichever version it was made in; writes go there.
	 */
	storedAs: Version;
	choice: MethodChoice;
	/** The method the campaign uses now. */
	method: SlotMethod;
	/**
	 * The market's win rule, which the slot's amount meets (a hint and a
	 * warning in the builder, context for its AI; never a block). Null in
	 * the Slot builder tool, where the slot is for no market.
	 */
	win: {
		market: string;
		channel: "osmm" | "psmm";
		rule: WinRule | null;
		/** "900-1000", "no win shown", … */
		allowed: string;
		/** The market's currency as the slot writes it, e.g. "kr". */
		currency: string | null;
	} | null;
	/** The built slot's game data and this version's spec; null without one. */
	built: {
		/** The game's art: its catalog and where each file is read from. */
		game: BuiltGame;
		/** The builder's draft. */
		spec: SceneSpec;
		/** Who approved the slot into the video, and when; null until someone does. */
		approved: { spec: SceneSpec; at: string; by: string } | null;
		/** The spec the video draws: the approved one, else the game's default. */
		inVideo: SceneSpec;
		/** The draft differs from what the video draws. */
		draftChanged: boolean;
		/** The game's own default spec, for "Back to the default". */
		defaultSpec: SceneSpec;
		history: HistoryEntry[];
		historyIndex: number;
		/** Null until a person changes this version's slot. */
		revision: number | null;
		/** What the normaliser changed in the stored or default spec. */
		problems: string[];
		/** The real game, to compare with: its gameplay clips and reference stills. */
		references: {
			clips: { id: string; label: string; url: string }[];
			stills: { id: string; label: string; url: string }[];
		};
	} | null;
}

interface CampaignRow {
	id: string;
	game_id: string;
	market_id: string;
	market_name: string;
	win_amount: number;
	amount_pattern: string | null;
	thousands_separator: string | null;
	channel: "osmm" | "psmm";
	pgm_at: string | null;
	pgm_shown: number | null;
	slot_method: SlotMethod | null;
}

interface SpecRow {
	spec: string;
	history: string;
	history_index: number | null;
	revision: number;
	approved_spec: string | null;
	approved_at: string | null;
	approved_by: string | null;
}

export const catalogOf = (built: NonNullable<GameSlot["built"]>) => {
	const catalog = built.catalog as SlotCatalog;
	const look = built.look as { tiers?: string[]; observed?: string } | null;
	// The prompt's game context reads the real game's win tiers and look notes.
	if (look)
		catalog.lookInfo = {
			tiers: look.tiers ?? [],
			observed: look.observed ?? "",
		};
	return catalog;
};

/**
 * The game's own slot as a builder starts from it: its catalog and its
 * default spec, normalised, saying the game's top regular win tier (owner,
 * 2026-10-25).
 */
export function gameDefault(built: NonNullable<GameSlot["built"]>) {
	const catalog = catalogOf(built);
	const fallback = checkSpec(built.defaultSpec, catalog);
	fallback.spec.win.title = withTopWinTier(
		fallback.spec.win.title,
		(built.look as { tiers?: string[] } | null)?.tiers ?? [],
	);
	return { catalog, fallback };
}

/** The real game, to compare a slot with: its gameplay clips and reference stills. */
export async function gameReferences(db: D1Database, gameId: string) {
	const [clips, stills] = await db.batch([
		db
			.prepare(
				`SELECT id, display_label AS label, revision FROM motion_files WHERE game_id = ? AND download_only = 0
				AND kind IN ('raw', 'edited') AND mime_type IN ('video/mp4', 'video/webm') ORDER BY display_order, id`,
			)
			.bind(gameId),
		db
			.prepare(
				`SELECT id, display_label AS label, revision FROM assets WHERE game_id = ? AND origin = 'reference'
				ORDER BY display_order, id`,
			)
			.bind(gameId),
	]);
	type Row = { id: string; label: string; revision: number };
	return {
		clips: (clips.results as Row[]).map((c) => ({
			id: c.id,
			label: c.label,
			url: `/media/motion/${c.id}?variant=play&v=${c.revision}`,
		})),
		stills: (stills.results as Row[]).map((a) => ({
			id: a.id,
			label: a.label,
			url: `/media/${a.id}?variant=original&v=${a.revision}`,
		})),
	};
}

export async function getBuiltSlotState(
	db: D1Database,
	campaignId: string,
	versionWanted?: Version,
): Promise<BuiltSlotState | null> {
	const row = await db
		.prepare(
			`SELECT c.id, c.game_id, c.market_id, m.name AS market_name, c.win_amount, c.channel, c.pgm_at,
				c.pgm_shown, c.slot_method, l.amount_pattern, l.thousands_separator
			FROM campaigns c JOIN markets m ON m.id = c.market_id
			LEFT JOIN market_locales l ON l.market_id = c.market_id WHERE c.id = ?`,
		)
		.bind(campaignId)
		.first<CampaignRow>();
	if (!row) return null;
	const version = versionWanted ?? versionOf(row);
	const slot = await getGameSlot(db, row.game_id);
	const choice = methodChoice(slot?.setup ?? null, row.slot_method);
	const rule = await getWinLimit(db, row.market_id, row.channel);
	const money = marketMoney(
		row.amount_pattern !== null
			? {
					pattern: row.amount_pattern,
					thousands: row.thousands_separator ?? "",
				}
			: null,
	);
	const state: BuiltSlotState = {
		campaignId,
		gameId: row.game_id,
		version,
		storedAs: version,
		choice,
		method: choice.initial,
		win: {
			market: row.market_name,
			channel: row.channel,
			rule,
			allowed: describeWinLimit(rule),
			currency: money?.text ?? null,
		},
		built: null,
	};
	if (!slot?.built) return state;
	const { catalog, fallback } = gameDefault(slot.built);
	// A slot nobody has changed yet starts inside the market's rule, in its currency.
	const startAmount = winAmountProblem(rule, row.win_amount)
		? suggestWinAmount(rule, 0.47)
		: row.win_amount;
	fallback.spec = fitSlotWin(fallback.spec, rule, startAmount, {
		defaultTitle: fallback.spec.win.title,
		money,
	});
	// One slot for every version: the row edited last.
	const stored = await db
		.prepare(
			`SELECT version, spec, history, history_index, revision, approved_spec, approved_at, approved_by
				FROM campaign_built_slots WHERE campaign_id = ? ORDER BY updated_at DESC LIMIT 1`,
		)
		.bind(campaignId)
		.first<SpecRow & { version: Version }>();
	if (stored) state.storedAs = stored.version;
	const current = stored
		? checkSpec(JSON.parse(stored.spec), catalog)
		: fallback;
	const history = stored ? (JSON.parse(stored.history) as HistoryEntry[]) : [];
	const approved =
		stored?.approved_spec && stored.approved_at && stored.approved_by
			? {
					spec: checkSpec(JSON.parse(stored.approved_spec), catalog).spec,
					at: stored.approved_at,
					by: stored.approved_by,
				}
			: null;
	const inVideo = approved?.spec ?? fallback.spec;
	state.built = {
		game: {
			catalog,
			files: slot.built.files,
			atlases: slot.built.atlases,
		},
		spec: current.spec,
		approved,
		inVideo,
		draftChanged: JSON.stringify(current.spec) !== JSON.stringify(inVideo),
		defaultSpec: fallback.spec,
		history,
		historyIndex: stored?.history_index ?? history.length - 1,
		revision: stored?.revision ?? null,
		problems: current.errors,
		references: await gameReferences(db, row.game_id),
	};
	return state;
}

/** The win title of the game's own slot (its top regular tier), or null. */
export async function gameWinTitle(db: D1Database, gameId: string) {
	const slot = await getGameSlot(db, gameId);
	if (!slot?.built) return null;
	const { spec } = checkSpec(slot.built.defaultSpec, catalogOf(slot.built));
	return withTopWinTier(
		spec.win.title,
		(slot.built.look as { tiers?: string[] } | null)?.tiers ?? [],
	);
}

/** Sets the campaign's slot method; null goes back to the game's default. */
export async function setSlotMethod(
	db: D1Database,
	campaignId: string,
	method: SlotMethod | null,
	editor: string,
): Promise<Result> {
	const state = await getBuiltSlotState(db, campaignId);
	if (!state) return fail("not_found", "Campaign not found.");
	if (method === "built" && !state.choice.offered.includes("built"))
		return fail(
			"validation",
			state.choice.unavailableReason ?? "This game has no built slot.",
		);
	await db
		.prepare(
			"UPDATE campaigns SET slot_method = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?",
		)
		.bind(method, nowIso(), editor, campaignId)
		.run();
	return ok();
}

/**
 * Saves a version's built-slot spec and history. The spec is checked
 * against the game (normalised, then the schema) before it is stored;
 * `revision` guards against overwriting someone else's change (null: the
 * first save of this version).
 */
export async function saveBuiltSlot(
	db: D1Database,
	input: {
		campaignId: string;
		version: Version;
		revision: number | null;
		spec: unknown;
		/** The new history entry, when this save adds one. */
		entry?: Omit<HistoryEntry, "at" | "by" | "spec"> | null;
		/** Undo/redo/revert: point the history at this entry instead. */
		historyIndex?: number | null;
	},
	editor: string,
): Promise<Result<{ revision: number; spec: SceneSpec; problems: string[] }>> {
	const state = await getBuiltSlotState(db, input.campaignId, input.version);
	if (!state) return fail("not_found", "Campaign not found.");
	if (!state.built) return fail("validation", "This game has no built slot.");
	if (state.built.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
	const row = { ...input, version: state.storedAs };
	const checked = checkSpec(input.spec, state.built.game.catalog);
	const now = nowIso();
	let history = state.built.history;
	let index = state.built.historyIndex;
	if (input.entry) {
		// A new step drops anything undone after the current one.
		history = [
			...history.slice(0, index + 1),
			{ ...input.entry, at: now, by: editor, spec: checked.spec },
		].slice(-HISTORY_LIMIT);
		index = history.length - 1;
	} else if (
		input.historyIndex !== undefined &&
		input.historyIndex !== null &&
		input.historyIndex >= -1 &&
		input.historyIndex < history.length
	)
		index = input.historyIndex;
	try {
		await db.batch([
			revisionGuard(db, row),
			db
				.prepare(
					`INSERT INTO campaign_built_slots (campaign_id, version, spec, history, history_index, created_at, updated_at, updated_by)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (campaign_id, version) DO UPDATE SET spec = excluded.spec, history = excluded.history,
						history_index = excluded.history_index, revision = revision + 1,
						updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
				)
				.bind(
					row.campaignId,
					row.version,
					JSON.stringify(checked.spec),
					JSON.stringify(history),
					index,
					now,
					now,
					editor,
				),
			// The slot's amount is the campaign's win: the script, the static
			// art and the AI slot read the same number.
			...(checked.spec.win.amount !== null && checked.spec.win.amount >= 1
				? [
						db
							.prepare("UPDATE campaigns SET win_amount = ? WHERE id = ?")
							.bind(Math.round(checked.spec.win.amount), row.campaignId),
					]
				: []),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok({
		revision: (input.revision ?? 0) + 1,
		spec: checked.spec,
		problems: checked.errors,
	});
}

/**
 * The built slot a render draws, or null when the campaign uses the AI slot
 * (or the game has no built slot): this version's spec and the game's art,
 * each file named by `ref` (a render input), which is also given the file's
 * own media URL for the preview.
 */
export async function builtSlotForRender(
	db: D1Database,
	campaignId: string,
	version: Version,
	ref: (row: SlotFileRow, mediaUrl: string) => string,
) {
	const state = await getBuiltSlotState(db, campaignId, version);
	if (!state?.built || state.method !== "built") return null;
	const slot = await getGameSlot(db, state.gameId, {
		asset: (row) =>
			ref(row, `/media/${row.id}?variant=original&v=${row.revision}`),
		atlas: (row) =>
			ref(
				row,
				`/media/slot-files/${row.game_id}?path=${encodeURIComponent(row.path)}`,
			),
	});
	if (!slot?.built) return null;
	return {
		game: {
			catalog: state.built.game.catalog,
			files: slot.built.files,
			atlases: slot.built.atlases,
		},
		spec: state.built.inVideo,
		seconds: specTimeline(state.built.inVideo).dur,
	};
}

/**
 * Approves a version's draft into the video: the preview in the working
 * area, the renders and the After Effects export draw it from now on. A
 * version nobody has edited approves the game's default.
 */
export async function approveBuiltSlot(
	db: D1Database,
	input: { campaignId: string; version: Version; revision: number | null },
	editor: string,
): Promise<Result> {
	const state = await getBuiltSlotState(db, input.campaignId, input.version);
	if (!state) return fail("not_found", "Campaign not found.");
	if (!state.built) return fail("validation", "This game has no built slot.");
	if (state.built.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
	const row = { ...input, version: state.storedAs };
	const now = nowIso();
	const spec = JSON.stringify(state.built.spec);
	try {
		await db.batch([
			revisionGuard(db, row),
			db
				.prepare(
					`INSERT INTO campaign_built_slots (campaign_id, version, spec, history, history_index, created_at, updated_at, updated_by, approved_spec, approved_at, approved_by)
					VALUES (?, ?, ?, '[]', -1, ?, ?, ?, ?, ?, ?)
					ON CONFLICT (campaign_id, version) DO UPDATE SET approved_spec = excluded.approved_spec,
						approved_at = excluded.approved_at, approved_by = excluded.approved_by, revision = revision + 1,
						updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
				)
				.bind(
					row.campaignId,
					row.version,
					spec,
					now,
					now,
					editor,
					spec,
					now,
					editor,
				),
			clearGuards(db),
		]);
	} catch (error) {
		if (isGuardFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
		throw error;
	}
	return ok();
}

/** Throws the draft away: the builder goes back to the approved slot, as a history step. */
export async function discardBuiltSlotDraft(
	db: D1Database,
	input: { campaignId: string; version: Version; revision: number | null },
	editor: string,
): Promise<Result> {
	const state = await getBuiltSlotState(db, input.campaignId, input.version);
	if (!state) return fail("not_found", "Campaign not found.");
	if (!state.built?.approved)
		return fail("validation", "Nothing has been approved yet.");
	const saved = await saveBuiltSlot(
		db,
		{
			...input,
			spec: state.built.approved.spec,
			entry: { kind: "discard", summary: "Back to the approved slot." },
		},
		editor,
	);
	return saved.ok ? ok() : saved;
}

const revisionGuard = (
	db: D1Database,
	input: { campaignId: string; version: Version; revision: number | null },
) =>
	input.revision === null
		? guard(
				db,
				"NOT EXISTS (SELECT 1 FROM campaign_built_slots WHERE campaign_id = ? AND version = ?)",
				input.campaignId,
				input.version,
			)
		: guard(
				db,
				"EXISTS (SELECT 1 FROM campaign_built_slots WHERE campaign_id = ? AND version = ? AND revision = ?)",
				input.campaignId,
				input.version,
				input.revision,
			);
