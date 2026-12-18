/**
 * The request header that carries the caller's IP: `cf-connecting-ip` behind
 * Cloudflare's proxy, `x-real-ip` on Railway's edge. Set CLIENT_IP_HEADER to
 * choose; trust only the header your edge overwrites.
 */
export function clientIpHeader(): string {
	const configured = (
		globalThis as { process?: { env?: Record<string, string | undefined> } }
	).process?.env?.CLIENT_IP_HEADER;
	return configured?.trim().toLowerCase() || "x-real-ip";
}
