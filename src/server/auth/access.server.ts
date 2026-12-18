import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";
import { normalizeEmail, parseList } from "#/lib/normalize";

/**
 * Cloudflare Access identity verification.
 *
 * Identity comes only from a cryptographically validated Access JWT
 * (`Cf-Access-Jwt-Assertion`): signature against the team JWKS, issuer,
 * audience, and expiry. Plain email headers and client-supplied roles are
 * never trusted. Missing configuration or identity fails closed.
 */
export interface Identity {
	email: string;
	isAdmin: boolean;
	/** True for an email sign-in session, which the app can end. */
	canSignOut?: boolean;
}

export interface AccessConfig {
	teamDomain: string;
	/** One AUD tag, or several separated by commas (e.g. production and previews). */
	audience: string;
}

export interface IdentityConfig extends AccessConfig {
	adminEmails: readonly string[];
	jwks?: JWTVerifyGetKey;
	/** Local development override; only honoured with devMode on localhost. */
	devIdentityEmail?: string;
	devMode?: boolean;
}

const remoteJwks = new Map<string, JWTVerifyGetKey>();

/**
 * Access issues tokens with `iss` = `https://<team>.cloudflareaccess.com`.
 * Accept the configured team domain with or without the scheme or a
 * trailing slash so a bare hostname does not silently reject every token.
 */
export function normalizeTeamDomain(value: string): string {
	const trimmed = value.trim().replace(/\/+$/, "");
	if (!trimmed) return "";
	return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function jwksFor(teamDomain: string): JWTVerifyGetKey {
	let jwks = remoteJwks.get(teamDomain);
	if (!jwks) {
		jwks = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", teamDomain));
		remoteJwks.set(teamDomain, jwks);
	}
	return jwks;
}

export async function verifyAccessJwt(
	token: string,
	config: AccessConfig,
	jwks?: JWTVerifyGetKey,
): Promise<{ email: string } | null> {
	const audiences = parseList(config.audience);
	if (!token || !config.teamDomain || audiences.length === 0) return null;
	try {
		const issuer = normalizeTeamDomain(config.teamDomain);
		const { payload } = await jwtVerify(token, jwks ?? jwksFor(issuer), {
			issuer,
			audience: audiences,
			algorithms: ["RS256"],
			requiredClaims: ["exp"],
		});
		if (typeof payload.email !== "string" || !payload.email.includes("@"))
			return null;
		return { email: normalizeEmail(payload.email) };
	} catch {
		return null;
	}
}

export function roleFor(
	email: string,
	adminEmails: readonly string[],
): boolean {
	const normalized = normalizeEmail(email);
	return adminEmails.some((admin) => normalizeEmail(admin) === normalized);
}

function isLocalRequest(request: Request): boolean {
	const { hostname } = new URL(request.url);
	return (
		hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]"
	);
}

export async function resolveIdentity(
	request: Request,
	config: IdentityConfig,
): Promise<Identity | null> {
	if (config.devMode && config.devIdentityEmail && isLocalRequest(request)) {
		const email = normalizeEmail(config.devIdentityEmail);
		return { email, isAdmin: roleFor(email, config.adminEmails) };
	}
	const token = request.headers.get("cf-access-jwt-assertion");
	if (!token) return null;
	const verified = await verifyAccessJwt(token, config, config.jwks);
	if (!verified) return null;
	return {
		email: verified.email,
		isAdmin: roleFor(verified.email, config.adminEmails),
	};
}
