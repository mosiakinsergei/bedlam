import { describe, expect, it } from "vitest";
import { methodChoice } from "./method";

describe("slot method", () => {
	it("offers both and starts from the game's default when the built slot can render it", () => {
		const setup = {
			defaultMethod: "built" as const,
			confidence: "medium" as const,
			reason: null,
			builtAvailable: true,
		};
		expect(methodChoice(setup)).toEqual({
			offered: ["built", "ai"],
			initial: "built",
			unavailableReason: null,
		});
		expect(methodChoice({ ...setup, defaultMethod: "ai" }).initial).toBe("ai");
		expect(methodChoice(setup, "ai").initial).toBe("ai");
	});

	it("offers only AI, with the reason, when the built slot can't render the game", () => {
		const choice = methodChoice(
			{
				defaultMethod: "ai",
				confidence: "high",
				reason: "crash-instant: not a spinning slot",
				builtAvailable: false,
			},
			"built",
		);
		expect(choice).toEqual({
			offered: ["ai"],
			initial: "ai",
			unavailableReason: "crash-instant: not a spinning slot",
		});
		expect(methodChoice(null).offered).toEqual(["ai"]);
	});
});
