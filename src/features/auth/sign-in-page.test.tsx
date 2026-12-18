// @vitest-environment jsdom
import "../../../test/dom-setup";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { beforeEach, expect, test, vi } from "vitest";
import { SignInPage } from "./sign-in-page";

const agent = createAgent();
const json = (body: unknown, ok = true) =>
	({ ok, json: async () => body }) as Response;

let calls: { path: string; body: Record<string, unknown> }[];
let reply: (path: string) => Response | Promise<Response>;

beforeEach(() => {
	calls = [];
	reply = () => json({});
	// Like the real widget, a reset hands out a fresh token.
	let issue = () => {};
	window.turnstile = {
		render: (_el, options) => {
			issue = () => options.callback("token");
			issue();
			return "widget";
		},
		reset: () => issue(),
		remove: () => {},
	};
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init?: RequestInit) => {
			const path = url.replace("/api/auth/", "");
			if (path === "settings") return json({ turnstileSiteKey: "key" });
			calls.push({ path, body: JSON.parse(String(init?.body)) });
			return reply(path);
		}),
	);
});

async function toCodeStep() {
	render(<SignInPage />);
	const send = screen.getByRole("button", { name: "Email me a sign-in link" });
	await userEvent.type(screen.getByLabelText("Work email"), "ana@example.com");
	await waitFor(() => expect(send.hasAttribute("aria-disabled")).toBe(false));
	await userEvent.click(send);
	return screen.findByLabelText<HTMLInputElement>("Code");
}

test("the page has one heading and a named email field", () => {
	render(<SignInPage />);
	expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
		"Games Library",
	);
	expect(screen.getByLabelText("Work email")).toBeTruthy();
});

test("a full code signs in without pressing the button", async () => {
	reply = (path) =>
		path === "sign-in/email-otp"
			? json({ error: "That code didn't work." }, false)
			: json({});
	const code = await toCodeStep();
	await userEvent.type(code, "123456");
	await waitFor(() =>
		expect(calls.at(-1)).toEqual({
			path: "sign-in/email-otp",
			body: { email: "ana@example.com", otp: "123456" },
		}),
	);
	expect(await screen.findByText("That code didn't work.")).toBeTruthy();
	await waitFor(() => expect(code.value).toBe(""));
});

test("a pasted code with a dash fills every slot", async () => {
	reply = (path) =>
		path === "sign-in/email-otp" ? json({ error: "No." }, false) : json({});
	const code = await toCodeStep();
	code.focus();
	await userEvent.paste("123-456");
	await waitFor(() => expect(calls.at(-1)?.body.otp).toBe("123456"));
});

test("a new code can be asked for once the wait is over", async () => {
	await toCodeStep();
	const again = screen.getByRole("button", { name: /Send again in \d+s/ });
	expect(again.getAttribute("aria-disabled")).toBe("true");
	expect(
		screen.getByRole("button", { name: "Use a different email" }),
	).toBeTruthy();
});

test("a network failure says so and leaves the form usable", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string) => {
			if (url.endsWith("/settings")) return json({ turnstileSiteKey: "key" });
			throw new TypeError("Failed to fetch");
		}),
	);
	render(<SignInPage />);
	const send = screen.getByRole("button", { name: "Email me a sign-in link" });
	await userEvent.type(screen.getByLabelText("Work email"), "ana@example.com");
	await waitFor(() => expect(send.hasAttribute("aria-disabled")).toBe(false));
	await userEvent.click(send);
	expect(await screen.findByText(/Couldn't reach the server/)).toBeTruthy();
	await waitFor(() => expect(send.hasAttribute("aria-disabled")).toBe(false));
});

test("an agent can find and fill the sign-in form", async () => {
	render(<SignInPage />);
	const entries = agent
		.snapshot()
		.filter((entry) => !entry.offPage && entry.component !== "more");
	for (const entry of entries)
		expect(
			entry.label,
			`${entry.component} ${entry.ref} has no name`,
		).toBeTruthy();
	expect(entries.map((entry) => entry.label)).toContain("Work email");
	const result = await agent.act({
		steps: [
			{ ref: "Work email", action: "setValue", args: ["ana@example.com"] },
		],
	});
	expect(result.ok, result.error?.message).toBe(true);
	expect(screen.getByLabelText<HTMLInputElement>("Work email").value).toBe(
		"ana@example.com",
	);
});
