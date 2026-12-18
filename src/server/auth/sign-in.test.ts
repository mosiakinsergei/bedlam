import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestD1 } from "../../../test/d1";
import { isAllowedEmail, parseEmail } from "./allowlist";
import { createAuth } from "./auth.server";
import { renderSignInEmail, signInLink } from "./email.server";
import { consume } from "./rate-limit.server";
import { handleAuthRequest, type SignInDeps } from "./sign-in.server";
import { TEST_TURNSTILE, verifyTurnstile } from "./turnstile.server";

const ORIGIN = "https://library.example.com";
const allowlist = {
	emails: ["guest@partner.example"],
	domains: ["studio.example"],
	adminEmails: ["boss@other.example"],
};

describe("allowlist", () => {
	it("admits listed addresses, listed domains and admins", () => {
		expect(isAllowedEmail("Ana@Studio.example", allowlist)).toBe(true);
		expect(isAllowedEmail("guest@partner.example", allowlist)).toBe(true);
		expect(isAllowedEmail("boss@other.example", allowlist)).toBe(true);
	});

	it("refuses other domains, subdomains and look-alikes", () => {
		expect(isAllowedEmail("ana@evil.example", allowlist)).toBe(false);
		expect(isAllowedEmail("ana@sub.studio.example", allowlist)).toBe(false);
		expect(isAllowedEmail("ana@studio.example.evil.com", allowlist)).toBe(
			false,
		);
		expect(isAllowedEmail("ana@studio.example@evil.com", allowlist)).toBe(
			false,
		);
		expect(isAllowedEmail('"ana@studio.example"@evil.com', allowlist)).toBe(
			false,
		);
		expect(isAllowedEmail("other@partner.example", allowlist)).toBe(false);
	});

	it("admits only admins when nothing else is configured", () => {
		const empty = { emails: [], domains: [], adminEmails: ["a@b.example"] };
		expect(isAllowedEmail("a@b.example", empty)).toBe(true);
		expect(isAllowedEmail("c@b.example", empty)).toBe(false);
	});

	it("rejects malformed input", () => {
		expect(parseEmail("not an email")).toBeNull();
		expect(parseEmail("a b@c.example")).toBeNull();
		expect(parseEmail(`${"a".repeat(250)}@c.example`)).toBeNull();
		expect(parseEmail(42)).toBeNull();
		expect(parseEmail("  Ana@Studio.Example ")).toBe("ana@studio.example");
	});
});

describe("turnstile", () => {
	const answer = (body: unknown) =>
		vi.fn(async () => new Response(JSON.stringify(body)));

	it("needs success, our hostname and the sign-in action", async () => {
		const check = {
			secret: "s",
			token: "t",
			ip: null,
			hostname: "library.example.com",
		};
		expect(
			await verifyTurnstile(
				check,
				answer({
					success: true,
					hostname: "library.example.com",
					action: "sign-in",
				}),
			),
		).toBe(true);
		expect(
			await verifyTurnstile(
				check,
				answer({ success: true, hostname: "evil.com", action: "sign-in" }),
			),
		).toBe(false);
		expect(
			await verifyTurnstile(
				check,
				answer({ success: true, hostname: "library.example.com", action: "x" }),
			),
		).toBe(false);
		expect(await verifyTurnstile(check, answer({ success: false }))).toBe(
			false,
		);
	});

	it("fails closed without a secret, token or network", async () => {
		const ok = answer({ success: true });
		expect(
			await verifyTurnstile(
				{ secret: "", token: "t", ip: null, hostname: "h" },
				ok,
			),
		).toBe(false);
		expect(
			await verifyTurnstile(
				{ secret: "s", token: "", ip: null, hostname: "h" },
				ok,
			),
		).toBe(false);
		const down = vi.fn(async () => {
			throw new Error("offline");
		});
		expect(
			await verifyTurnstile(
				{ secret: "s", token: "t", ip: null, hostname: "h" },
				down,
			),
		).toBe(false);
	});
});

