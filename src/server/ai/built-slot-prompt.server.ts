import { fail, ok, type Result } from "#/lib/result";
import { checkSpec, type SlotCatalog, SPEC_DOC } from "#/render/built-slot";
import type { SceneSpec } from "#/render/built-slot/schema";
import {
	BUILT_SLOT_SYSTEM,
	gameContext,
	viewText,
} from "./built-slot-director";
import {
	type ChatMessage,
	chatJson,
	parseJsonReply,
	UpstreamError,
} from "./openrouter.server";

/**
 * A designer's prompt to the built slot: the scene director model gets the
 * game (its elements with the vision model's descriptions, game.txt, the
 * learned look), the schema, the current spec and what the person sees
 * (measured boxes in the viewed format), and answers {summary, notSupported,
 * spec}. The spec is normalised and checked; when it breaks, the model gets
 * the errors once and tries again (Slot Lab, 2026-10-23).
 */
export interface PromptReply {
	spec: SceneSpec;
	summary: string;
	/** What the spec can't do, in the designer's words ("Couldn't do"). */
	notSupported: string[];
	model: string;
}

/** One line per described file: "label (role/tier, subject): description". */
export type Describe = (slug: string, packagePath: string) => string | null;

export async function promptBuiltSlot(
	deps: {
		apiKey: string;
		model: string;
		fetcher?: typeof fetch;
	},
	input: {
		catalog: SlotCatalog;
		describe: Describe;
		prompt: string;
		spec: SceneSpec;
		/** What the editor measured on the render (formats key, boxes, placements). */
		view: unknown;
		/** The market's win rule for the model (marketWinBrief); none outside a campaign. */
		market?: string;
	},
): Promise<Result<PromptReply>> {
	if (!deps.apiKey)
		return fail(
			"upstream",
			"Built slot prompts aren't set up: add the OPENROUTER_API_KEY secret to the Worker.",
		);
	const prompt = input.prompt.trim();
	if (!prompt) return fail("validation", "Write what should change first.");
	const messages: ChatMessage[] = [
		{ role: "system", content: BUILT_SLOT_SYSTEM },
		{
			role: "user",
			content: [
				`${gameContext(input.catalog, input.describe)}\n\nSCHEMA:\n${SPEC_DOC}\nCURRENT SPEC:\n${JSON.stringify(input.spec)}\n\n${viewText(input.view)}${input.market ? `\n\n${input.market}` : ""}\n\nDESIGNER PROMPT:\n${prompt.slice(0, 2000)}`,
			].join(""),
		},
	];
	let model = deps.model;
	let errors: string[] = [];
	for (let attempt = 0; attempt < 2; attempt++) {
		let text: string;
		try {
			const reply = await chatJson(
				deps.apiKey,
				deps.model,
				messages,
				deps.fetcher,
			);
			text = reply.text;
			model = reply.model;
		} catch (error) {
			if (error instanceof UpstreamError)
				return fail("upstream", error.message);
			throw error;
		}
		let parsed: Record<string, unknown> | null = null;
		try {
			const value = parseJsonReply(text);
			parsed =
				value && typeof value === "object"
					? (value as Record<string, unknown>)
					: null;
			if (!parsed) errors = ["the reply is not a JSON object"];
		} catch (error) {
			errors = [
				`the reply is not valid JSON (${error instanceof Error ? error.message : "unreadable"})`,
			];
		}
		if (parsed) {
			let checked: ReturnType<typeof checkSpec>;
			try {
				const reply = (parsed.spec ?? parsed) as Record<string, unknown>;
				// A reply that leaves out the game's UI keeps the person's (the model may not echo it).
				if (reply && typeof reply === "object" && !("hud" in reply))
					reply.hud = input.spec.hud;
				checked = checkSpec(reply, input.catalog);
			} catch (error) {
				// Input the normaliser couldn't repair into the schema.
				checked = {
					ok: false,
					errors: [
						error instanceof Error ? error.message : "the spec is invalid",
					],
					spec: input.spec,
				};
			}
			if (checked.ok)
				return ok({
					spec: checked.spec,
					summary: String(parsed.summary || "Spec updated.").slice(0, 500),
					notSupported: notSupportedOf(parsed.notSupported),
					model,
				});
			errors = checked.errors;
		}
		messages.push({ role: "assistant", content: text.slice(0, 20000) });
		messages.push({
			role: "user",
			content: `Your spec did not validate. Fix exactly these problems and return the full JSON again ({"summary", "notSupported", "spec"}):\n- ${errors.join("\n- ")}`,
		});
	}
	return fail(
		"upstream",
		"The model's spec didn't validate twice. Try saying it differently.",
		errors.slice(0, 4),
	);
}

function notSupportedOf(value: unknown): string[] {
	const list = Array.isArray(value) ? value : value ? [value] : [];
	return list
		.map((x) =>
			String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 240),
		)
		.filter(Boolean)
		.slice(0, 12);
}
