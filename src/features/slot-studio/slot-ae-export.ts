import type { Version } from "#/features/automation/formats";
import {
	campaignLayerStatus,
	type LayerStatusReader,
	waitForLayers,
} from "#/features/campaigns/ae-export/built-layers";
import { onCanvas } from "#/features/campaigns/ae-export/crop";
import {
	JSX_NAME,
	layerName,
	nameField,
} from "#/features/campaigns/ae-export/naming";
import {
	type ExportProgress,
	savePackage,
} from "#/features/campaigns/ae-export/package";
import type {
	AeComp,
	AeFile,
	AeLayer,
	AePackage,
} from "#/features/campaigns/ae-export/types";
import { specTimeline } from "#/render/built-slot";
import {
	SLOT_FORMATS,
	SLOT_RENDER_FORMAT,
	type SlotFormat,
} from "#/render/built-slot/formats";
import { BUILT_LAYERS, type BuiltLayer } from "#/render/built-slot/layers";
import type { BuiltGame } from "#/render/built-slot/scene";
import type { SceneSpec } from "#/render/built-slot/schema";
import { FPS, type Rect } from "#/render/types";
import type { SlotSource } from "./built-slot-store";
import {
	requestSlotBuildLayersFn,
	slotBuildRenderStatusFn,
} from "./slot-builds.functions";
import { requestBuiltLayersFn } from "./slot-studio.functions";

/**
 * The slot alone as an After Effects package (owner, 2026-11-09: "only the
 * slot exportable to After Effects as well, in addition to the entire
 * project"): the builder's draft in the format it shows, without the ad
 * around it. Each layer group (background, characters, reels, win, effects)
 * is a ProRes 4444 clip the render container makes, cropped to where it
 * draws, stacked in one comp at its place, so the slot can be re-timed,
 * restyled or dropped into another project.
 */

export async function exportSlotAePackage(input: {
	/** A campaign's slot, or one of the Slot builder tool's own. */
	source: SlotSource;
	gameName: string;
	format: SlotFormat;
	game: BuiltGame;
	/** The saved draft: what the render container renders. */
	spec: SceneSpec;
	progress: ExportProgress;
	signal?: AbortSignal;
}) {
	const { source, format, game, spec, progress, signal } = input;
	const [W, H] = SLOT_FORMATS[format].size;
	const seconds = specTimeline(spec).dur;

	progress("Measuring the slot's layers…", 0);
	const crops = await measureCrops(game, spec, format, [W, H]);
	const api =
		source.buildId === undefined
			? campaignLayers(source.campaignId, source.version)
			: buildLayers(source.buildId);
	const result = await api.request(
		format,
		(Object.entries(crops) as [BuiltLayer, Rect][]).map(([layer, crop]) => ({
			layer,
			crop,
		})),
	);
	if (!result.ok) throw new Error(result.message);
	const clips = await waitForLayers(
		api.status,
		result.value,
		(message) => progress(message, 0.05),
		signal,
	);
	const ready = clips.filter((c) => c.status === "done" && c.url);
	if (ready.length === 0)
		throw new Error(
			clips.some((c) => c.status === "failed")
				? "The slot's layers couldn't be rendered."
				: "The slot's layers are still rendering. Export again in a few minutes.",
		);

	const at = new Date();
	const two = (n: number) => String(n).padStart(2, "0");
	const name = [
		nameField(input.gameName),
		"Slot",
		format.replace(":", "x"),
		`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`,
		`${two(at.getHours())}-${two(at.getMinutes())}`,
	].join("_");

	const order = new Map(BUILT_LAYERS.map((l, i) => [l.id, i]));
	const files: AeFile[] = [];
	const layers: AeLayer[] = [...ready]
		.sort((a, b) => (order.get(a.layer) ?? 0) - (order.get(b.layer) ?? 0))
		.map((clip) => {
			const info = BUILT_LAYERS.find((l) => l.id === clip.layer);
			const part = info?.part ?? clip.layer;
			const [x, y, w, h] = clip.crop;
			const id = `slot-${clip.layer}`;
			files.push({
				id,
				path: `Sources/Footage/Slot_${info?.group ?? "SLOT"}_${nameField(part).replace(/-/g, "_")}.mov`,
				source: { kind: "url", url: clip.url as string },
				importable: true,
				width: w,
				height: h,
			});
			return {
				type: "footage",
				name: layerName(info?.group ?? "SLOT", part),
				file: id,
				start: 0,
				from: 0,
				to: seconds,
				transform: {
					anchor: [w / 2, h / 2],
					position: [x + w / 2, y + h / 2],
				},
			};
		});
	const comp: AeComp = {
		id: "slot",
		name: `Slot ${format} ${W}x${H}`,
		folder: "Resizes",
		width: W,
		height: H,
		duration: seconds,
		layers,
		comment:
			"The built slot alone, as Bedlam's slot builder shows it: each part is its own layer.",
	};
	const missing = clips
		.filter((c) => !(c.status === "done" && c.url))
		.map((c) => BUILT_LAYERS.find((l) => l.id === c.layer)?.part ?? c.layer);
	const notes = [
		source.buildId
			? "Only the slot is in this package: there is no ad around it (hook, copy, offer, logos, disclaimer)."
			: "The ad around the slot (hook, copy, offer, logos, disclaimer) is not in this package; Export to After Effects on the campaign has the whole video.",
		...(missing.length
			? [
					`Not rendered in time, so left out: ${missing.join(", ")}. Export again in a few minutes.`,
				]
			: []),
	];
	const pkg: AePackage = {
		name,
		fps: FPS,
		files,
		comps: [comp],
		open: comp.id,
		formats: [SLOT_RENDER_FORMAT[format]],
		fonts: [],
		notes,
	};
	const { bytes, skipped } = await savePackage(
		pkg,
		slotReadme(pkg, comp),
		progress,
		signal,
	);
	return { name, bytes, skipped, missing };
}

