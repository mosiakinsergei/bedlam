import { describe, expect, it } from "vitest";
import { sameSlot, slotPlacement } from "#/features/campaigns/ae-export/shared-slot";
import type { SlotCamera, SlotMotion } from "#/render/built-slot/scene";

const still: SlotCamera = { z: 1, px: 960, py: 960, qx: 960, qy: 960 };
const motion = (slot: SlotMotion["slot"], view: SlotMotion["view"], cameras: SlotCamera[]): SlotMotion => ({
	slot,
	shape: [0.7, 0.05, 0.1, 0.9, 0.6],
	view,
	cameras,
});

/** Where a master point lands on a format's canvas at frame i (the engine's camera, then the view). */
const onCanvas = (m: SlotMotion, i: number, p: [number, number]) => {
	const c = m.cameras[i];
	return [
		m.view.scale * (c.z * (p[0] - c.px) + c.qx) + m.view.x,
		m.view.scale * (c.z * (p[1] - c.py) + c.qy) + m.view.y,
	];
};

describe("one slot clip for every format", () => {
	it("leaves a clip where it is in its own format", () => {
		const m = motion({ x: 440, y: 380, w: 1040, h: 715 }, { scale: 1, x: -420, y: 0 }, [still]);
		expect(slotPlacement(m, m, [10, 300, 1060, 800], [0])).toEqual({ position: [540, 700], scale: [100, 100] });
	});

	it("follows each format's camera: the slot's corner lands where that format draws it", () => {
		// 9:16 renders the clip; 1:1 places it. The camera zooms and shakes over two frames.
		const cams = (dz: number): SlotCamera[] => [still, { z: 1 + dz, px: 960, py: 960, qx: 966, qy: 951 }];
		const from = motion({ x: 440, y: 380, w: 1040, h: 715 }, { scale: 1, x: -420, y: 0 }, cams(0.2));
		const to = motion({ x: 480, y: 555, w: 873, h: (715 * 873) / 1040 }, { scale: 1, x: -420, y: -420 }, cams(0.2));
		const crop: [number, number, number, number] = [20, 380, 1040, 715];
		const placed = slotPlacement(from, to, crop, [0, 1 / 30]);
		const position = placed.position;
		if (Array.isArray(position) || !Array.isArray(placed.scale)) throw new Error("expected moving position, fixed scale");
		const k = 873 / 1040;
		expect(placed.scale[0]).toBeCloseTo(100 * k, 2);
		for (const [i, key] of position.keys.entries()) {
			// The slot's top-left corner: in the clip's file at (corner − crop), drawn in `to` around the layer's centre.
			const cornerFrom = onCanvas(from, i, [440, 380]);
			const cornerTo = onCanvas(to, i, [480, 555]);
			const s = (to.cameras[i].z * k) / from.cameras[i].z;
			const centre = [crop[0] + crop[2] / 2, crop[1] + crop[3] / 2];
			expect(key.v[0] + s * (cornerFrom[0] - centre[0])).toBeCloseTo(cornerTo[0], 2);
			expect(key.v[1] + s * (cornerFrom[1] - centre[1])).toBeCloseTo(cornerTo[1], 2);
		}
	});

	it("only shares a slot of the same shape", () => {
		const a = motion({ x: 0, y: 0, w: 100, h: 70 }, { scale: 1, x: 0, y: 0 }, [still]);
		expect(sameSlot(a, { ...a, shape: [0.7, 0.05, 0.1, 0.9, 0.601] })).toBe(true);
		expect(sameSlot(a, { ...a, shape: [0.75, 0.05, 0.1, 0.9, 0.6] })).toBe(false);
	});
});
