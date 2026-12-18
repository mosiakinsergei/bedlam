// @vitest-environment jsdom
import "../../../test/dom-setup";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
	useRouter: () => ({ invalidate: async () => {} }),
	useBlocker: () => ({ status: "idle" }),
}));
const { fn } = vi.hoisted(() => ({
	fn: () => vi.fn(async () => ({ ok: true as const, value: {} })),
}));
vi.mock("./acts.functions", () => ({
	writeActsFn: fn(),
	saveActsFn: fn(),
	makeActStillFn: fn(),
	editActStillFn: fn(),
	selectActStillFn: fn(),
	approveStoryboardFn: fn(),
	startActClipsFn: fn(),
	refreshActJobsFn: fn(),
	selectActClipFn: fn(),
	clearActClipsFn: fn(),
	getActsPreviewFn: fn(),
	startActsRendersFn: fn(),
}));
vi.mock("./campaigns.functions", () => ({
	setCampaignModelsFn: fn(),
	saveRenderSettingsFn: fn(),
	setChannelFn: fn(),
}));
vi.mock("#/features/search/search-cache", () => ({
	invalidateSearchIndex: () => {},
}));
vi.mock("./acts-assembly", () => ({
	default: () => <p>The video editor</p>,
}));

import type { ActJobView, ActsView } from "#/server/db/campaign-acts.server";
import type { ActsScript } from "./acts";
import { editActStillFn, saveActsFn, startActClipsFn } from "./acts.functions";
import { ActsPart, type ActsPartProps } from "./acts-part";

const act = (n: number, shows: string[]) => ({
	id: `act-${n}`,
	title: `Shot ${n}`,
	kind: "generated" as const,
	what: `Action ${n} happens.`,
	shot: "macro",
	stillPrompt: `Still ${n}`,
	videoPrompt: `Motion ${n}`,
	seconds: 2,
	footage: null,
	shows,
	transition: "whip" as const,
});

const script: ActsScript = {
	schema: 1,
	language: "da",
	concept: "One round of the wheel.",
	style: "Warm light.",
	cast: [
		{ id: "host", name: "The Presenter", kind: "person", look: "Woman, 30." },
		{ id: "wheel", name: "The Wheel", kind: "object", look: "Gold rim." },
	],
	continuity: "Lands on 2.",
	acts: [act(1, ["host"]), act(2, ["wheel"]), act(3, ["wheel"])],
	copy: { headline: ["Live", "nu"], fromAct: "act-2" },
	closing: { seconds: 3 },
};

const job = (
	actId: string,
	kind: "still" | "clip",
	patch: Partial<ActJobView> = {},
): ActJobView => ({
	id: `${kind}-${actId}`,
	actId,
	kind,
	model: "",
	modelName: kind === "clip" ? "Seedance 2.5" : null,
	status: "done",
	error: null,
	mediaUrl: `/media/campaign-act-jobs/${kind}-${actId}`,
	selected: true,
	prompt: null,
	parentJobId: kind === "clip" ? `still-${actId}` : null,
	request: null,
	createdAt: "2026-11-19T00:00:00.000Z",
	...patch,
});

function part(acts: Partial<ActsView>): ActsPartProps {
	return {
		campaign: {
			id: "c",
			revision: 2,
			aiModels: {
				image: "openai/gpt-image-2.5-sunburst",
				video: "bytedance/seedance-2.5/image-to-video",
				own: { image: null, video: null },
				defaults: {
					image: "openai/gpt-image-2.5-sunburst",
					video: "bytedance/seedance-2.5/image-to-video",
				},
			},
			version: "osmm",
			channelChosen: false,
			pgm: false,
			renderSettings: {},
		},
		acts: {
			script,
			seconds: 9,
			problems: [],
			model: null,
			writtenAt: null,
			approvedAt: null,
			approvedBy: null,
			jobs: [],
			footage: [],
			...acts,
		},
		isAdmin: false,
		ready: true,
		clipsReady: true,
		showsOffer: false,
		requirements: null,
		renders: [],
		canRender: true,
		gameLogos: [],
		gameLogoId: null,
		sound: {
			off: false,
			voice: false,
			making: false,
			music: { ready: false, summary: null, seconds: null },
			fx: [],
			voiceReady: false,
			stale: false,
			errors: [],
			reference: null,
			brief: null,
		},
		soundAvailable: false,
	};
}

const tab = (name: RegExp) => screen.getByRole("tab", { name });

