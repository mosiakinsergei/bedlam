// @vitest-environment jsdom
import "../../../test/dom-setup";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";

const { fn, preview } = vi.hoisted(() => ({
	fn: () => vi.fn(async () => ({ ok: true as const, value: {} })),
	preview: { value: null as unknown },
}));
vi.mock("@tanstack/react-router", () => ({
	useRouter: () => ({ invalidate: async () => {} }),
	useBlocker: () => ({ status: "idle" }),
}));
vi.mock("#/features/search/search-cache", () => ({
	invalidateSearchIndex: () => {},
}));
vi.mock("./acts.functions", () => ({
	getActsPreviewFn: vi.fn(async () => ({ ok: true, value: preview.value })),
	startActsRendersFn: fn(),
}));
vi.mock("./campaigns.functions", () => ({
	saveRenderSettingsFn: fn(),
	setChannelFn: fn(),
	makeSoundFn: fn(),
	setSoundFn: fn(),
}));
vi.mock("./static.functions", () => ({ setGameLogoFn: fn() }));
vi.mock("./preview-measure", () => ({
	measureActs: async (props: unknown) => props,
}));
// The player needs a real browser; the canvas's own tests cover its handles.
vi.mock("./static-canvas", () => ({
	default: ({ onSelect }: { onSelect: (e: string) => void }) => (
		<button type="button" onClick={() => onSelect("copy")}>
			The preview
		</button>
	),
}));
vi.mock("#/features/resizer/copy-timeline", () => ({
	Playback: () => <p>Timeline</p>,
	CopyTimingFields: () => <p>Timing</p>,
}));

import type { ActsAdProps } from "#/render/acts-timing";
import type { ActsScript } from "./acts";
import ActsAssemblyEditor from "./acts-assembly";
import { saveRenderSettingsFn } from "./campaigns.functions";

const act = (n: number) => ({
	id: `act-${n}`,
	title: `Shot ${n}`,
	kind: "generated" as const,
	what: `Action ${n}.`,
	shot: "macro",
	stillPrompt: "",
	videoPrompt: "",
	seconds: 2,
	footage: null,
	shows: [],
});
const script: ActsScript = {
	schema: 1,
	language: "da",
	concept: "One round.",
	style: "Warm.",
	cast: [],
	continuity: "",
	acts: [act(1), { ...act(2), transition: "dip" }, act(3)],
	copy: { headline: ["Live", "nu"], fromAct: "act-2" },
	closing: { seconds: 3 },
};
const image = { url: "/x.png", width: 10, height: 10 };
const props = {
	format: {
		id: "reels",
		width: 1080,
		height: 1920,
		safe: [[0, 0, 1080, 1920]],
		disclaimer: null,
		offer: null,
	},
	channel: "osmm",
	brand: { name: "B", logo: image, fonts: [], styles: {} },
	art: { ...image, width: 1024, height: 1536 },
	gameLogo: null,
	copy: ["", ""],
	offer: null,
	disclaimer: { text: "18+", badge: null, badges: [] },
	aiLabel: null,
	acts: script.acts.map((a) => ({
		id: a.id,
		seconds: a.seconds,
		media: { kind: "video", url: `/${a.id}.mp4`, start: 0, rate: 1 },
		transition: "whip",
	})),
	closing: { seconds: 3, background: null, logo: null },
	texts: [],
} as unknown as ActsAdProps;

