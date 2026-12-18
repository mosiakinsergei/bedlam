// @vitest-environment jsdom
import "../../../test/dom-setup";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { beforeEach, expect, test, vi } from "vitest";
import { checkSpec, type SlotCatalog } from "#/render/built-slot";
import fixture from "#/render/built-slot/fixtures/20-super-hot.json";
import type { BuiltSlotStore } from "./built-slot-store";
import { HistoryBar, HistoryList, PromptBox } from "./slot-panel";
import { SlotSettings } from "./slot-settings";

const catalog = fixture.catalog as unknown as SlotCatalog;
const { spec } = checkSpec(fixture.spec, catalog);

const store = {
	spec,
	state: {
		win: null,
		built: {
			game: { catalog, files: {}, atlases: {} },
			spec,
			history: [],
			historyIndex: -1,
		},
	},
	saving: false,
	thinking: false,
	reply: null,
	prompt: vi.fn(async () => true),
	apply: vi.fn(async () => {}),
	preview: vi.fn(),
	goTo: vi.fn(async () => {}),
};

vi.mock("./built-slot-store", () => ({
	useBuiltSlot: () => store as unknown as BuiltSlotStore,
}));

const agent = createAgent();

beforeEach(() => {
	for (const fn of [store.prompt, store.apply, store.preview, store.goTo])
		fn.mockClear();
});

test("the AI prompt says what it can change, takes an idea without sending it, and sends on Apply", async () => {
	render(<PromptBox view={() => ({ seen: true })} />);
	expect(
		screen.getByRole("heading", { name: "Change the slot with AI" }),
	).toBeTruthy();
	expect(screen.getByText(/Almost anything about the slot/)).toBeTruthy();
	const box = screen.getByLabelText<HTMLTextAreaElement>("What should change?");
	const apply = screen.getByRole("button", { name: "Apply to the slot" });
	expect(apply).toHaveProperty("disabled", true);

	const ideas = screen.getByText("Ideas for this game").nextElementSibling;
	const idea = ideas?.querySelector("button");
	if (!idea) throw new Error("no idea offered");
	await userEvent.click(idea);
	expect(box.value).toBe(idea.textContent);
	expect(store.prompt).not.toHaveBeenCalled();

	await userEvent.clear(box);
	await userEvent.type(box, "  Two spins, then a big win  ");
	await userEvent.click(apply);
	expect(store.prompt).toHaveBeenCalledWith("Two spins, then a big win", {
		seen: true,
	});
	expect(box.value).toBe("");
});

test("⌘ Enter sends the prompt", async () => {
	render(<PromptBox view={() => null} />);
	const box = screen.getByLabelText("What should change?");
	await userEvent.type(box, "More coins{Meta>}{Enter}{/Meta}");
	expect(store.prompt).toHaveBeenCalledWith("More coins", null);
});

test("an agent can find the prompt and the settings by name and change them", async () => {
	render(
		<>
			<PromptBox view={() => null} />
			<SlotSettings />
		</>,
	);
	const components = agent
		.snapshot()
		.filter((entry) => !entry.offPage && entry.component !== "more");
	for (const entry of components)
		expect(
			entry.label,
			`${entry.component} ${entry.ref} has no name`,
		).toBeTruthy();
	const labels = components.map((entry) => entry.label);
	for (const label of [
		"What should change?",
		"Win title",
		"Amount",
		"Show the win screen",
	])
		expect(labels, `${label} is missing from the snapshot`).toContain(label);

	const result = await agent.act({
		steps: [
			{
				ref: "What should change?",
				action: "setValue",
				args: ["A bigger win with more coins"],
			},
		],
	});
	expect(result.ok, result.error?.message).toBe(true);
	expect(
		screen.getByLabelText<HTMLTextAreaElement>("What should change?").value,
	).toBe("A bigger win with more coins");
});

test("a setting saves one history step, named for what changed", async () => {
	render(<SlotSettings />);
	const toggle = screen.getByRole("switch", { name: "Show the win screen" });
	await userEvent.click(toggle);
	expect(store.apply).toHaveBeenCalledTimes(1);
	const [next, entry] = store.apply.mock.calls[0] as unknown as [
		typeof spec,
		{ kind: string; summary: string },
	];
	expect(next.win.show).toBe(!spec.win.show);
	expect(entry).toEqual({
		kind: "edit",
		summary: `Settings: Show the win screen ${spec.win.show ? "off" : "on"}`,
	});
});

test("with nothing changed there is nothing to undo, and the history says so", async () => {
	render(
		<>
			<HistoryBar />
			<HistoryList />
		</>,
	);
	expect(screen.getByRole("toolbar", { name: "History" })).toBeTruthy();
	// A toolbar's disabled button stays focusable, so it says so with ARIA.
	const undo = screen.getByRole("button", { name: "Undo" });
	expect(undo.getAttribute("aria-disabled")).toBe("true");
	await userEvent.click(undo);
	expect(store.goTo).not.toHaveBeenCalled();
	expect(screen.getByText(/Nothing has changed yet/)).toBeTruthy();
});
