import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
	AbsoluteFill,
	cancelRender,
	continueRender,
	delayRender,
	useCurrentFrame,
	useVideoConfig,
} from "remotion";
import {
	placeFormatOf,
	type SlotFormat,
	type SlotPlaceFormat,
	slotFormatOf,
} from "./built-slot/formats";
import type { BuiltLayer } from "./built-slot/layers";
import type { BuiltGame, SlotScene } from "./built-slot/scene";
import type { SceneSpec } from "./built-slot/schema";
import { setShownBuiltSlot } from "./built-slot/shown";
import { FPS, type Rect, type RenderProps } from "./types";

/**
 * Scenes kept after their canvas unmounts, one per game and mode. The
 * editor's Player mounts the gameplay section each time the playhead enters
 * it; building a scene there loads the art and a new WebGL context, which
 * lagged and, once the browser dropped old contexts, left the slot empty
 * until scrubbed again. A kept scene moves into the new mount at once; an
 * idle one is destroyed after a while. Two mounts at once get two scenes.
 */
const kept = new Map<
	string,
	{
		scene: SlotScene;
		busy: boolean;
		timer: ReturnType<typeof setTimeout> | null;
	}
>();
const KEEP_MS = 3 * 60_000;

const keepKey = (game: BuiltGame, transparent: boolean) =>
	`${game.catalog.slug}|${Object.keys(game.files).length}|${transparent}`;

/** The kept scene, if idle, now in use. */
function takeKept(key: string): SlotScene | null {
	const k = kept.get(key);
	if (!k || k.busy) return null;
	if (k.timer) clearTimeout(k.timer);
	k.timer = null;
	k.busy = true;
	return k.scene;
}

/** Keeps a new scene, unless another is kept for the same game. */
function claim(key: string, scene: SlotScene) {
	if (!kept.has(key)) kept.set(key, { scene, busy: true, timer: null });
}

/** A mount is done with its scene: kept a while, or destroyed. */
function release(key: string, scene: SlotScene) {
	const k = kept.get(key);
	if (!k) kept.set(key, { scene, busy: false, timer: null });
	else if (k.scene !== scene) return scene.destroy();
	const entry = kept.get(key);
	if (!entry) return;
	entry.busy = false;
	entry.timer = setTimeout(() => {
		if (entry.busy) return;
		kept.delete(key);
		scene.destroy();
	}, KEEP_MS);
}

/**
 * A built slot drawn at the composition's own time: the scene on a canvas
 * the size of the composition. The editor's Player and the render container
 * both draw it here, so the preview is the render. Needs WebGL: the
 * container renders it with Chromium's software GL.
 */
