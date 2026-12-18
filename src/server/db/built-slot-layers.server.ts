import type { Version } from "#/features/automation/formats";
import { fail, ok, type Result } from "#/lib/result";
import { specTimeline } from "#/render/built-slot";
import { slotFormatOf } from "#/render/built-slot/formats";
import { BUILT_LAYERS, type BuiltLayer } from "#/render/built-slot/layers";
import { FILE_PREFIX, fileName, type RenderSpec } from "#/render/spec";
import type { FormatId, Rect } from "#/render/types";
import { getBuiltSlotState } from "./campaign-built-slots.server";
import type { Renderer } from "./campaign-renders.server";
import { getGameSlot, type SlotFileRow } from "./slot-studio.server";
import { newId, nowIso } from "./util.server";

/**
 * The built slot's layer clips for the After Effects export: one per layer
 * group and format, rendered by the render container (BuiltSlot composition,
 * ProRes 4444 with alpha), cropped to where the layer draws; the slot's own
 * layers only in the format the others place them from (`shared-slot.ts`). The browser
 * measures the crops on its own preview scene; the server builds every
 * render's props from the stored spec and the game's files, so nothing the
 * browser sends reaches the renderer but numbers.
 */

export interface LayerRequest {
	formatId: FormatId;
	/** The ad's slot box in this format, canvas pixels; null in the slot-only export (the slot's own framing). */
	stage: Rect | null;
	layer: BuiltLayer;
	/** Where the layer draws over the timeline, canvas pixels. */
	crop: Rect;
}

export interface LayerClip {
	id: string;
	formatId: FormatId;
	layer: BuiltLayer;
	crop: Rect;
	status: "queued" | "rendering" | "done" | "failed";
	/** Same-origin download of the finished clip. */
	url: string | null;
	error: string | null;
	/**
	 * The finished file's content (R2 ETag and size): two clips with the
	 * same digest are the same bytes and go in the package once.
	 */
	digest: string | null;
}

/**
 * How the render container encodes the clips (2026-10-29: ProRes 4444 at
 * qscale 8, 8-bit alpha). Part of the cache key, so a clip made at the old,
 * twice as large default isn't reused.
 */
export const LAYER_ENCODING = "prores4444-q8";

/** Digests of the finished clips' files, by object key. */
export async function digests(media: R2Bucket, keys: (string | null)[]) {
	const out = new Map<string, string>();
	await Promise.all(
		[...new Set(keys)].map(async (key) => {
			if (!key) return;
			const head = await media.head(key).catch(() => null);
			if (head) out.set(key, `${head.etag}:${head.size}`);
		}),
	);
	return out;
}

const LAYER_IDS = new Set<string>(BUILT_LAYERS.map((l) => l.id));

export async function sha256(text: string) {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(text),
	);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

/** The slot box may stick out of the frame; it only has to touch it. */
const touches = (r: Rect, w: number, h: number) =>
	r.every((v) => Number.isFinite(v)) &&
	r[2] > 0 &&
	r[3] > 0 &&
	r[0] < w &&
	r[1] < h &&
	r[0] + r[2] > 0 &&
	r[1] + r[3] > 0;

export const inside = (r: Rect, w: number, h: number) =>
	r.every((v) => Number.isFinite(v)) &&
	r[2] > 0 &&
	r[3] > 0 &&
	r[0] >= 0 &&
	r[1] >= 0 &&
	r[0] + r[2] <= w &&
	r[1] + r[3] <= h;

/**
 * Queues the clips a version's export needs (reusing any finished clip with
 * the same inputs) and starts the render Worker. Returns where each stands.
 */
