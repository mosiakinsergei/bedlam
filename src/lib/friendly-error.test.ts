import { describe, expect, it } from "vitest";
import { briefError, explainError } from "./friendly-error";

// Failures stored in production on 2026-10-15, trimmed.
const SEEN: [string, string][] = [
	[`fal.ai failed (403): "User is locked. Reason: TOP_UP."`, "🥲"],
	[
		`fal.ai failed (422): [{"loc":["body","prompt"],"msg":"Could not generate a video with the given inputs. Please try again with different inputs.","type":"invalid_request"}]`,
		"🎲",
	],
	[
		"Protocol error (Runtime.callFunctionOn): Session closed. Most likely the page has been closed.",
		"🎬",
	],
	[
		`fal.ai failed (422): [{"loc":["body","prompt"],"msg":"Input blocked: The prompt could not be processed.","type":"content_policy_violation"}]`,
		"🙈",
	],
	[
		`fal.ai failed (422): [{"msg":"Input blocked: The prompt contains sensitive words that violate Google's [Generative AI Prohibited Use policy]","type":"content_policy_violation"}]`,
		"🙈",
	],
	["You can only pass the `quality` option if `imageFormat` is 'jpeg'.", "🫠"],
	[
		`fal.ai failed (503): [{"loc":["body"],"msg":"Downstream service error","type":"downstream_service_error"}]`,
		"😴",
	],
	[
		`fal.ai failed (422): [{"loc":["body","reference_image_urls",1],"msg":"Image dimensions are too small. Minimum dimensions are 240x240 pixels.","type":"image_too_small"}]`,
		"🔍",
	],
	[
		"fal.ai failed (504): Luma Ray 2 timed out after 40 minutes (downstream service unavailable). Ray 2 modify is retired; edits now use Luma Ray 3.2.",
		"👻",
	],
	["fal.ai failed (504).", "😴"],
	[
		`fal.ai failed (422): [{"loc":["body"],"msg":"Invalid parameters in input, please check inputs and try again.","type":"invalid_request"}]`,
		"🧩",
	],
	// Stored by 2026-10-21.
	[
		`fal.ai failed (500): [{"loc":["body"],"msg":"Downstream service error","type":"downstream_service_error","input":{"video_url":"a file","detailed_analysis":true}}]`,
		"😴",
	],
	[
		`fal.ai failed (422): [{"loc":["body"],"msg":"Invalid input","type":"input_value_error"}]`,
		"🧩",
	],
	["Unexpected end of JSON input", "📦"],
	[`Unexpected token 'E', "Error prox"... is not valid JSON`, "📦"],
	[`Unexpected token 'C', "Container "... is not valid JSON`, "📦"],
	[
		`A delayRender() "Loading <Img> with src=http://127.0.0.1:8080/in/x.png" was called but not cleared after 28000ms. See https://remotion.dev/docs/timeout for help.`,
		"🐌",
	],
	[
		"waiting for the page to render the React component failed: timeout 33000ms exceeded",
		"🐌",
	],
	["The renderer took too long.", "🐌"],
	["The renderer didn't become available.", "🛠️"],
	["Durable Object reset because its code was updated.", "🔄"],
	[
		`fal.ai refused the request (403): "User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing."`,
		"🥲",
	],
];

describe("explainError", () => {
	it.each(SEEN)("reads %s calmly", (raw, emoji) => {
		const friendly = explainError(raw);
		expect(friendly?.emoji).toBe(emoji);
		expect(friendly?.raw).toBe(raw);
		expect(friendly?.title).not.toMatch(/[{}[\]]|\(\d{3}\)/);
	});

	it("says who ran out of credits and to ping the manager", () => {
		expect(
			explainError("OpenRouter answered 402: Insufficient credits"),
		).toMatchObject({
			title: "The OpenRouter account ran out of credits",
			hint: expect.stringContaining("manager"),
		});
	});

	it("names the minimum size a model wants", () => {
		expect(
			explainError("Minimum dimensions are 256x256 pixels. image_too_small")
				?.hint,
		).toContain("256×256 px");
	});

	it("doesn't blame fal.ai for a failure that isn't theirs", () => {
		expect(explainError("Upload failed (500).")?.title).toBe(
			"The service is napping",
		);
	});

	it("fits a file row in one line", () => {
		expect(briefError("fal.ai failed (504).")).toBe("😴 fal.ai is napping");
		expect(briefError("Pick a character first.")).toBe(
			"Pick a character first.",
		);
	});

	it("leaves plain sentences alone", () => {
		expect(explainError("Approve a disclaimer for this market first.")).toBe(
			null,
		);
		expect(explainError("The AI couldn't read the offer. Type it in.")).toBe(
			null,
		);
		expect(explainError("")).toBe(null);
	});
});
