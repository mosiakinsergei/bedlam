/**
 * How a campaign's slot is made (owner, 2026-10-24): "Built from game art"
 * (the game's own symbols and look, animated by Slot Studio, editable on the
 * preview and exported to After Effects in layers) or "AI remake" (video
 * models remake the gameplay moment). Each game has a default from its
 * roster entry: built when the built slot can render the game and renders
 * it close enough, else AI. Nothing is gated: a person may switch whenever
 * both are possible (trust the person, 2026-10-15).
 */
export const SLOT_METHODS = ["built", "ai"] as const;
export type SlotMethod = (typeof SLOT_METHODS)[number];

/** Production names; never "Pixi" (owner, 2026-10-24). */
export const SLOT_METHOD_LABELS: Record<SlotMethod, string> = {
	built: "Built from game art",
	ai: "AI remake",
};

export interface GameSlotSetup {
	defaultMethod: SlotMethod;
	confidence: "high" | "medium" | "low" | null;
	/** One line on why; the tooltip when only AI is offered. */
	reason: string | null;
	/** False when the built slot can't render the game (mechanic, or no real symbol set). */
	builtAvailable: boolean;
}

export interface MethodChoice {
	/** What the selector shows, in order. */
	offered: SlotMethod[];
	/** What a campaign starts with. */
	initial: SlotMethod;
	/** Why the built slot isn't offered, when it isn't. */
	unavailableReason: string | null;
}

/**
 * The selector for a game: both methods when the built slot can render it,
 * starting from the campaign's choice, else the game's default. A game with
 * no setup (none imported yet, or live casino) gets the AI slot only.
 */
export function methodChoice(
	setup: GameSlotSetup | null,
	chosen: SlotMethod | null = null,
): MethodChoice {
	if (!setup?.builtAvailable)
		return {
			offered: ["ai"],
			initial: "ai",
			unavailableReason:
				setup?.reason ??
				"This game has no built slot yet, so its slot is made with AI.",
		};
	const initial = chosen ?? (setup.defaultMethod === "built" ? "built" : "ai");
	return { offered: ["built", "ai"], initial, unavailableReason: null };
}
