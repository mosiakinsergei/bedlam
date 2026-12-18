import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSpec, type SlotCatalog } from "#/render/built-slot";
import { promptBuiltSlot } from "./built-slot-prompt.server";

const { catalog, spec } = JSON.parse(
	readFileSync(
		join(
			import.meta.dirname,
			"..",
			"..",
			"render",
			"built-slot",
			"fixtures",
			"20-super-hot.json",
		),
		"utf8",
	),
) as { catalog: SlotCatalog; spec: unknown };
const current = checkSpec(spec, catalog).spec;

/** OpenRouter stand-in: answers the given replies in turn and keeps what it was sent. */
function stub(replies: unknown[]) {
	const sent: { messages: { role: string; content: unknown }[] }[] = [];
	const fetcher = (async (_url: string, init: RequestInit) => {
		sent.push(JSON.parse(String(init.body)));
		const reply = replies[Math.min(sent.length - 1, replies.length - 1)];
		return new Response(
			JSON.stringify({
				model: "test/model",
				choices: [{ message: { content: JSON.stringify(reply) } }],
			}),
		);
	}) as typeof fetch;
	return { fetcher, sent };
}

describe("built slot prompts", () => {
	it("gives the model the game, the schema, the spec and the view, and returns a checked spec", async () => {
		const next = structuredClone(current);
		next.money = {
			...next.money,
			text: "kr.",
			position: "after",
			space: true,
			thousands: ".",
			decimal: ",",
		};
		const { fetcher, sent } = stub([
			{
				summary: "Danish kroner.",
				notSupported: ["Play a sound: no audio"],
				spec: next,
			},
		]);
		const result = await promptBuiltSlot(
			{ apiKey: "k", model: "openai/gpt-6-luna", fetcher },
			{
				catalog,
				describe: (slug, path) =>
					path.endsWith("wild.png")
						? `Wild (symbol/special, subject ${slug}): a flaming seven`
						: null,
				prompt: "Use Danish kroner",
				spec: current,
				view: { format: "9:16", formatKey: "9:16" },
			},
		);
		expect(result).toMatchObject({
			ok: true,
			value: {
				summary: "Danish kroner.",
				notSupported: ["Play a sound: no audio"],
				model: "test/model",
			},
		});
		if (result.ok) expect(result.value.spec.money.text).toBe("kr.");
		const user = JSON.stringify(sent[0].messages[1].content);
		expect(user).toMatch(/GAME: /);
		expect(user).toMatch(/SCHEMA:/);
		expect(user).toMatch(
			/CURRENT VIEW: the owner is looking at the 9:16 format/,
		);
		expect(user).toMatch(/DESIGNER PROMPT:\\nUse Danish kroner/);
		expect(sent[0].messages[0].content).toMatch(
			/scene director of Slot Studio/,
		);
	});

	it("sends the validator's errors back once, then gives up with them", async () => {
		const broken = {
			...structuredClone(current),
			symbols: { ...current.symbols, pool: [{ id: "nope.png", weight: 1 }] },
		};
		const { fetcher, sent } = stub([{ summary: "x", spec: broken }]);
		const result = await promptBuiltSlot(
			{ apiKey: "k", model: "m", fetcher },
			{
				catalog,
				describe: () => null,
				prompt: "anything",
				spec: current,
				view: null,
			},
		);
		expect(sent).toHaveLength(2);
		expect(JSON.stringify(sent[1].messages.at(-1))).toMatch(/did not validate/);
		expect(result).toMatchObject({ ok: false, code: "upstream" });
	});

	it("needs a key and a prompt", async () => {
		expect(
			await promptBuiltSlot(
				{ apiKey: "", model: "m" },
				{
					catalog,
					describe: () => null,
					prompt: "x",
					spec: current,
					view: null,
				},
			),
		).toMatchObject({ ok: false, code: "upstream" });
		expect(
			await promptBuiltSlot(
				{ apiKey: "k", model: "m" },
				{
					catalog,
					describe: () => null,
					prompt: "  ",
					spec: current,
					view: null,
				},
			),
		).toMatchObject({ ok: false, code: "validation" });
	});
});