test("a new script opens on Script; the acts show one at a time", async () => {
	render(<ActsPart {...part({})} />);
	expect(tab(/^Script/).getAttribute("aria-selected")).toBe("true");
	expect(screen.getByLabelText("Concept")).toHaveProperty(
		"value",
		"One round of the wheel.",
	);
	// Nothing to cut together before there is a still.
	expect(tab(/Edit and render/).getAttribute("aria-disabled")).toBe("true");

	await userEvent.click(tab(/^Acts/));
	expect(
		screen.getByRole("button", { name: "Make the storyboard" }),
	).toBeTruthy();
	const strip = screen.getByRole("tablist", { name: "Acts" });
	expect(within(strip).getAllByRole("tab")).toHaveLength(3);
	// Only the act picked is on the page: no grid of every act.
	expect(screen.getAllByLabelText("What happens")).toHaveLength(1);
	expect(screen.getByLabelText("What happens")).toHaveProperty(
		"value",
		"Action 1 happens.",
	);
	await userEvent.click(within(strip).getByRole("tab", { name: /Shot 2/ }));
	expect(screen.getByLabelText("What happens")).toHaveProperty(
		"value",
		"Action 2 happens.",
	);
	// The cast of the shot: the wheel, not the presenter.
	expect(screen.getByRole("button", { name: "The Wheel" }).dataset.state).toBe(
		"on",
	);
	expect(
		screen.getByRole("button", { name: "The Presenter" }).dataset.state,
	).toBe("off");
});

test("changing an act's words asks for a save before anything is made", async () => {
	render(<ActsPart {...part({})} />);
	await userEvent.click(tab(/^Acts/));
	await userEvent.type(screen.getByLabelText("What happens"), " Fast.");
	expect(
		screen.queryByRole("button", { name: "Make the storyboard" }),
	).toBeNull();
	expect(screen.getByText(/Save the script first/)).toBeTruthy();
	await userEvent.click(
		screen.getAllByRole("button", { name: "Save changes" })[0],
	);
	const sent = vi.mocked(saveActsFn).mock.calls[0][0] as unknown as {
		data: { script: ActsScript };
	};
	// The pictures follow the words: the old prompts go with them.
	expect(sent.data.script.acts[0]).toMatchObject({
		what: "Action 1 happens. Fast.",
		stillPrompt: "",
		videoPrompt: "",
	});
});

test("with every video made it opens on the editor; a take can be directed", async () => {
	const jobs = script.acts.flatMap((a) => [
		job(a.id, "still"),
		job(a.id, "clip"),
	]);
	render(
		<ActsPart {...part({ jobs, approvedAt: "2026-11-19T00:00:00.000Z" })} />,
	);
	expect(tab(/Edit and render/).getAttribute("aria-selected")).toBe("true");
	expect(await screen.findByText("The video editor")).toBeTruthy();

	await userEvent.click(tab(/^Acts/));
	expect(screen.getByText("Storyboard approved")).toBeTruthy();
	// Both columns have the same parts: a take picker and one box for the
	// next take. The video says which model made the take shown.
	expect(
		screen.getByRole("radiogroup", { name: "Act 1: still: takes" }),
	).toBeTruthy();
	expect(
		screen.getByRole("radiogroup", { name: "Act 1: video: takes" }),
	).toBeTruthy();
	const video = screen.getByRole("region", { name: "Act 1: video" });
	expect(within(video).getAllByText("Seedance 2.5").length).toBeGreaterThan(0);
	// Left empty it is another take as written.
	expect(
		within(video).getByRole("button", { name: "Another take" }),
	).toBeTruthy();
	await userEvent.type(
		within(video).getByLabelText(/Act 1: how the video should go/),
		"She throws the wheel hard",
	);
	await userEvent.click(
		within(video).getByRole("button", { name: "Make it this way" }),
	);
	expect(vi.mocked(startActClipsFn).mock.calls[0][0]).toMatchObject({
		data: {
			campaignId: "c",
			actIds: ["act-1"],
			direction: "She throws the wheel hard",
			// The take's own model: the campaign's unless another is picked.
			model: "bytedance/seedance-2.5/image-to-video",
		},
	});
	// The still is changed in words the same way.
	const still = screen.getByRole("region", { name: "Act 1: still" });
	await userEvent.type(
		within(still).getByLabelText(/Act 1: what to change in the still/),
		"warmer light",
	);
	await userEvent.click(
		within(still).getByRole("button", { name: "Change it this way" }),
	);
	expect(vi.mocked(editActStillFn).mock.calls[0][0]).toMatchObject({
		data: { jobId: "still-act-1", request: "warmer light" },
	});
});
