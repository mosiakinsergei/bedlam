import { describe, expect, it } from "vitest";
import { campaignScript } from "#/features/campaigns/script";
import { manifestBody } from "#/features/manifest/schema";
import proposal from "../../../manifests/break-the-sweet-bank.json";
import { clipRules, stillRules, timedBeats } from "../db/campaigns.server";
import {
	buildClipTakesMessages,
	buildScriptMessages,
	buildStillsMessages,
} from "./prompt.server";

const manifest = manifestBody.parse(proposal);
const pig =
	manifest.assets.find((a) => a.subject === "gold-pig")?.assetId ?? "";

const script = () =>
	campaignScript.parse({
		schema: 1,
		language: "sv",
		concept: "The gold pig bursts out of a cracking piggy bank.",
		hook: {
			approach: "mascot",
			character: { source: "asset", assetId: pig },
			action: "The pig head pops out of a gold piggy bank and winks.",
			videoPrompt: "The pig head bounces out and winks.",
			seconds: 5,
			headline: ["Upplev  det", "söta  livet"],
		},
		gameplay: {
			motionFileId: manifest.motion[0].motionFileId,
			start: 1,
			end: 4,
			reason: "Reels land.",
		},
		packshot: { headline: ["Spela", "Break the Sweet Bank"] },
		textTreatment: "Glare.",
	});

const texts = (content: unknown) =>
	(content as { type: string; text?: string }[])
		.map((c) => c.text ?? "")
		.join("\n");

describe("hook prompts", () => {
	it("keeps the approach and cleans odd spaces in copy", () => {
		const s = script();
		expect(s.hook.approach).toBe("mascot");
		expect(s.hook.headline).toEqual(["Upplev det", "söta livet"]);
	});

	it("shows the script model the game's own art", () => {
		const messages = buildScriptMessages({
			game: { name: "Break the Sweet Bank", provider: "Octoplay" },
			manifest,
			brand: { name: "Betinia", styleRoles: [] },
			market: { code: "se", name: "Sweden", language: "sv" },
			channel: "osmm",
			winAmount: 947,
			brief: "",
			gameArt: [{ assetId: pig, url: "data:image/png;base64,AA==" }],
			copyExamples: [],
			referenceAds: [],
		});
		expect(String(messages[0].content)).toContain('"mascot"');
		const user = messages[1].content as { type: string }[];
		expect(user.filter((c) => c.type === "image_url")).toHaveLength(1);
		expect(texts(user)).toContain(`assetId ${pig}`);
	});

	it("tells the image models to keep a mascot as drawn", () => {
		expect(stillRules("mascot")).toContain("add no body, limbs");
		expect(stillRules("cinematic")).toContain(
			"only for the character's design",
		);
		expect(clipRules("mascot")).toContain("never growing new limbs");
		expect(clipRules()).toContain("never a slow zoom");
		const messages = buildStillsMessages(
			script(),
			"Break the Sweet Bank",
			"data:image/png;base64,AA==",
			"data:image/jpeg;base64,AA==",
		);
		const user = messages[1].content as { type: string }[];
		expect(user.filter((c) => c.type === "image_url")).toHaveLength(2);
		expect(texts(user)).toContain('"approach": "mascot"');
	});
});

describe("clip takes", () => {
	it("asks for three variations of one idea with simple camera moves", () => {
		const messages = buildClipTakesMessages(
			script(),
			"Break the Sweet Bank",
			"data:image/png;base64,AA==",
		);
		const system = String(messages[0].content);
		expect(system).toContain("SAME story");
		expect(system).toContain("never two rotations");
		const user = messages[1].content as { type: string }[];
		expect(user.filter((c) => c.type === "image_url")).toHaveLength(1);
		expect(texts(user)).toContain(script().hook.videoPrompt);
	});
});

describe("clip shot lists", () => {
	it("counts timed beats", () => {
		expect(
			timedBeats(
				"0-1s: winds up. 1–3 s: smashes the piggy bank. 3 to 5 seconds: coins blast out.",
			),
		).toBe(3);
		expect(timedBeats("The pig bounces and winks.")).toBe(0);
	});

	it("asks the script model for setup, strike and payoff with camera moves", () => {
		const system = String(
			buildScriptMessages({
				game: { name: "Break the Sweet Bank", provider: "Octoplay" },
				manifest,
				brand: { name: "Betinia", styleRoles: [] },
				market: { code: "se", name: "Sweden", language: "sv" },
				channel: "osmm",
				winAmount: 947,
				brief: "",
				copyExamples: [],
				referenceAds: [],
			})[0].content,
		);
		for (const words of ["Setup", "Strike", "Payoff", "whip pan", "0-1s"])
			expect(system).toContain(words);
	});

	it("derives the hook from each game rather than one stock idea", () => {
		const system = String(
			buildScriptMessages({
				game: { name: "Break the Sweet Bank", provider: "Octoplay" },
				manifest,
				brand: { name: "Betinia", styleRoles: [] },
				market: { code: "se", name: "Sweden", language: "sv" },
				channel: "osmm",
				winAmount: 947,
				brief: "",
				copyExamples: [],
				referenceAds: [],
			})[0].content,
		);
		expect(system).toContain('"inspiration"');
		expect(system).toContain("never reuse a stock idea");
		expect(system).toContain("signature feature made physical");
		expect(clipRules()).not.toContain("treasure");
		const messages = buildStillsMessages(
			{
				...script(),
				hook: { ...script().hook, inspiration: "Candy-shop heist, pig vault." },
			},
			"Break the Sweet Bank",
			"data:image/png;base64,AA==",
		);
		expect(texts(messages[1].content as { type: string }[])).toContain(
			"Candy-shop heist, pig vault.",
		);
	});
});
