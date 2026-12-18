/**
 * The built slot the editor's preview shows now, so the prompt box can
 * measure what a person sees (one preview plays at a time). Kept apart from
 * the scene so the campaign page doesn't load PixiJS to ask for it.
 */
interface Measurable {
	measure(): unknown;
	handles(): {
		boxes: Record<string, { x0: number; y0: number; x1: number; y1: number }>;
		mps: { x: number; y: number };
		frame: { w: number; h: number };
		charPlace: ({ x: number; y: number; height: number } | undefined)[];
	};
	previewSpec(spec: import("./schema").SceneSpec): void;
	format: import("./formats").SlotFormat;
	place: import("./formats").SlotPlaceFormat;
}

let shown: Measurable | null = null;

export const shownBuiltSlot = () => shown;

export function setShownBuiltSlot(scene: Measurable | null, only?: Measurable) {
	// Clearing only clears the scene that is still the shown one.
	if (scene === null && only && shown !== only) return;
	shown = scene;
}
