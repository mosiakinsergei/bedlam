import type { PlayerRef } from "@remotion/player";
import {
	type KeyboardEvent,
	type PointerEvent,
	type RefObject,
	useEffect,
	useState,
} from "react";
import { SnapOverlay } from "#/components/snap";
import { Button } from "#/components/ui/button";
import { SLOT_FORMATS } from "#/render/built-slot/formats";
import {
	type AnyPlacement,
	type Box,
	type ElementKey,
	elementLabel,
	hitOrder,
	isChar,
	placementOf,
	resetPlacement,
	snapDragPlacement,
	withPlacement,
	withVideoPlacement,
} from "#/render/built-slot/placement";
import { shownBuiltSlot } from "#/render/built-slot/shown";
import {
	FREE_MOVE_KEY,
	GRID_PX,
	type Guide,
	gridOf,
	NEAR_PX,
	snapTargets,
} from "#/render/snap";
import { useBuiltSlot } from "./built-slot-store";

/**
 * The built slot's elements as handles on the slot builder's preview (Slot
 * Lab's, owner 2026-10-24): characters, the win title, the plaque and
 * amount, the counters, the game logo and the header characters. Drag to
 * move, the corner to resize (aspect kept), arrows to nudge one grid step
 * (Shift: ten), + and − to resize; every change is for the format on screen
 * only and becomes one history step. Drags snap to the grid, the centre
 * lines, the frame's edges and the other elements (owner, 2026-10-25),
 * unless ⌥/Alt is held.
 *
 * On the campaign's video preview (`inVideo`, owner 2026-10-26) the same
 * handles move what the video shows: each change is saved and approved at
 * once. The slot itself has no handle here: its place and size belong to the
 * video editor's slot box alone (owner, 2026-10-26).
 */