describe("rate limits", () => {
	it("counts within a window and starts again after it", async () => {
		const db = createTestD1();
		const limit = { max: 2, windowSeconds: 60 };
		const t = 1_000_000_000_000;
		expect(await consume(db, "k", limit, t)).toBe(true);
		expect(await consume(db, "k", limit, t + 1000)).toBe(true);
		expect(await consume(db, "k", limit, t + 2000)).toBe(false);
		expect(await consume(db, "other", limit, t + 2000)).toBe(true);
		expect(await consume(db, "k", limit, t + 61_000)).toBe(true);
	});
});

describe("sign-in email", () => {
	it("keeps the code out of the URL the server sees", () => {
		const link = signInLink("ana@studio.example", "123456", ORIGIN);
		const url = new URL(link);
		expect(url.pathname).toBe("/sign-in");
		expect(url.search).toBe("");
		expect(url.hash).toContain("code=123456");
	});

	it("escapes the address in the HTML", () => {
		const { html } = renderSignInEmail({
			to: "a<b>@studio.example",
			code: "123456",
			origin: ORIGIN,
			minutes: 10,
		});
		expect(html).not.toContain("<b>");
		expect(html).toContain("123456");
	});
});

describe("sign-in endpoints", () => {
	let db: D1Database;
	let sent: { email: string; code: string }[];
	let deps: SignInDeps;
	let ip = 0;

	const request = (
		path: string,
		body: unknown,
		headers: Record<string, string> = {},
	) =>
		new Request(`${ORIGIN}/api/auth/${path}`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				origin: ORIGIN,
				"sec-fetch-site": "same-origin",
				"cf-connecting-ip": `198.51.100.${ip}`,
				...headers,
			},
			body: JSON.stringify(body),
		});

	const send = (email: string, extra: Record<string, unknown> = {}) =>
		handleAuthRequest(
			request("email-otp/send-verification-otp", {
				email,
				turnstileToken: "token",
				...extra,
			}),
			deps,
		);

	const events = async () =>
		(
			await db
				.prepare("SELECT kind, email FROM auth_events ORDER BY id")
				.all<{ kind: string; email: string | null }>()
		).results;

	beforeEach(() => {
		ip += 1;
		db = createTestD1();
		sent = [];
		const auth = createAuth({
			db,
			secret: "test-secret-that-is-long-enough-for-better-auth",
			origin: ORIGIN,
			allowlist,
			async sendCode(email, code) {
				sent.push({ email, code });
			},
		});
		deps = {
			auth,
			db,
			allowlist,
			turnstileSecret: TEST_TURNSTILE.secret,
			hostname: "library.example.com",
			fetcher: vi.fn(
				async () => new Response(JSON.stringify({ success: true })),
			),
		};
	});

	it("sends a code to an allowed address and signs in with it", async () => {
		const response = await send("Ana@Studio.example");
		expect(response.status).toBe(200);
		expect(sent).toHaveLength(1);
		expect(sent[0].email).toBe("ana@studio.example");
		expect(sent[0].code).toMatch(/^\d{6}$/);

		const signIn = await handleAuthRequest(
			request("sign-in/email-otp", {
				email: "ana@studio.example",
				otp: sent[0].code,
			}),
			deps,
		);
		expect(signIn.status).toBe(200);
		const cookies = signIn.headers.getSetCookie().join("\n");
		expect(cookies).toMatch(/__Secure-games-library\.session_token=/);
		expect(cookies).toMatch(/HttpOnly/i);

		const cookieHeader = signIn.headers
			.getSetCookie()
			.map((c) => c.split(";")[0])
			.join("; ");
		const session = await deps.auth.api.getSession({
			headers: new Headers({ cookie: cookieHeader }),
		});
		expect(session?.user.email).toBe("ana@studio.example");

		// The code works once.
		const again = await handleAuthRequest(
			request("sign-in/email-otp", {
				email: "ana@studio.example",
				otp: sent[0].code,
			}),
			deps,
		);
		expect(again.status).toBe(400);
		expect((await events()).map((e) => e.kind)).toEqual([
			"code_sent",
			"signed_in",
			"sign_in_failed",
		]);
	});

	it("answers the same for an address without access and sends nothing", async () => {
		const allowed = await send("ana@studio.example");
		const refused = await send("eve@evil.example");
		expect(refused.status).toBe(allowed.status);
		expect(await refused.json()).toEqual(await allowed.json());
		expect(sent.map((s) => s.email)).toEqual(["ana@studio.example"]);
		const verifications = await db
			.prepare("SELECT identifier FROM auth_verifications")
			.all<{ identifier: string }>();
		expect(verifications.results.map((v) => v.identifier).join()).not.toContain(
			"evil",
		);
	});

	it("never creates an account outside the allowlist", async () => {
		await expect(
			deps.auth.api.signInEmailOTP({
				body: { email: "eve@evil.example", otp: "000000" },
			}),
		).rejects.toThrow();
		const users = await db.prepare("SELECT email FROM auth_users").all();
		expect(users.results).toHaveLength(0);
	});

	it("refuses a code for an address that has since lost access", async () => {
		await send("guest@partner.example");
		const narrowed = { ...allowlist, emails: [] };
		const response = await handleAuthRequest(
			request("sign-in/email-otp", {
				email: "guest@partner.example",
				otp: sent[0].code,
			}),
			{ ...deps, allowlist: narrowed },
		);
		expect(response.status).toBe(400);
		expect(response.headers.getSetCookie()).toHaveLength(0);
	});

	it("rejects a failed security check before anything else", async () => {
		deps.fetcher = vi.fn(
			async () => new Response(JSON.stringify({ success: false })),
		);
		const response = await send("ana@studio.example");
		expect(response.status).toBe(400);
		expect(sent).toHaveLength(0);
		expect((await events()).map((e) => e.kind)).toEqual(["captcha_failed"]);
	});

	it("stops after three wrong codes", async () => {
		await send("ana@studio.example");
		const wrong = sent[0].code === "000000" ? "111111" : "000000";
		for (let i = 0; i < 3; i++) {
			const r = await handleAuthRequest(
				request("sign-in/email-otp", {
					email: "ana@studio.example",
					otp: wrong,
				}),
				deps,
			);
			expect(r.status).toBe(400);
		}
		const right = await handleAuthRequest(
			request("sign-in/email-otp", {
				email: "ana@studio.example",
				otp: sent[0].code,
			}),
			deps,
		);
		expect(right.status).toBe(400);
	});

	it("limits codes per address, silently", async () => {
		for (let i = 0; i < 7; i++) {
			const r = await send("ana@studio.example", {});
			expect(r.status).toBe(200);
		}
		expect(sent).toHaveLength(5);
	});

	it("limits requests per IP", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++)
			statuses.push((await send(`u${i}@studio.example`)).status);
		expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
		expect(statuses.slice(10)).toEqual([429, 429]);
	});

	it("ignores extra account fields on sign-in", async () => {
		await send("ana@studio.example");
		await handleAuthRequest(
			request("sign-in/email-otp", {
				email: "ana@studio.example",
				otp: sent[0].code,
				name: "Admin",
				image: "https://evil.example/x.png",
			}),
			deps,
		);
		const user = await db
			.prepare("SELECT name, image FROM auth_users")
			.first<{ name: string; image: string | null }>();
		expect(user).toEqual({ name: "", image: null });
	});

	it("exposes nothing else better-auth offers", async () => {
		for (const path of [
			"sign-up/email",
			"sign-in/email",
			"update-user",
			"delete-user",
			"email-otp/reset-password",
			"list-sessions",
		]) {
			const r = await handleAuthRequest(
				request(path, {
					email: "ana@studio.example",
					password: "x".repeat(12),
				}),
				deps,
			);
			expect(r.status).toBe(404);
		}
		const get = await handleAuthRequest(
			new Request(`${ORIGIN}/api/auth/get-session`),
			deps,
		);
		expect(get.status).toBe(404);
	});

	it("rejects cross-site posts", async () => {
		const r = await handleAuthRequest(
			request(
				"email-otp/send-verification-otp",
				{ email: "ana@studio.example", turnstileToken: "t" },
				{ "sec-fetch-site": "cross-site", origin: "https://evil.example" },
			),
			deps,
		);
		expect(r.status).toBe(403);
		expect(sent).toHaveLength(0);
	});
});
