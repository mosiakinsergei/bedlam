import { iconUrlFor } from "#/features/games/types";
import { methodChoice } from "#/features/slot-studio/method";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { checkSpec, specTimeline } from "#/render/built-slot";
import {
	SLOT_FORMATS,
	SLOT_RENDER_FORMAT,
	type SlotFormat,
} from "#/render/built-slot/formats";
import { BUILT_LAYERS, type BuiltLayer } from "#/render/built-slot/layers";
import type { SceneSpec } from "#/render/built-slot/schema";
import { FILE_PREFIX, fileName, type RenderSpec } from "#/render/spec";
import type { Rect } from "#/render/types";
import { bestEffortDelete } from "../storage/assets.server";
import {
	digests,
	inside,
	LAYER_ENCODING,
	type LayerClip,
	sha256,
} from "./built-slot-layers.server";
import {
	type BuiltSlotState,
	gameDefault,
	gameReferences,
	HISTORY_LIMIT,
	type HistoryEntry,
} from "./campaign-built-slots.server";
import type { Renderer } from "./campaign-renders.server";
import { getGameSlot, type SlotFileRow } from "./slot-studio.server";
import {
	clearGuards,
	guard,
	isGuardFailure,
	newId,
	nowIso,
} from "./util.server";

/**
 * The Slot builder tool's slots (owner, 2026-12-10): a game's built slot
 * set up on its own, outside any campaign, and exported as a video or an
 * After Effects project. A slot starts as the game's default (made in Slot
 * Lab) and keeps its own spec and history once a person changes it. There
 * is no market, so no win rule, and nothing to approve: exports take the
 * slot as the builder shows it.
 */

export interface SlotBuildSummary {
	id: string;
	game: { id: string; slug: string; name: string; iconUrl: string | null };
	createdBy: string;
	updatedAt: string;
	updatedBy: string;
	/** False while it is still the game's default. */
	edited: boolean;
}

interface BuildRow {
	id: string;
	game_id: string;
	spec: string | null;
	history: string;
	history_index: number;
	revision: number;
	created_by: string;
}

/** Every slot, the one changed last first. */
export async function listSlotBuilds(
	db: D1Database,
): Promise<SlotBuildSummary[]> {
	const { results } = await db
		.prepare(
			`SELECT b.id, b.created_by, b.updated_at, b.updated_by, b.spec IS NOT NULL AS edited,
				g.id AS game_id, g.slug, g.name, g.icon_key
			FROM slot_builds b JOIN games g ON g.id = b.game_id ORDER BY b.updated_at DESC, b.id`,
		)
		.all<{
			id: string;
			created_by: string;
			updated_at: string;
			updated_by: string;
			edited: number;
			game_id: string;
			slug: string;
			name: string;
			icon_key: string | null;
		}>();
	return results.map((r) => ({
		id: r.id,
		game: {
			id: r.game_id,
			slug: r.slug,
			name: r.name,
			iconUrl: iconUrlFor(r.game_id, r.icon_key),
		},
		createdBy: r.created_by,
		updatedAt: r.updated_at,
		updatedBy: r.updated_by,
		edited: r.edited === 1,
	}));
}

/** The games a slot can be built for: those whose art the built slot can draw. */
export async function slotBuildGames(db: D1Database): Promise<string[]> {
	const { results } = await db
		.prepare(
			`SELECT s.game_id FROM game_slot_setups s JOIN games g ON g.id = s.game_id
			WHERE s.built_available = 1 AND s.catalog IS NOT NULL AND g.archived_at IS NULL`,
		)
		.all<{ game_id: string }>();
	return results.map((r) => r.game_id);
}

export async function createSlotBuild(
	db: D1Database,
	gameId: string,
	editor: string,
): Promise<Result<{ id: string }>> {
	const slot = await getGameSlot(db, gameId);
	if (!slot?.built)
		return fail(
			"validation",
			slot?.setup.reason ?? "This game has no built slot yet.",
		);
	const id = newId();
	const now = nowIso();
	await db
		.prepare(
			`INSERT INTO slot_builds (id, game_id, created_at, created_by, updated_at, updated_by)
			VALUES (?, ?, ?, ?, ?, ?)`,
		)
		.bind(id, gameId, now, editor, now, editor)
		.run();
	return ok({ id });
}

/** Who started a slot (they and admins may delete it); undefined when it doesn't exist. */
export async function slotBuildOwner(db: D1Database, id: string) {
	const row = await db
		.prepare("SELECT created_by FROM slot_builds WHERE id = ?")
		.bind(id)
		.first<{ created_by: string }>();
	return row?.created_by;
}

