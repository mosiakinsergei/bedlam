import { describe, expect, it } from "vitest";
import { CHECK_FORMATS, detectFormat, sizeProblems } from "./formats";

describe("detectFormat", () => {
	it.each([
		["Gates_PSMM_Stories_1080x1920.png", "image", "psmm-stories"],
		["gates-osmm-story.jpg", "image", "osmm-stories"],
		["Gates PSMM Reels 1080x1920.mp4", "video", "psmm-reels"],
		["Gates_OSMM_Reels.mp4", "video", "osmm-reels"],
		["Gates_OSMM_Reels.png", "image", "osmm-reels-cover"],
		["Gates_OSMM_Reel_static_cover.mp4", "video", "osmm-reels-cover"],
		["Gates_PSMM_Post_1080x1350.png", "image", "psmm-post-4x5"],
		["Gates_1080x1080.png", "image", "psmm-post-1x1"],
		["Gates_PSMM_4x5.png", "image", "psmm-post-4x5"],
	] as const)("%s → %s", (name, kind, want) => {
		expect(detectFormat(name, kind).format).toBe(want);
	});

	it("needs a choice when the name leaves the channel or surface open", () => {
		expect(detectFormat("Gates_Stories.png", "image").format).toBeNull();
		expect(detectFormat("Gates_PSMM_1080x1920.png", "image").format).toBeNull();
	});

	it("uses the file's own size when the name has none", () => {
		expect(detectFormat("Gates_paid.png", "image", [1080, 1350]).format).toBe(
			"psmm-post-4x5",
		);
	});
});

describe("sizeProblems", () => {
	const stories = CHECK_FORMATS["psmm-stories"];
	it("is empty for an exact fit", () => {
		expect(sizeProblems(stories, [1080, 1920], [1080, 1920])).toEqual([]);
	});
	it("flags the wrong shape and a name that disagrees", () => {
		expect(sizeProblems(stories, [1080, 1350], [1080, 1920])).toHaveLength(2);
	});
	it("flags a lower resolution of the right shape", () => {
		expect(sizeProblems(stories, [720, 1280], null)).toHaveLength(1);
	});
});

describe("zones", () => {
	it("stay inside each canvas", () => {
		for (const f of Object.values(CHECK_FORMATS)) {
			for (const poly of f.safe)
				for (const [x, y] of poly) {
					expect(x).toBeLessThanOrEqual(f.width);
					expect(y).toBeLessThanOrEqual(f.height);
				}
		}
	});
});
