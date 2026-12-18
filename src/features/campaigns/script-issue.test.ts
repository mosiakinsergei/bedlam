import { describe, expect, it } from "vitest";
import { campaignScript, scriptIssue } from "./script";

const script = {
	schema: 1,
	language: "da",
	concept: "A tomb opens.",
	hook: {
		character: { source: "asset", assetId: "a1" },
		action: "Raises the torch.",
		videoPrompt: "0-1s: dark; 1-3s: torch; 3-5s: gold.",
		seconds: 4,
		headline: ["x".repeat(41), "Spil nu"],
	},
	packshot: { headline: ["", "Spil nu"] },
};

describe("scriptIssue", () => {
	it("names the editor's field and says what to do", () => {
		const parsed = campaignScript.safeParse(script);
		expect(parsed.success).toBe(false);
		if (parsed.success) return;
		const lines = parsed.error.issues.map(scriptIssue);
		expect(lines).toContain(
			"Opening: first line is too long (40 characters at most).",
		);
		expect(lines).toContain("Closing: first line can't be empty.");
		for (const line of lines) expect(line).not.toMatch(/hook\.|packshot\./);
	});
});