export function BuiltHandles({
	player,
	frame,
	active,
	inVideo = false,
	selected: controlled,
	onSelect,
}: {
	player: RefObject<PlayerRef | null>;
	/** Re-reads the boxes when the preview moves. */
	frame: number;
	/** In the gameplay section. */
	active: boolean;
	inVideo?: boolean;
	/** The selected part, when the page shows its settings beside the preview. */
	selected?: ElementKey | null;
	onSelect?: (key: ElementKey | null) => void;
}) {
	const store = useBuiltSlot();
	const [own, setOwn] = useState<ElementKey | null>(null);
	const selected = controlled === undefined ? own : controlled;
	const setSelected = onSelect ?? setOwn;
	const [drag, setDrag] = useState<{
		key: ElementKey;
		corner: number | null;
		from: { x: number; y: number };
		box: Box;
		start: AnyPlacement;
		rect: DOMRect;
	} | null>(null);
	const [guides, setGuides] = useState<Guide[] | null>(null);
	const [, redraw] = useState(0);
	// The scene redraws asynchronously after a spec change; read its boxes again then.
	// biome-ignore lint/correctness/useExhaustiveDependencies: frame and the spec are the triggers
	useEffect(() => {
		const id = requestAnimationFrame(() => redraw((n) => n + 1));
		return () => cancelAnimationFrame(id);
	}, [frame, store?.spec]);

	const scene = shownBuiltSlot();
	const built = store?.state?.built;
	const spec = inVideo ? built?.inVideo : store?.spec;
	if (
		!store ||
		!spec ||
		store.method !== "built" ||
		!active ||
		!scene ||
		(inVideo && built?.draftChanged)
	)
		return null;
	const { boxes, mps, frame: visible, charPlace } = scene.handles();
	const canvasFormat = scene.format;
	// Whose placements the handles change: Stories has its own.
	const format = scene.place;
	const keys = hitOrder(spec).filter((k) => boxes[k] && k !== "slot");
	const save = (next: typeof spec, summary: string) =>
		inVideo
			? store.placeInVideo(next, { kind: "place", summary })
			: store.apply(next, { kind: "place", summary });
	const [width, height] = SLOT_FORMATS[canvasFormat].size;
	const grid = gridOf(GRID_PX, width, height);

	const commit = async (
		key: ElementKey,
		next: AnyPlacement,
		how: "moved" | "resized",
	) => {
		const label = elementLabel(spec, key);
		await save(
			inVideo
				? withVideoPlacement(spec, key, next, format, charPlace)
				: withPlacement(spec, key, next, format),
			`${label} ${how} on the ${inVideo ? "video's " : ""}preview (${format}).`,
		);
	};

	const onPointerDown =
		(key: ElementKey, corner: number | null) =>
		(e: PointerEvent<HTMLElement>) => {
			if (e.button !== 0) return;
			e.preventDefault();
			e.stopPropagation();
			player.current?.pause();
			setSelected(key);
			const rect = (
				e.currentTarget.closest("[data-built-handles]") as HTMLElement
			).getBoundingClientRect();
			e.currentTarget.setPointerCapture(e.pointerId);
			setDrag({
				key,
				corner,
				from: {
					x: (e.clientX - rect.left) / rect.width,
					y: (e.clientY - rect.top) / rect.height,
				},
				box: boxes[key],
				start: placementOf(spec, key, format, charPlace),
				rect,
			});
		};
	const placementAt = (e: PointerEvent<HTMLElement>) => {
		if (!drag) return null;
		const to = {
			x: (e.clientX - drag.rect.left) / drag.rect.width,
			y: (e.clientY - drag.rect.top) / drag.rect.height,
		};
		if (
			Math.hypot(
				(to.x - drag.from.x) * drag.rect.width,
				(to.y - drag.from.y) * drag.rect.height,
			) < 3
		)
			return null;
		const snapping = !e[FREE_MOVE_KEY];
		const others = Object.entries(boxes)
			.filter(([k]) => k !== drag.key)
			.map(([, b]) => b);
		const result = snapDragPlacement({
			key: drag.key,
			spec,
			start: drag.start,
			box: drag.box,
			from: drag.from,
			to,
			corner: drag.corner,
			mps,
			frame: visible,
			canvas: { w: drag.rect.width, h: drag.rect.height },
			snap: snapping
				? {
						targets: snapTargets({ others }),
						grid,
						near: {
							x: NEAR_PX / drag.rect.width,
							y: NEAR_PX / drag.rect.height,
						},
					}
				: null,
		});
		setGuides(snapping ? result.guides : null);
		return result.placement;
	};
	const onPointerMove = (e: PointerEvent<HTMLElement>) => {
		const next = placementAt(e);
		if (drag && next)
			scene.previewSpec(withPlacement(spec, drag.key, next, format));
	};
	const onPointerUp = (e: PointerEvent<HTMLElement>) => {
		const next = placementAt(e);
		const was = drag;
		setDrag(null);
		setGuides(null);
		if (was && next)
			void commit(was.key, next, was.corner === null ? "moved" : "resized");
	};
	const onKeyDown = (key: ElementKey) => (e: KeyboardEvent<HTMLElement>) => {
		const arrows: Record<string, [number, number]> = {
			ArrowLeft: [-1, 0],
			ArrowRight: [1, 0],
			ArrowUp: [0, -1],
			ArrowDown: [0, 1],
		};
		const a = arrows[e.key];
		const grow =
			e.key === "+" || e.key === "="
				? 1.05
				: e.key === "-" || e.key === "_"
					? 1 / 1.05
					: null;
		if (e.key === "Escape") return setSelected(null);
		if (!a && !grow) return;
		e.preventDefault();
		// One grid step on the canvas, as a share of the visible frame (Shift: ten).
		const steps = e.shiftKey ? 10 : 1;
		const sx = (steps * grid.x * mps.x) / visible.w;
		const sy = (steps * grid.y * mps.y) / visible.h;
		const p = placementOf(spec, key, format, charPlace);
		const next: AnyPlacement = isChar(key)
			? "x" in p
				? a
					? { ...p, x: p.x + a[0] * sx, y: p.y + a[1] * sy }
					: { ...p, height: p.height * (grow ?? 1) }
				: p
			: "dx" in p
				? a
					? { ...p, dx: p.dx + a[0] * sx, dy: p.dy + a[1] * sy }
					: { ...p, scale: p.scale * (grow ?? 1) }
				: p;
		void commit(key, next, a ? "moved" : "resized");
	};

	const pct = (v: number) => `${v * 100}%`;
	return (
		<div
			data-built-handles
			className="pointer-events-none absolute inset-0 z-20"
		>
			{drag && guides && (
				<SnapOverlay
					guides={guides}
					grid={grid}
					widthPx={drag.rect.width}
					heightPx={drag.rect.height}
				/>
			)}
			{[...keys].reverse().map((key) => {
				const b = boxes[key];
				const on = selected === key;
				return (
					<button
						key={key}
						type="button"
						aria-label={`${elementLabel(spec, key)}: drag to move, arrows to nudge, plus and minus to resize`}
						aria-pressed={on}
						onPointerDown={onPointerDown(key, null)}
						onPointerMove={onPointerMove}
						onPointerUp={onPointerUp}
						onKeyDown={onKeyDown(key)}
						onFocus={() => setSelected(key)}
						className="pointer-events-auto absolute cursor-move rounded-sm outline-none hover:ring-1 hover:ring-white/70 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-primary"
						style={{
							left: pct(b.x0),
							top: pct(b.y0),
							width: pct(b.x1 - b.x0),
							height: pct(b.y1 - b.y0),
						}}
					>
						{on && (
							<span
								aria-hidden
								onPointerDown={onPointerDown(key, 2)}
								onPointerMove={onPointerMove}
								onPointerUp={onPointerUp}
								className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-primary bg-background"
							/>
						)}
					</button>
				);
			})}
			{selected && boxes[selected] && (
				<div className="pointer-events-auto absolute top-2 left-2 flex items-center gap-1 rounded-md bg-background/90 px-2 py-1 text-xs shadow">
					{elementLabel(spec, selected)}
					<Button
						size="sm"
						variant="ghost"
						onClick={() =>
							void save(
								resetPlacement(spec, selected, format),
								`${elementLabel(spec, selected)}: back to the automatic spot in ${format}.`,
							)
						}
					>
						Reset in this format
					</Button>
				</div>
			)}
		</div>
	);
}
