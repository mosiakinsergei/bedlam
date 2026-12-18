import { env, waitUntil } from "cloudflare:workers";
import { DEFAULT_MAX_UPLOAD_BYTES } from "#/features/assets/files";
import { DEFAULT_MAX_MOTION_BYTES } from "#/features/motion/files";
import { parseList } from "#/lib/normalize";
import { signInOrigin } from "./auth/origin";
import { TEST_TURNSTILE } from "./auth/turnstile.server";
import type { Renderer } from "./db/campaign-renders.server";
import { requestAeCopy } from "./storage/ae-footage.server";

/** Server-only bindings and configuration. Never import from client code. */
export function getDb(): D1Database {
	return env.DB;
}

export function getMedia(): R2Bucket {
	return env.MEDIA;
}

/** Lets work started by a request run on for a while after the response. */
export function keepAlive(work: Promise<unknown>) {
	waitUntil(work.catch(() => undefined));
}

function str(name: string): string {
	const value = (env as unknown as Record<string, unknown>)[name];
	return typeof value === "string" ? value.trim() : "";
}

/**
 * The render Worker (render/), bound as the RENDERER service. Null until
 * that Worker is deployed and bound.
 */
export function getRenderer(): Renderer | null {
	const binding = (env as unknown as Record<string, unknown>).RENDERER;
	return binding && typeof binding === "object" ? (binding as Renderer) : null;
}

/** The Images binding, or null where it isn't bound. */
export function getImages(): ImagesBinding | null {
	const binding = (env as unknown as Record<string, unknown>).IMAGES;
	return binding && typeof binding === "object"
		? (binding as ImagesBinding)
		: null;
}

/**
 * AI provider keys for campaigns (Worker secrets), empty when unset, and
 * what follows a stored cut-out (its After Effects copy).
 */
export function getAiKeys() {
	return {
		openrouterKey: str("OPENROUTER_API_KEY"),
		falKey: str("FAL_KEY"),
		onCutoutStored: (key: string) => requestAeCopy(getRenderer(), key),
	};
}

/**
 * Email sign-in settings. Secrets (BETTER_AUTH_SECRET, RESEND_API_KEY,
 * TURNSTILE_SECRET_KEY) are Worker secrets; the rest are vars. Local dev gets
 * a throwaway secret and Cloudflare's always-pass Turnstile test keys; a
 * deployed Worker without a secret has email sign-in switched off.
 */
export function getAuthConfig(request?: Request) {
	const dev = import.meta.env.DEV;
	const origin = signInOrigin(
		str("BETTER_AUTH_URL").replace(/\/+$/, ""),
		str("PREVIEW_HOST_SUFFIX"),
		request?.url,
	);
	return {
		secret:
			str("BETTER_AUTH_SECRET") ||
			(dev ? "local-development-only-secret-not-for-deployment" : ""),
		origin: origin || (dev ? "http://localhost:3000" : ""),
		allowlist: {
			emails: parseList(str("ALLOWED_EMAILS")),
			domains: parseList(str("ALLOWED_EMAIL_DOMAINS")),
			adminEmails: parseList(str("ADMIN_EMAILS")),
		},
		resendKey: str("RESEND_API_KEY"),
		emailFrom: str("AUTH_EMAIL_FROM"),
		turnstileSiteKey:
			str("TURNSTILE_SITE_KEY") || (dev ? TEST_TURNSTILE.siteKey : ""),
		turnstileSecret:
			str("TURNSTILE_SECRET_KEY") || (dev ? TEST_TURNSTILE.secret : ""),
		/** Local dev without a Resend key prints the sign-in link to the console. */
		logCodes: dev,
	};
}

export function getConfig() {
	const maxUpload = Number.parseInt(str("MAX_UPLOAD_BYTES"), 10);
	const maxMotion = Number.parseInt(str("MAX_MOTION_UPLOAD_BYTES"), 10);
	const jira = str("JIRA_BASE_URL");
	return {
		teamDomain: str("ACCESS_TEAM_DOMAIN"),
		audience: str("ACCESS_AUD"),
		adminEmails: parseList(str("ADMIN_EMAILS")),
		// Dev identity is read only in Vite dev builds; production builds
		// compile `import.meta.env.DEV` to false and never consult it.
		devIdentityEmail: import.meta.env.DEV ? str("DEV_IDENTITY_EMAIL") : "",
		devMode: import.meta.env.DEV,
		jiraBaseUrl: /^https:\/\//.test(jira) ? jira : null,
		maxUploadBytes:
			Number.isFinite(maxUpload) && maxUpload > 0
				? maxUpload
				: DEFAULT_MAX_UPLOAD_BYTES,
		maxMotionBytes:
			Number.isFinite(maxMotion) && maxMotion > 0
				? maxMotion
				: DEFAULT_MAX_MOTION_BYTES,
	};
}