/** Deletes a slot and every file made from it. */
export async function deleteSlotBuild(
	db: D1Database,
	bucket: R2Bucket,
	id: string,
): Promise<Result> {
	const busy = await db
		.prepare(
			"SELECT 1 AS busy FROM slot_build_renders WHERE build_id = ? AND status = 'rendering' LIMIT 1",
		)
		.bind(id)
		.first();
	if (busy)
		return fail(
			"validation",
			"Files are being made. Delete it once they are done.",
		);
	const { results } = await db
		.prepare(
			"SELECT object_key FROM slot_build_renders WHERE build_id = ? AND object_key IS NOT NULL",
		)
		.bind(id)
		.all<{ object_key: string }>();
	const [, removed] = await db.batch([
		db.prepare("DELETE FROM slot_build_renders WHERE build_id = ?").bind(id),
		db.prepare("DELETE FROM slot_builds WHERE id = ?").bind(id),
	]);
	if (!removed.meta.changes) return fail("not_found", "Slot not found.");
	await bestEffortDelete(
		db,
		bucket,
		results.map((r) => r.object_key),
	);
	return ok();
}

/**
 * A slot as the builder reads it: the same shape as a campaign's built
 * slot, with no campaign, no market and nothing to approve (what the
 * builder shows is what the exports take).
 */
export async function getSlotBuildState(
	db: D1Database,
	id: string,
): Promise<(BuiltSlotState & { game: SlotBuildSummary["game"] }) | null> {
	const row = await db
		.prepare(
			`SELECT b.id, b.game_id, b.spec, b.history, b.history_index, b.revision, b.created_by,
				g.slug, g.name, g.icon_key
			FROM slot_builds b JOIN games g ON g.id = b.game_id WHERE b.id = ?`,
		)
		.bind(id)
		.first<
			BuildRow & { slug: string; name: string; icon_key: string | null }
		>();
	if (!row) return null;
	const slot = await getGameSlot(db, row.game_id);
	const choice = methodChoice(slot?.setup ?? null, "built");
	const state: BuiltSlotState & { game: SlotBuildSummary["game"] } = {
		campaignId: null,
		gameId: row.game_id,
		game: {
			id: row.game_id,
			slug: row.slug,
			name: row.name,
			iconUrl: iconUrlFor(row.game_id, row.icon_key),
		},
		// Every format shows the one slot; the version means nothing here.
		version: "osmm",
		storedAs: "osmm",
		choice,
		method: choice.initial,
		win: null,
		built: null,
	};
	if (!slot?.built) return state;
	const { catalog, fallback } = gameDefault(slot.built);
	const current = row.spec
		? checkSpec(JSON.parse(row.spec), catalog)
		: fallback;
	const history = JSON.parse(row.history) as HistoryEntry[];
	state.built = {
		game: { catalog, files: slot.built.files, atlases: slot.built.atlases },
		spec: current.spec,
		approved: null,
		inVideo: current.spec,
		draftChanged: false,
		defaultSpec: fallback.spec,
		history,
		historyIndex: row.spec ? row.history_index : history.length - 1,
		revision: row.revision,
		problems: current.errors,
		references: await gameReferences(db, row.game_id),
	};
	return state;
}

/**
 * Saves a slot's spec (checked against the game) and history; `revision`
 * guards against overwriting someone else's change.
 */