type Wanted = { layer: BuiltLayer; crop: Rect }[];

/** A campaign's slot: its draft, rendered through the campaign's queue. */
const campaignLayers = (campaignId: string, version: Version) => ({
	request: (format: SlotFormat, layers: Wanted) =>
		requestBuiltLayersFn({
			data: {
				campaignId,
				version,
				mode: "slot",
				layers: layers.map((l) => ({
					...l,
					formatId: SLOT_RENDER_FORMAT[format],
					stage: null,
				})),
			},
		}),
	status: campaignLayerStatus(campaignId),
});

/** A slot of the Slot builder tool, rendered through its own queue. */
const buildLayers = (id: string) => ({
	request: (format: SlotFormat, layers: Wanted) =>
		requestSlotBuildLayersFn({ data: { id, format, layers } }),
	status: ((ids) =>
		slotBuildRenderStatusFn({ data: { id, ids } })) satisfies LayerStatusReader,
});

/**
 * Where each layer group draws over the timeline: the slot's own framing (no
 * ad slot box), measured on an offscreen scene exactly as the render
 * container draws it. The background fills the frame.
 */
async function measureCrops(
	game: BuiltGame,
	spec: SceneSpec,
	format: SlotFormat,
	[W, H]: readonly [number, number],
) {
	const { SlotScene } = await import("#/render/built-slot/scene");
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
	const crops: Partial<Record<BuiltLayer, Rect>> = { "bg-art": [0, 0, W, H] };
	try {
		const scene = await SlotScene.create(host, game, { transparent: true });
		try {
			scene.setFormat(format, [W, H]);
			await scene.setSpec(spec);
			scene.setSlotBox(null);
			const ids = BUILT_LAYERS.map((l) => l.id).filter((id) => id !== "bg-art");
			const boxes = scene.layerBoxes(ids);
			for (const id of ids) {
				const crop = onCanvas(boxes[id], W, H);
				if (crop) crops[id] = crop;
			}
		} finally {
			scene.destroy();
		}
	} finally {
		host.remove();
	}
	return crops;
}

function slotReadme(pkg: AePackage, comp: AeComp) {
	return [
		pkg.name,
		"",
		"The built slot alone, from Bedlam's slot builder: the same art, timing",
		"and animation as its preview, without the ad around it.",
		"",
		"Open it",
		`1. Unzip this folder anywhere. In After Effects choose File > Scripts >`,
		`   Run Script File... and pick "${JSX_NAME}" in this folder.`,
		`2. The script builds the project and opens "${comp.name}"`,
		`   (${Math.round(comp.duration * pkg.fps)} frames at ${pkg.fps} fps).`,
		"",
		"Layers",
		"Each part of the slot is its own ProRes 4444 clip with transparency,",
		"cropped to where it draws and placed where Bedlam draws it, bottom to",
		"top: BG (background and ambient particles), FX, CHAR (characters at",
		"each depth), SLOT (reels and symbols, win highlight, game UI), LOGO",
		"and WIN (backdrop, title, plaque, amount). Switch BG Background off",
		"to put the slot over your own background.",
		"",
		"Not included",
		...pkg.notes.map((n) => `- ${n}`),
		"",
	].join("\r\n");
}