test("the cut, a speed and the copy are edited and saved together", async () => {
	preview.value = {
		specs: [{ formatId: "reels", props, trim: [] }],
		checks: [],
		gameBackgroundUrl: null,
		names: {
			brand: "B",
			market: "DK",
			game: "Speed Roulette",
			channel: "OSMM",
		},
	};
	render(
		<ActsAssemblyEditor
			campaign={{
				id: "c",
				revision: 4,
				version: "osmm",
				channelChosen: true,
				pgm: false,
				renderSettings: {},
			}}
			script={script}
			stamp="s"
			thumbs={{ "act-2": "/still-2.png" }}
			gameLogos={[
				{ assetId: "l1", label: "Crazy Time", previewUrl: "/l1.png" },
			]}
			gameLogoId={null}
			sound={{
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
			}}
			soundAvailable={false}
			renders={[]}
			canRender
		/>,
	);
	expect(await screen.findByText("The preview")).toBeTruthy();
	// Between acts: a moving transition by default, the script's where it chose.
	expect(
		screen.getByRole("combobox", { name: "After act 1" }).textContent,
	).toBe("Whip pan");
	expect(
		screen.getByRole("combobox", { name: "After act 2" }).textContent,
	).toBe("Dip to black");
	expect(
		screen.getByRole("combobox", { name: "After act 3" }).textContent,
	).toBe("Burst of coins");
	expect(screen.getByRole("button", { name: "Saved" })).toHaveProperty(
		"disabled",
		true,
	);

	// An act's speed: a 2 s act plays its video at 1.75×; a person sets 1.
	await userEvent.click(screen.getByRole("button", { name: /Act 1: Shot 1/ }));
	const speed = screen.getByLabelText("Speed (×)");
	expect(speed).toHaveProperty("value", "1.75");
	await userEvent.clear(speed);
	await userEvent.type(speed, "1{Enter}");

	// The script's copy, retyped.
	// Its section is folded while the transitions are worked on; opening
	// it folds them away.
	await userEvent.click(screen.getByRole("button", { name: /^Copy/ }));
	expect(screen.queryByRole("combobox", { name: "After act 1" })).toBeNull();
	await userEvent.click(
		screen.getByRole("button", { name: /Copy 1: Live nu/ }),
	);
	await userEvent.type(screen.getByLabelText("Second line"), "!");

	// Selecting on the preview says how to move it.
	await userEvent.click(screen.getByText("The preview"));
	expect(screen.getByText(/Copy: drag to move/)).toBeTruthy();

	// The closing: its background, how sharp it is, and the game's logo.
	await userEvent.click(screen.getByRole("button", { name: /^Transitions/ }));
	await userEvent.click(screen.getByRole("button", { name: /The closing/ }));
	expect(
		screen.getByRole("button", { name: "Game logo: Crazy Time" }),
	).toBeTruthy();
	await userEvent.click(
		screen.getByRole("combobox", { name: "Behind the logo" }),
	);
	await userEvent.click(
		await screen.findByRole("option", { name: /Act 2/, hidden: true }),
	);

	// Going back to the copy closes the closing's settings: one thing is
	// edited at a time, beside the preview.
	await userEvent.click(screen.getByRole("button", { name: /^Copy/ }));
	await userEvent.click(
		screen.getByRole("button", { name: /Copy 1: Live nu/ }),
	);
	expect(
		screen.queryByRole("combobox", { name: "Behind the logo" }),
	).toBeNull();
	expect(screen.getByLabelText("Second line")).toBeTruthy();

	// One format choice: the one on top; Render makes the version's formats.
	expect(screen.queryByText("Formats")).toBeNull();
	expect(
		screen.getByRole("button", { name: "Render Reels and Stories" }),
	).toHaveProperty("disabled", true);

	await userEvent.click(screen.getByRole("button", { name: "Save the video" }));
	const sent = vi.mocked(saveRenderSettingsFn).mock.calls[0][0] as unknown as {
		data: { revision: number; settings: { acts: Record<string, unknown> } };
	};
	expect(sent.data.revision).toBe(4);
	expect(sent.data.settings.acts).toMatchObject({
		speeds: { "act-1": 1 },
		texts: [{ id: "main", lines: ["Live", "nu!"], in: 2, out: null }],
		closing: { background: "act-2" },
	});
	// Rendering waits for the save.
	expect(screen.getByText(/Save the video first/)).toBeTruthy();
});
