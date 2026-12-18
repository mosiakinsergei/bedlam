import { describe, expect, it } from "vitest";
import { gameSearchSchema } from "./game-search";

describe("gameSearchSchema tab", () => {
	it("accepts the motion assets tab", () => {
		expect(gameSearchSchema.parse({ tab: "motion" }).tab).toBe("motion");
	});

	it("maps the old raw and edited screencast tabs to motion assets", () => {
		expect(gameSearchSchema.parse({ tab: "raw" }).tab).toBe("motion");
		expect(gameSearchSchema.parse({ tab: "edited" }).tab).toBe("motion");
	});

	it("falls back to the default tab for unknown values", () => {
		expect(gameSearchSchema.parse({ tab: "prompts" }).tab).toBeUndefined();
	});
});
