import { useEffect, useState } from "react";
import type { Guide, Point } from "#/render/snap";

/** The modifier key's name for this platform. */
const freeKey = () =>
	typeof navigator !== "undefined" && /Mac|iP(hone|ad)/.test(navigator.platform)
		? "⌥ Option"
		: "Alt";

/**
 * Drags always snap (owner, 2026-10-26: no switch); holding this key moves
 * freely for one drag. Its name for this platform, for hints.
 */
export function useFreeMoveKey() {
	const [key, setKey] = useState("Alt");
	useEffect(() => setKey(freeKey()), []);
	return key;
}

/**
 * While a drag snaps: the grid (thinned so its lines stay at least 12 px
 * apart on screen) and the lines the element snapped to.
 */
export function SnapOverlay({
	guides,
	grid,
	widthPx,
	heightPx,
}: {
	guides: Guide[];
	/** The grid's step in shares of the canvas; null: no grid shown. */
	grid: Point | null;
	widthPx: number;
	heightPx: number;
}) {
	const every = (step: number, px: number) =>
		step * Math.max(1, Math.ceil(12 / Math.max(0.01, step * px)));
	const gx = grid ? every(grid.x, widthPx) : 0;
	const gy = grid ? every(grid.y, heightPx) : 0;
	return (
		<div aria-hidden className="pointer-events-none absolute inset-0 z-30">
			{grid && (
				<div
					className="absolute inset-0 opacity-25"
					style={{
						backgroundImage:
							"linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)",
						backgroundSize: `${gx * 100}% ${gy * 100}%`,
					}}
				/>
			)}
			{guides.map((g) =>
				g.axis === "x" ? (
					<div
						key={`x${g.at}`}
						className="absolute inset-y-0 w-px bg-fuchsia-400"
						style={{ left: `${g.at * 100}%` }}
					/>
				) : (
					<div
						key={`y${g.at}`}
						className="absolute inset-x-0 h-px bg-fuchsia-400"
						style={{ top: `${g.at * 100}%` }}
					/>
				),
			)}
		</div>
	);
}