export function BuiltSlotCanvas({
	game,
	spec,
	format,
	place = format,
	width,
	height,
	stage,
	transparent,
	layer = null,
}: {
	game: BuiltGame;
	spec: SceneSpec;
	format: SlotFormat;
	/** Whose placements it shows (Stories has its own); the format's when absent. */
	place?: SlotPlaceFormat;
	width: number;
	height: number;
	/** Fit the reels into this box (canvas pixels); null: the spec's own placement. */
	stage: Rect | null;
	/** A layer over an ad: no background art, colour or dim. */
	transparent: boolean;
	/** One layer group alone (the After Effects export); null: everything. */
	layer?: BuiltLayer | null;
}) {
	const frame = useCurrentFrame();
	const { fps } = useVideoConfig();
	const host = useRef<HTMLDivElement>(null);
	const [scene, setScene] = useState<SlotScene | null>(null);

	// The game's art loads once; specs, formats and the slot box change without a reload.
	useEffect(() => {
		const el = host.current;
		if (!el) return;
		const key = keepKey(game, transparent);
		const reused = takeKept(key);
		if (reused) {
			reused.attach(el);
			setScene(reused);
			return () => {
				setShownBuiltSlot(null, reused);
				setScene(null);
				release(key, reused);
			};
		}
		const handle = delayRender("Loading the built slot");
		let made: SlotScene | null = null;
		let cancelled = false;
		// PixiJS loads only where a built slot is shown.
		import("./built-slot/scene")
			.then(({ SlotScene }) => SlotScene.create(el, game, { transparent }))
			.then((s) => {
				made = s;
				if (cancelled) release(key, s);
				else {
					claim(key, s);
					setScene(s);
				}
				continueRender(handle);
			})
			.catch((error) => cancelRender(error));
		return () => {
			cancelled = true;
			if (made) {
				setShownBuiltSlot(null, made);
				release(key, made);
			}
			setScene(null);
		};
	}, [game, transparent]);

	const [ready, setReady] = useState<string | null>(null);
	// The slot box moves without laying the slot out again: a drag sends a
	// new box many times a second, and the layouts, finishing out of order,
	// left the reels where an earlier box was (owner, 2026-10-26).
	const box = JSON.stringify(stage);
	const stageRef = useRef(stage);
	stageRef.current = stage;
	const key = JSON.stringify([spec, format, place, width, height, layer]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: key holds the spec, format, size and layer by value
	useEffect(() => {
		if (!scene) return;
		let current = true;
		const handle = delayRender("Laying out the built slot");
		scene.setFormat(format, [width, height], place);
		scene
			.setSpec(spec)
			.then(() => {
				if (current) {
					scene.setSlotBox(stageRef.current);
					scene.setLayer(layer);
					setShownBuiltSlot(scene);
					setReady(key);
				}
				continueRender(handle);
			})
			.catch((error) => cancelRender(error));
		return () => {
			current = false;
		};
	}, [scene, key]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: box holds the slot box by value
	useLayoutEffect(() => {
		if (scene && ready === key) scene.setSlotBox(stageRef.current);
	}, [scene, ready, key, box]);

	// Every frame is drawn from its time alone.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a moved box draws again
	useLayoutEffect(() => {
		if (scene && ready === key) scene.draw(frame / fps);
	}, [scene, ready, key, box, frame, fps]);

	return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}

/** The gameplay section's built slot: a transparent layer, its reels in the slot box. */
export function BuiltSlotLayer({
	props,
	built,
	stage,
}: {
	props: RenderProps;
	built: NonNullable<RenderProps["footage"]["built"]>;
	stage: Rect;
}) {
	const { width, height, id } = props.format;
	return (
		<BuiltSlotCanvas
			game={built.game}
			spec={built.spec}
			format={slotFormatOf(id)}
			place={placeFormatOf(id)}
			width={width}
			height={height}
			stage={stage}
			transparent
		/>
	);
}

export type BuiltSlotProps = {
	game: BuiltGame;
	spec: SceneSpec;
	seconds: number;
	format: SlotFormat;
	/** Whose placements it shows (Stories has its own). */
	place?: SlotPlaceFormat;
	width: number;
	height: number;
	stage: Rect | null;
	transparent: boolean;
	layer?: BuiltLayer | null;
	/**
	 * Show only this part of the canvas ([x, y, width, height], canvas pixels):
	 * the composition is the crop's size (an After Effects layer clip).
	 */
	crop?: Rect | null;
};

/**
 * The built slot on its own (composition "BuiltSlot"): the scene as Slot
 * Lab showed it, for checks and for the After Effects export's sequences.
 */
export function BuiltSlot({ crop, ...props }: BuiltSlotProps) {
	return (
		<AbsoluteFill style={{ overflow: "hidden" }}>
			<div
				style={{
					position: "absolute",
					left: -(crop?.[0] ?? 0),
					top: -(crop?.[1] ?? 0),
					width: props.width,
					height: props.height,
				}}
			>
				<BuiltSlotCanvas {...props} />
			</div>
		</AbsoluteFill>
	);
}

export const builtSlotFrames = (props: BuiltSlotProps) =>
	Math.max(1, Math.round(props.seconds * FPS));
