import { Player, type PlayerRef } from "@remotion/player";
import {
	type ComponentType,
	type KeyboardEvent,
	type PointerEvent,
	type RefObject,
	useEffect,
	useRef,
	useState,
} from "react";
import { AbsoluteFill } from "remotion";
import { SnapOverlay } from "#/components/snap";
import { cn } from "#/lib/utils";
import { ResizeVideo, type ResizeVideoProps } from "#/render/ResizeVideo";
import { StaticAd } from "#/render/StaticAd";
import {
	type Box,
	boxOfRect,
	FREE_MOVE_KEY,
	GRID_PX,
	type Guide,
	gridOf,
	NEAR_PX,
	type SnapRules,
	snapMove,
	snapResize,
	snapTargets,
} from "#/render/snap";
import { PLAYER_AUDIO_TAGS } from "#/render/sound";
import {
	artPlacement,
	artWindow,
	type StaticProps,
	type StaticTweaks,
	staticLayoutOf,
} from "#/render/static";

/** A stand-in offer: the copy box's shape depends only on there being one. */
const EMPTY_OFFER_BOX = {} as NonNullable<StaticProps["offer"]>;

import type { Rect } from "#/render/types";
import { ZoneOverlay } from "#/render/zone-overlay";

export type CanvasElement = "logo" | "gameLogo" | "copy" | "art" | "win";
/** The elements a person sizes with the corners (the art has its slider). */
export type Sized = Exclude<CanvasElement, "art">;

type PreviewProps = StaticProps & { showSafe: boolean };

/** The ad with the format's safe zones drawn over it, for the editor only. */
function PreviewAd({ showSafe, ...props }: PreviewProps) {
	return (
		<AbsoluteFill>
			<StaticAd {...props} />
			{showSafe && <ZoneOverlay format={props.format} outlineSafe />}
		</AbsoluteFill>
	);
}

/** The Resizer's video ad, playing, with the safe zones over it. */
function PreviewVideo({
	showSafe,
	...props
}: ResizeVideoProps & { showSafe: boolean }) {
	return (
		<AbsoluteFill>
			<ResizeVideo {...props} />
			{showSafe && <ZoneOverlay format={props.format} outlineSafe />}
		</AbsoluteFill>
	);
}

/** A video ad: its length and the player the page's timeline drives. */
export interface CanvasVideo {
	durationInFrames: number;
	playerRef: RefObject<PlayerRef | null>;
	/**
	 * Another composition to play under the handles, with its props (a
	 * video in acts). Without it the Resizer's video plays.
	 */
	player?: {
		// biome-ignore lint/suspicious/noExplicitAny: each composition has its own props.
		component: ComponentType<any>;
		inputProps: Record<string, unknown>;
	};
}

const LABELS: Record<CanvasElement, string> = {
	logo: "Brand logo",
	gameLogo: "Game logo",
	copy: "Copy",
	art: "Art",
	win: "Win amount",
};

/**
 * The live ad, drawn by the same template the renderer uses, with handles
 * over the brand logo, the game logo, the copy, the win and the art, as in
 * the video working area: click to select, drag to move, pull a corner or
 * press + and - to size, arrows to nudge. Drags snap to the grid, the
 * centre lines, the safe zones and the other elements (⌥/Alt frees one).
 * Moves are reported as shares of the canvas, the art's as shares of its
 * room to move; sizes as a ratio of the size when the pull began.
 */
