import type { Version } from "#/features/automation/formats";
import {
	builtLayerStatusFn,
	requestBuiltLayersFn,
} from "#/features/slot-studio/slot-studio.functions";
import { placeFormatOf, slotFormatOf } from "#/render/built-slot/formats";
import { BUILT_LAYERS, type BuiltLayer } from "#/render/built-slot/layers";
import type { SlotMotion } from "#/render/built-slot/scene";
import { slotStage } from "#/render/SlotAd";
import {
	type FormatId,
	FPS,
	type Rect,
	type RenderProps,
} from "#/render/types";
import type { LayerClip } from "#/server/db/built-slot-layers.server";
import { onCanvas } from "./crop";
import type { BuiltExport } from "./describe";
import { SHARED_SLOT_LAYERS, sameSlot, slotPlacement } from "./shared-slot";

/**
 * The built slot's layer clips for the package: for each format, the scene
 * is laid out offscreen exactly as the preview has it, each layer group's
 * extent over the timeline is measured (layers that never draw are left
 * out), the render container makes one ProRes 4444 clip per group cropped
 * to it, and this waits until they are ready (or gives up after a while:
 * the package then says to export again).
 *
 * Not every format renders its own (2026-10-29: one PSMM package passed
 * 2 GB): the slot's own layers render once, in the format with the largest
 * slot, and the other tall and square formats place that clip
 * (`shared-slot.ts`); and clips that come out byte for byte the same in two
 * formats (a layer the slot box doesn't move) go in the package once.
 */
const POLL_MS = 5000;

/** In an ad the slot is transparent: its own background never draws. */
const AD_LAYERS = BUILT_LAYERS.filter((l) => l.id !== "bg-art");
const WAIT_MS = 25 * 60 * 1000;