export async function requestBuiltLayers(
	db: D1Database,
	media: R2Bucket,
	renderer: Renderer | null,
	input: {
		campaignId: string;
		version: Version;
		layers: LayerRequest[];
		/**
		 * "campaign" (default): the ad's layers, from the approved slot.
		 * "slot": the slot alone as the builder shows it (its draft, its own
		 * framing, its background), whatever slot the video uses.
		 */
		mode?: "campaign" | "slot";
	},
	editor: string,
): Promise<Result<LayerClip[]>> {
	const slotOnly = input.mode === "slot";
	const state = await getBuiltSlotState(db, input.campaignId, input.version);
	if (!state?.built) return fail("validation", "This game has no built slot.");
	if (!slotOnly && state.method !== "built")
		return fail("validation", "This campaign doesn't use the built slot.");
	if (!renderer) return fail("upstream", "The renderer isn't available.");
	const { results: formats } = await db
		.prepare("SELECT id, width, height FROM ad_formats")
		.all<{ id: FormatId; width: number; height: number }>();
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
	const game = {
		catalog: state.built.game.catalog,
		files: slot.built.files,
		atlases: slot.built.atlases,
	};
	// The campaign's export takes what the video shows, the approved slot;
	// the slot-only export what the builder shows, its draft.
	const spec = slotOnly ? state.built.spec : state.built.inVideo;
	const seconds = specTimeline(spec).dur;
	const now = nowIso();
	const clips: LayerClip[] = [];
	/** Finished clips' object keys, by id. */
	const stored = new Map<string, string>();
	const writes: D1PreparedStatement[] = [];
	for (const req of input.layers.slice(0, 120)) {
		const format = formats.find((f) => f.id === req.formatId);
		if (!format || !LAYER_IDS.has(req.layer)) continue;
		if (slotOnly ? req.stage !== null : req.stage === null) continue;
		if (req.layer === "bg-art" && !slotOnly) continue;
		if (
			(req.stage && !touches(req.stage, format.width, format.height)) ||
			!inside(req.crop, format.width, format.height)
		)
			continue;
		const props = {
			game,
			spec,
			seconds,
			format: slotFormatOf(req.formatId),
			// Stories reads its own placements (absent for the others, so
			// their cached clips still match).
			...(req.formatId === "stories" && { place: "stories" as const }),
			width: format.width,
			height: format.height,
			stage: req.stage,
			// The background draws only on an opaque scene.
			transparent: req.layer !== "bg-art",
			layer: req.layer,
			crop: req.crop,
		};
		// The object keys stand for the files: a replaced file makes a new clip.
		const cacheKey = await sha256(
			JSON.stringify({
				encoding: LAYER_ENCODING,
				props,
				keys: Object.values(files)
					.map((f) => f.key)
					.sort(),
			}),
		);
		const existing = await db
			.prepare(
				`SELECT id, status, error, object_key FROM built_slot_layers WHERE cache_key = ? AND status <> 'failed'
				ORDER BY created_at DESC LIMIT 1`,
			)
			.bind(cacheKey)
			.first<{
				id: string;
				status: LayerClip["status"];
				error: string | null;
				object_key: string | null;
			}>();
		let id = existing?.id;
		let status: LayerClip["status"] = existing?.status ?? "queued";
		if (!id) {
			id = newId();
			const used = new Set(
				JSON.stringify(props)
					.match(/"file:([^"]+)"/g)
					?.map((m) => m.slice(6, -1)) ?? [],
			);
			const jobSpec = {
				kind: "built-layer",
				formatId: req.formatId,
				props,
				files: Object.fromEntries(
					Object.entries(files).filter(([n]) => used.has(n)),
				),
				trim: [],
			};
			writes.push(
				db
					.prepare(
						`INSERT INTO built_slot_layers (id, campaign_id, version, format_id, layer, cache_key, spec, created_at, updated_at, updated_by)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					)
					.bind(
						id,
						input.campaignId,
						input.version,
						req.formatId,
						req.layer,
						cacheKey,
						JSON.stringify(jobSpec),
						now,
						now,
						editor,
					),
			);
			status = "queued";
		}
		clips.push({
			id,
			formatId: req.formatId,
			layer: req.layer,
			crop: req.crop,
			status,
			url: status === "done" ? `/media/built-layers/${id}` : null,
			error: null,
			digest: null,
		});
		if (status === "done" && existing?.object_key)
			stored.set(id, existing.object_key);
	}
	const found = await digests(media, [...stored.values()]);
	for (const clip of clips)
		clip.digest = found.get(stored.get(clip.id) ?? "") ?? null;
	if (writes.length) {
		await db.batch(writes);
		await renderer.start(input.campaignId);
	}
	return ok(clips);
}

/** Where the given clips stand now. */
export async function builtLayerStatus(
	db: D1Database,
	media: R2Bucket,
	campaignId: string,
	ids: string[],
): Promise<
	{
		id: string;
		status: LayerClip["status"];
		url: string | null;
		error: string | null;
		digest: string | null;
	}[]
> {
	if (ids.length === 0) return [];
	const { results } = await db
		.prepare(
			`SELECT id, status, error, object_key FROM built_slot_layers WHERE campaign_id = ? AND id IN (${ids.map(() => "?").join(", ")})`,
		)
		.bind(campaignId, ...ids.slice(0, 120))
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
		url: r.status === "done" ? `/media/built-layers/${r.id}` : null,
		error: r.error,
		digest: r.object_key ? (found.get(r.object_key) ?? null) : null,
	}));
}

/** A finished clip's stored object, for the media route. */
export async function builtLayerFile(db: D1Database, id: string) {
	return db
		.prepare(
			"SELECT campaign_id, format_id, layer, object_key, byte_size FROM built_slot_layers WHERE id = ? AND status = 'done'",
		)
		.bind(id)
		.first<{
			campaign_id: string;
			format_id: string;
			layer: string;
			object_key: string;
			byte_size: number;
		}>();
}