export async function saveSlotBuild(
	db: D1Database,
	input: {
		id: string;
		revision: number | null;
		spec: unknown;
		/** The new history entry, when this save adds one. */
		entry?: Omit<HistoryEntry, "at" | "by" | "spec"> | null;
		/** Undo/redo/revert: point the history at this entry instead. */
		historyIndex?: number | null;
	},
	editor: string,
): Promise<Result<{ revision: number; spec: SceneSpec; problems: string[] }>> {
	const state = await getSlotBuildState(db, input.id);
	if (!state) return fail("not_found", "Slot not found.");
	if (!state.built) return fail("validation", "This game has no built slot.");
	if (state.built.revision !== input.revision)
		return fail("conflict", CONFLICT_MESSAGE);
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
			guard(
				db,
				"EXISTS (SELECT 1 FROM slot_builds WHERE id = ? AND revision = ?)",
				input.id,
				input.revision,
			),
			db
				.prepare(
					`UPDATE slot_builds SET spec = ?, history = ?, history_index = ?, revision = revision + 1,
						updated_at = ?, updated_by = ? WHERE id = ?`,
				)
				.bind(
					JSON.stringify(checked.spec),
					JSON.stringify(history),
					index,
					now,
					editor,
					input.id,
				),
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

// ---------------------------------------------------------------------------
// Exports: the MP4 of the whole slot, and the After Effects layer clips

export interface SlotVideo {
	id: string;
	status: LayerClip["status"];
	/** Same-origin download of the finished MP4. */
	url: string | null;
	error: string | null;
}

/** How the MP4 is encoded; part of the cache key. */
const VIDEO_ENCODING = "h264";
const LAYER_IDS = new Set<string>(BUILT_LAYERS.map((l) => l.id));
const urlOf = (id: string) => `/media/slot-build-renders/${id}`;

/** The slot's render props and input files, built from what is stored. */
async function renderInputs(db: D1Database, id: string) {
	const state = await getSlotBuildState(db, id);
	if (!state) return fail("not_found", "Slot not found.");
	if (!state.built) return fail("validation", "This game has no built slot.");
	// The game's files as render inputs, by name.
	const files: RenderSpec["files"] = {};
	const ref = (row: SlotFileRow) => {
		const name = fileName(row.object_key, row.mime_type);
		files[name] = {
			key: row.object_key,
			mime: row.mime_type,
			bytes: row.byte_size,
		};
		return FILE_PREFIX + name;
	};
	const slot = await getGameSlot(db, state.gameId, { asset: ref, atlas: ref });
	if (!slot?.built) return fail("validation", "This game has no built slot.");
	const spec = state.built.spec;
	return ok({
		files,
		base: {
			game: {
				catalog: state.built.game.catalog,
				files: slot.built.files,
				atlases: slot.built.atlases,
			},
			spec,
			seconds: specTimeline(spec).dur,
		},
	});
}

/** A queue row for these props, or the unfinished or finished one with the same inputs. */
async function queueRender(
	db: D1Database,
	input: {
		buildId: string;
		kind: "video" | "layer";
		format: SlotFormat;
		layer: BuiltLayer | null;
		encoding: string;
		props: Record<string, unknown>;
		files: RenderSpec["files"];
	},
	editor: string,
) {
	// The object keys stand for the files: a replaced file makes a new render.
	const cacheKey = await sha256(
		JSON.stringify({
			encoding: input.encoding,
			props: input.props,
			keys: Object.values(input.files)
				.map((f) => f.key)
				.sort(),
		}),
	);
	const existing = await db
		.prepare(
			`SELECT id, status, object_key FROM slot_build_renders WHERE build_id = ? AND cache_key = ? AND status <> 'failed'
			ORDER BY created_at DESC LIMIT 1`,
		)
		.bind(input.buildId, cacheKey)
		.first<{
			id: string;
			status: LayerClip["status"];
			object_key: string | null;
		}>();
	if (existing) return { ...existing, write: null };
	const id = newId();
	const now = nowIso();
	const used = new Set(
		JSON.stringify(input.props)
			.match(/"file:([^"]+)"/g)
			?.map((m) => m.slice(6, -1)) ?? [],
	);
	const jobSpec = {
		kind: input.kind === "video" ? "built-video" : "built-layer",
		formatId: SLOT_RENDER_FORMAT[input.format],
		props: input.props,
		files: Object.fromEntries(
			Object.entries(input.files).filter(([n]) => used.has(n)),
		),
		trim: [],
	};
	return {
		id,
		status: "queued" as const,
		object_key: null,
		write: db
			.prepare(
				`INSERT INTO slot_build_renders (id, build_id, kind, format_id, layer, cache_key, spec, created_at, updated_at, updated_by)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.bind(
				id,
				input.buildId,
				input.kind,
				jobSpec.formatId,
				input.layer,
				cacheKey,
				JSON.stringify(jobSpec),
				now,
				now,
				editor,
			),
	};
}

/**
 * Queues the slot's MP4 in one format: the whole slot as the builder shows
 * it, on its own background. A finished or unfinished one with the same
 * inputs is reused.
 */
export async function requestSlotBuildVideo(
	db: D1Database,
	renderer: Renderer | null,
	input: { id: string; format: SlotFormat },
	editor: string,
): Promise<Result<SlotVideo>> {
	if (!renderer) return fail("upstream", "The renderer isn't available.");
	const inputs = await renderInputs(db, input.id);
	if (!inputs.ok) return inputs;
	const [width, height] = SLOT_FORMATS[input.format].size;
	const row = await queueRender(
		db,
		{
			buildId: input.id,
			kind: "video",
			format: input.format,
			layer: null,
			encoding: VIDEO_ENCODING,
			props: {
				...inputs.value.base,
				format: input.format,
				width,
				height,
				stage: null,
				transparent: false,
			},
			files: inputs.value.files,
		},
		editor,
	);
	if (row.write) {
		await row.write.run();
		await renderer.start(input.id);
	}
	return ok({
		id: row.id,
		status: row.status,
		url: row.status === "done" ? urlOf(row.id) : null,
		error: null,
	});
}

/**
 * Queues the layer clips the After Effects export needs (the browser
 * measured the crops on its own scene; nothing it sends reaches the
 * renderer but numbers) and says where each stands.
 */
export async function requestSlotBuildLayers(
	db: D1Database,
	media: R2Bucket,
	renderer: Renderer | null,
	input: {
		id: string;
		format: SlotFormat;
		layers: { layer: BuiltLayer; crop: Rect }[];
	},
	editor: string,
): Promise<Result<LayerClip[]>> {
	if (!renderer) return fail("upstream", "The renderer isn't available.");
	const inputs = await renderInputs(db, input.id);
	if (!inputs.ok) return inputs;
	const [width, height] = SLOT_FORMATS[input.format].size;
	const formatId = SLOT_RENDER_FORMAT[input.format];
	const clips: LayerClip[] = [];
	const stored = new Map<string, string>();
	const writes: D1PreparedStatement[] = [];
	const seen = new Set<string>();
	for (const req of input.layers.slice(0, BUILT_LAYERS.length)) {
		if (!LAYER_IDS.has(req.layer) || seen.has(req.layer)) continue;
		if (!inside(req.crop, width, height)) continue;
		seen.add(req.layer);
		const row = await queueRender(
			db,
			{
				buildId: input.id,
				kind: "layer",
				format: input.format,
				layer: req.layer,
				encoding: LAYER_ENCODING,
				props: {
					...inputs.value.base,
					format: input.format,
					width,
					height,
					stage: null,
					// The background draws only on an opaque scene.
					transparent: req.layer !== "bg-art",
					layer: req.layer,
					crop: req.crop,
				},
				files: inputs.value.files,
			},
			editor,
		);
		if (row.write) writes.push(row.write);
		clips.push({
			id: row.id,
			formatId,
			layer: req.layer,
			crop: req.crop,
			status: row.status,
			url: row.status === "done" ? urlOf(row.id) : null,
			error: null,
			digest: null,
		});
		if (row.status === "done" && row.object_key)
			stored.set(row.id, row.object_key);
	}
	const found = await digests(media, [...stored.values()]);
	for (const clip of clips)
		clip.digest = found.get(stored.get(clip.id) ?? "") ?? null;
	if (writes.length) {
		await db.batch(writes);
		await renderer.start(input.id);
	}
	return ok(clips);
}

/** Where the given files of a slot stand now. */
export async function slotBuildRenderStatus(
	db: D1Database,
	media: R2Bucket,
	buildId: string,
	ids: string[],
): Promise<(SlotVideo & { digest: string | null })[]> {
	if (ids.length === 0) return [];
	const { results } = await db
		.prepare(
			`SELECT id, status, error, object_key FROM slot_build_renders WHERE build_id = ? AND id IN (${ids.map(() => "?").join(", ")})`,
		)
		.bind(buildId, ...ids)
		.all<{
			id: string;
			status: LayerClip["status"];
			error: string | null;
			object_key: string | null;
		}>();
	const found = await digests(
		media,
		results.map((r) => (r.status === "done" ? r.object_key : null)),
	);
	return results.map((r) => ({
		id: r.id,
		status: r.status,
		url: r.status === "done" ? urlOf(r.id) : null,
		error: r.error,
		digest: r.object_key ? (found.get(r.object_key) ?? null) : null,
	}));
}

/** A finished file's stored object and what to call it, for the media route. */
export async function slotBuildRenderFile(db: D1Database, id: string) {
	return db
		.prepare(
			`SELECT r.kind, r.format_id, r.layer, r.object_key, r.finished_at, g.name AS game_name
			FROM slot_build_renders r JOIN slot_builds b ON b.id = r.build_id JOIN games g ON g.id = b.game_id
			WHERE r.id = ? AND r.status = 'done'`,
		)
		.bind(id)
		.first<{
			kind: "video" | "layer";
			format_id: string;
			layer: string | null;
			object_key: string;
			finished_at: string | null;
			game_name: string;
		}>();
}
