import { useRef } from "react";
import {
	STATIC_TWEAKS,
	type StaticTweakKey,
	staticTweaksOf,
} from "#/render/static";
import type { FormatId } from "#/render/types";
import { type StaticSettings, staticTweaksFor } from "./static";
import type { CanvasElement, Sized } from "./static-canvas";

/**
 * Moving and sizing the elements of a static ad on its canvas, shared by
 * the campaign's static editor and the Resizer.
 */

/** Where each element moves, as a share of the canvas (the art: of its room). */
export const MOVES: Record<CanvasElement, [StaticTweakKey, StaticTweakKey]> = {
	logo: ["logoX", "logoY"],
	gameLogo: ["gameLogoX", "gameLogoY"],
	copy: ["textX", "textY"],
	win: ["winX", "winY"],
	art: ["artX", "artY"],
};
/** What a corner pull (or + and -) sizes. */
export const SIZES: Record<CanvasElement, StaticTweakKey> = {
	logo: "logoSize",
	gameLogo: "gameLogoSize",
	copy: "textSize",
	win: "winSize",
	art: "artScale",
};
/** Places and sizes: each format's own, set on its preview. */
export const PLACE_KEYS = new Set<StaticTweakKey>([
	...Object.values(MOVES).flat(),
	...Object.values(SIZES),
]);
/** The rest of each element's settings, shown while it is selected. */
export const OWN_KEYS: Record<CanvasElement, StaticTweakKey[]> = {
	logo: ["logoShadowOpacity"],
	gameLogo: ["gameLogoShadowOpacity"],
	copy: ["copyShadowOpacity"],
	win: [],
	art: ["artScale"],
};
/** Shorter names inside the selection card. */
export const OWN_LABELS: Partial<Record<StaticTweakKey, string>> = {
	logoShadowOpacity: "Shadow",
	gameLogoShadowOpacity: "Shadow",
	copyShadowOpacity: "Shadow",
	artScale: "Size",
};
/** The art covers the canvas, so it snaps only back to its centre, from further. */
const ART_SNAP = 0.04;

const clampTo = (key: StaticTweakKey, v: number) =>
	Math.min(STATIC_TWEAKS[key].max, Math.max(STATIC_TWEAKS[key].min, v));

export function useStaticPlacement({
	settings,
	setSettings,
	format,
	formats,
}: {
	settings: StaticSettings;
	setSettings: (change: (s: StaticSettings) => StaticSettings) => void;
	/** The format on screen. */
	format: FormatId;
	/** Every format whose own values a shared setting replaces. */
	formats: readonly FormatId[];
}) {
	const effective = staticTweaksOf(staticTweaksFor(settings, format));
	// What the format on screen uses: its own value, else every format's.
	const current = (key: StaticTweakKey) =>
		settings[format]?.[key] ?? settings.all?.[key] ?? STATIC_TWEAKS[key].value;
	/**
	 * Sets values, each kept in range. As in the video working area, a place
	 * or size is the format on screen's own, placed on its preview; every
	 * other setting (the shadows) is one for all formats, and any format's
	 * own old value of it goes.
	 */
	const setValues = (values: Partial<Record<StaticTweakKey, number>>) =>
		setSettings((s) => {
			const next: StaticSettings = { ...s };
			for (const [k, v] of Object.entries(values) as [
				StaticTweakKey,
				number,
			][]) {
				const value = clampTo(k, v);
				if (PLACE_KEYS.has(k)) next[format] = { ...next[format], [k]: value };
				else {
					next.all = { ...next.all, [k]: value };
					for (const f of formats)
						if (next[f]?.[k] !== undefined) {
							const { [k]: _drop, ...rest } = next[f] ?? {};
							next[f] = rest;
						}
				}
			}
			return next;
		});
	const setValue = (key: StaticTweakKey, value: number) =>
		setValues({ [key]: value });
	/** Back to the template: places and sizes in the format on screen, the rest everywhere. */
	const resetKeys = (keys: StaticTweakKey[]) =>
		setValues(Object.fromEntries(keys.map((k) => [k, STATIC_TWEAKS[k].value])));

	// Drags start from where the element was; the canvas has already snapped them.
	const dragFrom = useRef<[number, number]>([0, 0]);
	const startDrag = (element: CanvasElement) => {
		const [kx, ky] = MOVES[element];
		dragFrom.current = [effective[kx], effective[ky]];
		return dragFrom.current;
	};
	const drag = (element: CanvasElement, totalX: number, totalY: number) => {
		const [kx, ky] = MOVES[element];
		let x = dragFrom.current[0] + totalX;
		let y = dragFrom.current[1] + totalY;
		if (element === "art") {
			if (Math.abs(x) < ART_SNAP) x = 0;
			if (Math.abs(y) < ART_SNAP) y = 0;
		}
		setValues({ [kx]: x, [ky]: y });
	};
	const nudge = (element: CanvasElement, dx: number, dy: number) => {
		const [kx, ky] = MOVES[element];
		setValues({ [kx]: effective[kx] + dx, [ky]: effective[ky] + dy });
	};
	// Corner pulls size an element from its size when the pull began.
	const sizeFrom = useRef(1);
	const startResize = (element: Sized) => {
		sizeFrom.current = effective[SIZES[element]];
	};
	const resize = (element: Sized, ratio: number) =>
		setValue(
			SIZES[element],
			Math.round(sizeFrom.current * ratio * 1000) / 1000,
		);
	const resizeKey = (element: CanvasElement, grow: boolean, big: boolean) => {
		const key = SIZES[element];
		const step = STATIC_TWEAKS[key].step * (big ? 2 : 1);
		setValue(key, effective[key] + (grow ? step : -step));
	};
	/** Back to the whole design, filling the format (drops its painted-out art). */
	const backToPick = () =>
		setSettings((s) => {
			const { [format]: _drop, ...formatArt } = s.formatArt ?? {};
			const { artX: _x, artY: _y, artScale: _k, ...own } = s[format] ?? {};
			return { ...s, formatArt, [format]: own };
		});

	return {
		effective,
		current,
		setValue,
		resetKeys,
		backToPick,
		canvas: {
			onDragStart: startDrag,
			onDrag: drag,
			onNudge: nudge,
			onResizeStart: startResize,
			onResize: resize,
			onResizeKey: resizeKey,
		},
	};
}
