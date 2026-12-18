import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { resolveIdentity, roleFor, verifyAccessJwt } from "./access.server";

const TEAM = "https://bedlam-test.cloudflareaccess.com";
const AUD = "aud-tag-123";
let privateKey: CryptoKey;
let otherKey: CryptoKey;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
	const pair = await generateKeyPair("RS256");
	const other = await generateKeyPair("RS256");
	privateKey = pair.privateKey;
	otherKey = other.privateKey;
	const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
	jwks = createLocalJWKSet({ keys: [jwk] });
});

function token(
	claims: Record<string, unknown>,
	opts: { key?: CryptoKey; iss?: string; aud?: string; exp?: string } = {},
) {
	return new SignJWT(claims)
		.setProtectedHeader({ alg: "RS256", kid: "k1" })
		.setIssuer(opts.iss ?? TEAM)
		.setAudience(opts.aud ?? AUD)
		.setIssuedAt()
		.setExpirationTime(opts.exp ?? "5m")
		.sign(opts.key ?? privateKey);
}

const cfg = { teamDomain: TEAM, audience: AUD };

describe("verifyAccessJwt", () => {
	it("accepts a valid token and normalizes email", async () => {
		const t = await token({ email: " Ana@Example.com " });
		expect(await verifyAccessJwt(t, cfg, jwks)).toEqual({
			email: "ana@example.com",
		});
	});
	it.each([
		["wrong audience", { aud: "other" }],
		["wrong issuer", { iss: "https://evil.cloudflareaccess.com" }],
		["expired", { exp: "-1m" }],
	])("rejects %s", async (_label, opts) => {
		const t = await token({ email: "a@x.com" }, opts);
		expect(await verifyAccessJwt(t, cfg, jwks)).toBeNull();
	});
	it("accepts a team domain configured without the https scheme", async () => {
		const t = await token({ email: "a@x.com" });
		const bare = { ...cfg, teamDomain: "bedlam-test.cloudflareaccess.com/" };
		expect(await verifyAccessJwt(t, bare, jwks)).toEqual({ email: "a@x.com" });
	});
	it("accepts any of several comma-separated audiences", async () => {
		const t = await token({ email: "a@x.com" });
		const both = { ...cfg, audience: `preview-aud, ${AUD}` };
		expect(await verifyAccessJwt(t, both, jwks)).toEqual({ email: "a@x.com" });
		const other = { ...cfg, audience: "preview-aud,second-aud" };
		expect(await verifyAccessJwt(t, other, jwks)).toBeNull();
	});
	it("rejects a bad signature", async () => {
		const t = await token({ email: "a@x.com" }, { key: otherKey });
		expect(await verifyAccessJwt(t, cfg, jwks)).toBeNull();
	});
	it("rejects tokens without an email (service tokens)", async () => {
		const t = await token({ common_name: "svc" });
		expect(await verifyAccessJwt(t, cfg, jwks)).toBeNull();
	});
	it("fails closed when configuration is missing", async () => {
		const t = await token({ email: "a@x.com" });
		expect(
			await verifyAccessJwt(t, { teamDomain: "", audience: AUD }, jwks),
		).toBeNull();
		expect(
			await verifyAccessJwt(t, { teamDomain: TEAM, audience: "" }, jwks),
		).toBeNull();
		expect(
			await verifyAccessJwt(t, { teamDomain: TEAM, audience: " , " }, jwks),
		).toBeNull();
	});
});

describe("resolveIdentity", () => {
	const admins = ["boss@example.com"];
	it("ignores a plain email header without a JWT", async () => {
		const req = new Request("https://bedlam.example.com/", {
			headers: { "cf-access-authenticated-user-email": "boss@example.com" },
		});
		expect(
			await resolveIdentity(req, { ...cfg, adminEmails: admins, jwks }),
		).toBeNull();
	});
	it("derives admin role from the verified email allowlist", async () => {
		const t = await token({ email: "BOSS@example.com" });
		const req = new Request("https://bedlam.example.com/", {
			headers: { "cf-access-jwt-assertion": t },
		});
		expect(
			await resolveIdentity(req, { ...cfg, adminEmails: admins, jwks }),
		).toEqual({ email: "boss@example.com", isAdmin: true });
	});
	it("defaults verified non-admins to viewer", async () => {
		const t = await token({ email: "designer@example.com" });
		const req = new Request("https://bedlam.example.com/", {
			headers: { "cf-access-jwt-assertion": t },
		});
		expect(
			await resolveIdentity(req, { ...cfg, adminEmails: admins, jwks }),
		).toEqual({ email: "designer@example.com", isAdmin: false });
	});
	it("honours the dev identity only for local requests when enabled", async () => {
		const local = new Request("http://localhost:3000/");
		const remote = new Request("https://bedlam.example.com/");
		const dev = {
			...cfg,
			adminEmails: admins,
			jwks,
			devIdentityEmail: "boss@example.com",
			devMode: true,
		};
		expect(await resolveIdentity(local, dev)).toEqual({
			email: "boss@example.com",
			isAdmin: true,
		});
		expect(await resolveIdentity(remote, dev)).toBeNull();
		expect(await resolveIdentity(local, { ...dev, devMode: false })).toBeNull();
	});
});

describe("roleFor", () => {
	it("requires exact normalized match", () => {
		expect(roleFor("boss@example.com.evil", ["boss@example.com"])).toBe(false);
		expect(roleFor("boss@example.com", [" Boss@Example.com "])).toBe(true);
	});
});