export async function prepareBuiltLayers(
	campaignId: string,
	version: Version,
	specs: Partial<Record<FormatId, RenderProps>>,
	progress: (message: string) => void,
	signal?: AbortSignal,
): Promise<Partial<Record<FormatId, BuiltExport>>> {
	const formats = (Object.entries(specs) as [FormatId, RenderProps][]).filter(
		([, p]) => p.footage.built,
	);
	if (formats.length === 0) return {};
	const { SlotScene } = await import("#/render/built-slot/scene");
	const requests: {
		formatId: FormatId;
		stage: Rect;
		layer: BuiltLayer;
		crop: Rect;
	}[] = [];
	const out: Partial<Record<FormatId, BuiltExport>> = {};
	// Per format: the canvas, each layer's crop, and (tall and square) the slot's motion.
	const measured: {
		formatId: FormatId;
		stage: Rect;
		size: [number, number];
		crops: Partial<Record<BuiltLayer, Rect>>;
		motion: SlotMotion | null;
	}[] = [];
	for (const [i, [id, props]] of formats.entries()) {
		const built = props.footage.built;
		if (!built) continue;
		progress(
			`Measuring the built slot's layers (${i + 1} of ${formats.length})…`,
		);
		const { width: W, height: H } = props.format;
		const host = document.createElement("div");
		Object.assign(host.style, {
			position: "fixed",
			left: "-100000px",
			top: "0",
			width: `${W}px`,
			height: `${H}px`,
			pointerEvents: "none",
		});
		document.body.appendChild(host);
		try {
			const scene = await SlotScene.create(host, built.game, {
				transparent: true,
			});
			try {
				scene.setFormat(slotFormatOf(id), [W, H], placeFormatOf(id));
				await scene.setSpec(built.spec);
				const stage = slotStage(props).map(Math.round) as Rect;
				scene.setSlotBox(stage);
				const boxes = scene.layerBoxes(AD_LAYERS.map((l) => l.id));
				const win = scene.winTiming();
				const seen = scene.measure() as {
					amount?: { cx: number; y1: number } | null;
				} | null;
				out[id] = {
					clips: [],
					win: win ? { count: win.count, countEnd: win.countEnd } : null,
					amountAt: seen?.amount
						? [seen.amount.cx * W, seen.amount.y1 * H]
						: null,
				};
				const crops: Partial<Record<BuiltLayer, Rect>> = {};
				for (const l of AD_LAYERS) {
					// Only the part on the canvas; a layer with nothing there is left out.
					const crop = onCanvas(boxes[l.id], W, H);
					if (crop) crops[l.id] = crop;
				}
				const frames = Math.ceil(scene.duration * FPS) + 1;
				measured.push({
					formatId: id,
					stage,
					size: [W, H],
					crops,
					motion:
						slotFormatOf(id) === "16:9"
							? null
							: scene.slotMotion(
									Array.from({ length: frames }, (_, f) => f / FPS),
								),
				});
			} finally {
				scene.destroy();
			}
		} finally {
			host.remove();
		}
	}

	// The slot's own layers: rendered in the format with the largest slot
	// (whose clip isn't cut by the frame's edge), placed in the others.
	const placed: {
		formatId: FormatId;
		layer: BuiltLayer;
		from: FormatId;
		transform: NonNullable<BuiltExport["clips"][number]["transform"]>;
	}[] = [];
	const times = (m: SlotMotion) => m.cameras.map((_, f) => f / FPS);
	for (const layer of SHARED_SLOT_LAYERS) {
		const ref = measured
			.filter((m) => {
				const c = m.crops[layer];
				return (
					m.motion &&
					c &&
					c[0] > 0 &&
					c[1] > 0 &&
					c[0] + c[2] < m.size[0] &&
					c[1] + c[3] < m.size[1]
				);
			})
			.sort(
				(a, b) =>
					(b.motion?.slot.w ?? 0) * (b.motion?.view.scale ?? 0) -
					(a.motion?.slot.w ?? 0) * (a.motion?.view.scale ?? 0),
			)[0];
		const refMotion = ref?.motion;
		const refCrop = ref?.crops[layer];
		if (!ref || !refMotion || !refCrop) continue;
		for (const m of measured) {
			if (m === ref || !m.motion || !m.crops[layer]) continue;
			if (!sameSlot(refMotion, m.motion)) continue;
			placed.push({
				formatId: m.formatId,
				layer,
				from: ref.formatId,
				transform: slotPlacement(
					refMotion,
					m.motion,
					refCrop,
					times(refMotion),
				),
			});
			delete m.crops[layer];
		}
	}
	for (const m of measured)
		for (const l of BUILT_LAYERS) {
			const crop = m.crops[l.id];
			if (crop)
				requests.push({
					formatId: m.formatId,
					stage: m.stage,
					layer: l.id,
					crop,
				});
		}

	const result = await requestBuiltLayersFn({
		data: { campaignId, version, layers: requests },
	});
	if (!result.ok) throw new Error(result.message);
	const clips = await waitForLayers(
		campaignLayerStatus(campaignId),
		result.value,
		progress,
		signal,
	);
	// Byte-identical clips (the same content, so the same digest) share one file.
	const firstUrl = new Map<string, string>();
	for (const clip of clips)
		if (
			clip.status === "done" &&
			clip.url &&
			clip.digest &&
			!firstUrl.has(clip.digest)
		)
			firstUrl.set(clip.digest, clip.url);
	const ready = clips.flatMap((clip) =>
		clip.status === "done" && clip.url
			? [
					{
						...clip,
						url: (clip.digest && firstUrl.get(clip.digest)) || clip.url,
					},
				]
			: [],
	);
	for (const clip of ready)
		out[clip.formatId]?.clips.push({
			layer: clip.layer,
			url: clip.url,
			crop: clip.crop,
		});
	for (const p of placed) {
		const source = ready.find(
			(c) => c.formatId === p.from && c.layer === p.layer,
		);
		if (source)
			out[p.formatId]?.clips.push({
				layer: p.layer,
				url: source.url,
				crop: source.crop,
				transform: p.transform,
			});
	}
	// A file more than one format uses is named without a format.
	const users = new Map<string, number>();
	for (const e of Object.values(out))
		for (const c of e?.clips ?? [])
			users.set(c.url, (users.get(c.url) ?? 0) + 1);
	for (const e of Object.values(out))
		for (const c of e?.clips ?? [])
			if ((users.get(c.url) ?? 0) > 1) c.shared = true;
	return out;
}

/**
 * Polls the render container until every clip is done or failed (or a
 * while has passed: the package then says to export again).
 */
/** Where clips stand now, by id: a campaign's, or a slot's of the Slot builder tool. */
export type LayerStatusReader = (
	ids: string[],
) => Promise<Pick<LayerClip, "id" | "status" | "url" | "error" | "digest">[]>;

export const campaignLayerStatus =
	(campaignId: string): LayerStatusReader =>
	(ids) =>
		builtLayerStatusFn({ data: { campaignId, ids } });

export async function waitForLayers(
	read: LayerStatusReader,
	clips: LayerClip[],
	progress: (message: string) => void,
	signal?: AbortSignal,
) {
	const started = Date.now();
	for (;;) {
		const waiting = clips.filter(
			(c) => c.status === "queued" || c.status === "rendering",
		);
		if (waiting.length === 0 || Date.now() - started > WAIT_MS) break;
		const done = clips.length - waiting.length;
		progress(
			`Rendering the built slot's layers: ${done} of ${clips.length} ready…`,
		);
		await new Promise((resolve, reject) => {
			const timer = setTimeout(resolve, POLL_MS);
			signal?.addEventListener("abort", () => {
				clearTimeout(timer);
				reject(new DOMException("Export cancelled", "AbortError"));
			});
		});
		const now = await read(waiting.map((c) => c.id));
		for (const s of now) {
			const clip = clips.find((c) => c.id === s.id);
			if (clip)
				Object.assign(clip, {
					status: s.status,
					url: s.url,
					error: s.error,
					digest: s.digest,
				});
		}
	}
	return clips;
}