export default function StaticCanvas({
	props,
	showSafe,
	selected,
	onSelect,
	onDragStart,
	onDrag,
	onNudge,
	onResizeStart,
	onResize,
	onResizeKey,
	onEditCopy,
	video,
	copyAt,
	gameLogoAt,
}: {
	/** A video's props carry its length and the copy's timing too. */
	props: StaticProps & Partial<Pick<ResizeVideoProps, "video" | "copyTiming">>;
	showSafe: boolean;
	selected: CanvasElement | null;
	onSelect: (element: CanvasElement | null) => void;
	/** Returns the element's offset when the drag began. */
	onDragStart: (element: CanvasElement) => [number, number];
	/** The whole drag so far (already snapped, except the art's). */
	onDrag: (element: CanvasElement, totalX: number, totalY: number) => void;
	/** Arrow keys, by one grid step (Shift: ten). */
	onNudge: (element: CanvasElement, dx: number, dy: number) => void;
	onResizeStart: (element: Sized) => void;
	/** A corner pull: the size as a multiple of the size when it began. */
	onResize: (element: Sized, ratio: number) => void;
	/** + (grow) or - from the keyboard; `big` with Shift. */
	onResizeKey: (element: CanvasElement, grow: boolean, big: boolean) => void;
	/** Double click or Enter on the copy: type it. */
	onEditCopy: () => void;
	/** The Resizer's videos: the design plays, driven from outside. */
	video?: CanvasVideo;
	/**
	 * Where the game logo is drawn when the composition places it itself
	 * (the closing of a video in acts): its handle sits there. Null hides
	 * the handle, as while the logo isn't on screen.
	 */
	gameLogoAt?: Rect | null;
	/**
	 * The Resizer's text blocks: the copy handle is the selected block's,
	 * at its own place, shown even before its words are typed.
	 */
	copyAt?: {
		tweaks: Pick<StaticTweaks, "textX" | "textY" | "textSize">;
		offer: boolean;
	} | null;
}) {
	const { width, height } = props.format;
	const frame = useRef<HTMLDivElement>(null);
	const [scale, setScale] = useState(0);
	useEffect(() => {
		const node = frame.current;
		if (!node) return;
		const observer = new ResizeObserver(([entry]) =>
			setScale(entry.contentRect.width / width),
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [width]);

	const layout = staticLayoutOf(props);
	// Beside a panel the art's room is the side the panel leaves.
	const artRoom = artWindow(props.format, props.panel);
	const art = artPlacement(props.art, props.format, props.tweaks, artRoom);
	// The art moves by a share of its room (overflow, or free space when it
	// is smaller than the canvas); without room it can't move.
	const slack: [number, number] = [
		Math.abs(art[2] - artRoom[2]),
		Math.abs(art[3] - artRoom[3]),
	];
	const copyShown =
		Boolean(copyAt) ||
		Boolean(props.offer) ||
		props.copy.some((line) => line.trim());
	const copyRect = copyAt
		? staticLayoutOf({
				format: props.format,
				tweaks: { ...props.tweaks, ...copyAt.tweaks },
				// Only whether it is the offer shapes the box.
				offer: copyAt.offer ? (props.offer ?? EMPTY_OFFER_BOX) : null,
				panel: props.panel,
			}).copy
		: layout.copy;
	const rects: Partial<Record<Sized, Rect>> = {
		// OSMM Stories carry no brand logo.
		...(props.format.brandLogo === false ? {} : { logo: layout.logo }),
		...(gameLogoAt
			? { gameLogo: gameLogoAt }
			: props.gameLogo && gameLogoAt === undefined
				? { gameLogo: layout.gameLogo }
				: {}),
		...(copyShown ? { copy: copyRect } : {}),
		...(props.win ? { win: layout.win } : {}),
	};
	const shownSelected =
		selected && selected !== "art" && rects[selected] ? selected : null;

	const [guides, setGuides] = useState<Guide[] | null>(null);
	const grid = gridOf(GRID_PX, width, height);
	const rulesFor = (element: CanvasElement, home: Box | null): SnapRules => ({
		targets: snapTargets({
			safe: props.format.safe.map((r) => boxOfRect(r, width, height)),
			others: [
				...(Object.entries(rects) as [Sized, Rect][])
					.filter(([k]) => k !== element)
					.map(([, r]) => boxOfRect(r, width, height)),
				...(home ? [home] : []),
			],
		}),
		grid,
		near: { x: NEAR_PX / (scale * width), y: NEAR_PX / (scale * height) },
	});

	/**
	 * A move of a box kept inside the canvas: any element goes up to each
	 * edge, and one already past an edge is never pulled further out.
	 */
	const inFrame = (box: Box, x: number, y: number): [number, number] => [
		Math.min(Math.max(0, 1 - box.x1), Math.max(Math.min(0, -box.x0), x)),
		Math.min(Math.max(0, 1 - box.y1), Math.max(Math.min(0, -box.y0), y)),
	];

	const drag = useRef<{
		element: CanvasElement;
		x: number;
		y: number;
		box: Box | null;
		rules: SnapRules | null;
		/** The art's room to move when the drag began, so shares stay steady. */
		room: [number, number];
	} | null>(null);
	const down = (element: CanvasElement) => (e: PointerEvent<HTMLElement>) => {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		onSelect(element);
		e.currentTarget.focus({ preventScroll: true });
		e.currentTarget.setPointerCapture(e.pointerId);
		const [ox, oy] = onDragStart(element);
		const r = element === "art" ? null : rects[element];
		const box = r ? boxOfRect(r, width, height) : null;
		// Where the template puts it (offset 0) is a place to snap back to.
		const home = box && {
			x0: box.x0 - ox,
			y0: box.y0 - oy,
			x1: box.x1 - ox,
			y1: box.y1 - oy,
		};
		drag.current = {
			element,
			x: e.clientX,
			y: e.clientY,
			box,
			rules: box ? rulesFor(element, home) : null,
			room: [...slack],
		};
	};
	const move = (e: PointerEvent<HTMLElement>) => {
		const d = drag.current;
		if (!d || !scale) return;
		const dx = (e.clientX - d.x) / scale;
		const dy = (e.clientY - d.y) / scale;
		if (d.element === "art") {
			const [rx, ry] = d.room;
			return onDrag("art", rx > 1 ? dx / rx : 0, ry > 1 ? dy / ry : 0);
		}
		const total = { x: dx / width, y: dy / height };
		if (!e[FREE_MOVE_KEY] && d.box && d.rules) {
			const s = snapMove(d.box, total, d.rules);
			setGuides(s.guides);
			return onDrag(d.element, ...inFrame(d.box, s.x, s.y));
		}
		setGuides(null);
		const [x, y] = d.box
			? inFrame(d.box, total.x, total.y)
			: [total.x, total.y];
		onDrag(d.element, x, y);
	};
	const up = () => {
		drag.current = null;
		setGuides(null);
	};

	// A corner of the selected element's frame sizes it about its anchor
	// (its centre; the game logo's bottom edge, which stays above the copy),
	// keeping its shape, by how far the pointer is from that anchor.
	const anchorOf = (element: Sized, [x, y, w, h]: Rect): [number, number] =>
		element === "gameLogo" ? [x + w / 2, y + h] : [x + w / 2, y + h / 2];
	const sizing = useRef<{
		element: Sized;
		rect: Rect;
		from: [number, number];
		rules: SnapRules;
	} | null>(null);
	const toCanvas = (e: PointerEvent<HTMLElement>): [number, number] => {
		const box = frame.current?.getBoundingClientRect();
		return box && scale
			? [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale]
			: [0, 0];
	};
	const cornerDown = (element: Sized) => (e: PointerEvent<HTMLElement>) => {
		const rect = rects[element];
		if (sizing.current || drag.current || !rect) return;
		e.preventDefault();
		e.stopPropagation();
		e.currentTarget.setPointerCapture(e.pointerId);
		sizing.current = {
			element,
			rect,
			from: toCanvas(e),
			rules: rulesFor(element, null),
		};
		onResizeStart(element);
	};
	const cornerMove = (e: PointerEvent<HTMLElement>) => {
		const s = sizing.current;
		if (!s) return;
		const to = toCanvas(e);
		const [bx, by, bw, bh] = s.rect;
		const [ax, ay] = anchorOf(s.element, s.rect);
		const d0 = Math.hypot(s.from[0] - ax, s.from[1] - ay);
		if (d0 < 1) return;
		const ratio = Math.hypot(to[0] - ax, to[1] - ay) / d0;
		if (e[FREE_MOVE_KEY]) {
			setGuides(null);
			return onResize(s.element, ratio);
		}
		// The frame's corner nearest the pull moves away from the anchor.
		const cx = bx + bw / 2;
		const cy = by + bh / 2;
		const snapped = snapResize({
			fixed: { x: ax / width, y: ay / height },
			corner: {
				x: (s.from[0] < cx ? bx : bx + bw) / width,
				y: (s.from[1] < cy ? by : by + bh) / height,
			},
			ratio,
			rules: s.rules,
		});
		setGuides(snapped.guides);
		onResize(s.element, snapped.ratio);
	};
	const cornerUp = () => {
		sizing.current = null;
		setGuides(null);
	};

	const keys = (element: CanvasElement) => (e: KeyboardEvent<HTMLElement>) => {
		if (e.key === "Escape") return onSelect(null);
		if (element === "copy" && e.key === "Enter") {
			e.preventDefault();
			return onEditCopy();
		}
		if (["+", "=", "-", "_"].includes(e.key)) {
			e.preventDefault();
			onResizeKey(element, e.key === "+" || e.key === "=", e.shiftKey);
			return;
		}
		const steps = e.shiftKey ? 10 : 1;
		// The art moves by shares of its room: a twentieth a step.
		const sx = element === "art" ? steps * 0.05 : steps * grid.x;
		const sy = element === "art" ? steps * 0.05 : steps * grid.y;
		const d: Record<string, [number, number]> = {
			ArrowLeft: [-sx, 0],
			ArrowRight: [sx, 0],
			ArrowUp: [0, -sy],
			ArrowDown: [0, sy],
		};
		const delta = d[e.key];
		if (!delta) return;
		e.preventDefault();
		const r = element === "art" ? undefined : rects[element];
		const [nx, ny] = r
			? inFrame(boxOfRect(r, width, height), delta[0], delta[1])
			: delta;
		onNudge(element, nx, ny);
	};

	const handle = (element: CanvasElement, rect: Rect | null) => (
		<button
			key={element}
			type="button"
			aria-label={`${LABELS[element]}: drag or use the arrow keys to move, ${element === "art" ? "" : "drag a corner or "}press + and - to size${element === "copy" ? ", Enter to type" : ""}`}
			aria-pressed={selected === element}
			onPointerDown={down(element)}
			onPointerMove={move}
			onPointerUp={up}
			onPointerCancel={up}
			onDoubleClick={element === "copy" ? onEditCopy : undefined}
			onKeyDown={keys(element)}
			onFocus={() => onSelect(element)}
			className={cn(
				"absolute touch-none rounded-sm outline-none",
				element === "art"
					? "inset-0 cursor-grab focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset active:cursor-grabbing"
					: "cursor-move hover:ring-1 hover:ring-white/70 focus-visible:ring-2 focus-visible:ring-ring",
				selected === element &&
					(element === "art"
						? "ring-2 ring-white/60 ring-inset"
						: "ring-2 ring-white/90"),
			)}
			style={
				rect
					? {
							left: rect[0] * scale,
							top: rect[1] * scale,
							width: rect[2] * scale,
							height: rect[3] * scale,
						}
					: undefined
			}
		/>
	);

	return (
		<div
			ref={frame}
			className="relative mx-auto w-full overflow-hidden rounded-md shadow-sm"
			style={{
				aspectRatio: `${width} / ${height}`,
				maxHeight: "72vh",
				maxWidth: `calc(72vh * ${width / height})`,
			}}
		>
			{video?.player ? (
				<Player
					key={props.format.id}
					ref={video.playerRef}
					component={video.player.component}
					inputProps={{ ...video.player.inputProps, showSafe }}
					numberOfSharedAudioTags={PLAYER_AUDIO_TAGS}
					durationInFrames={video.durationInFrames}
					fps={30}
					compositionWidth={width}
					compositionHeight={height}
					controls={false}
					loop
					clickToPlay={false}
					doubleClickToFullscreen={false}
					spaceKeyToPlayOrPause={false}
					style={{ width: "100%", height: "100%" }}
				/>
			) : video && props.video ? (
				<Player
					key={props.format.id}
					ref={video.playerRef}
					component={PreviewVideo}
					inputProps={{
						...props,
						video: props.video,
						showSafe,
					}}
					durationInFrames={video.durationInFrames}
					fps={30}
					compositionWidth={width}
					compositionHeight={height}
					controls={false}
					loop
					clickToPlay={false}
					doubleClickToFullscreen={false}
					spaceKeyToPlayOrPause={false}
					style={{ width: "100%", height: "100%" }}
				/>
			) : (
				<Player
					// A new format is a new composition size.
					key={props.format.id}
					component={PreviewAd}
					inputProps={{ ...props, showSafe }}
					durationInFrames={1}
					fps={30}
					compositionWidth={width}
					compositionHeight={height}
					controls={false}
					clickToPlay={false}
					doubleClickToFullscreen={false}
					spaceKeyToPlayOrPause={false}
					style={{ width: "100%", height: "100%" }}
				/>
			)}
			{scale > 0 && (
				<div className="absolute inset-0">
					{handle("art", null)}
					{(Object.entries(rects) as [Sized, Rect][]).map(([element, rect]) =>
						handle(element, rect),
					)}
					{guides && (
						<SnapOverlay
							guides={guides}
							grid={grid}
							widthPx={scale * width}
							heightPx={scale * height}
						/>
					)}
					{shownSelected && (
						<div className="pointer-events-none absolute inset-0 z-30">
							<Corners
								rect={rects[shownSelected] as Rect}
								scale={scale}
								onPointerDown={cornerDown(shownSelected)}
								onPointerMove={cornerMove}
								onPointerUp={cornerUp}
							/>
						</div>
					)}
				</div>
			)}
		</div>
	);
}

/**
 * The four corner grips of the selected element's frame, each a 24px touch
 * target around a small square (the keyboard does the same with + and -).
 */
function Corners({
	rect,
	scale,
	onPointerDown,
	onPointerMove,
	onPointerUp,
}: {
	rect: Rect;
	scale: number;
	onPointerDown: (e: PointerEvent<HTMLElement>) => void;
	onPointerMove: (e: PointerEvent<HTMLElement>) => void;
	onPointerUp: () => void;
}) {
	const [x, y, w, h] = rect.map((v) => v * scale);
	const corners = [
		{ id: "nw", left: x, top: y, cursor: "cursor-nwse-resize" },
		{ id: "ne", left: x + w, top: y, cursor: "cursor-nesw-resize" },
		{ id: "sw", left: x, top: y + h, cursor: "cursor-nesw-resize" },
		{ id: "se", left: x + w, top: y + h, cursor: "cursor-nwse-resize" },
	];
	return corners.map((c) => (
		<div
			key={c.id}
			aria-hidden
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
			className={cn(
				"pointer-events-auto absolute z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center",
				c.cursor,
			)}
			style={{ left: c.left, top: c.top }}
		>
			<span className="size-2.5 rounded-[2px] border border-black/50 bg-white shadow-sm" />
		</div>
	));
}
