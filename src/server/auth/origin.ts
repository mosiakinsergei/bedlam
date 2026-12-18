/**
 * The origin email sign-in runs on for this request: the production origin,
 * or a Worker preview URL (`<version>-addx-library.<account>.workers.dev`)
 * when its hostname ends with the configured preview suffix. Links, cookies
 * and Turnstile checks then belong to the host the person is actually on.
 */
export function signInOrigin(
	configured: string,
	previewSuffix: string,
	requestUrl: string | undefined,
): string {
	if (!previewSuffix || !requestUrl) return configured;
	const url = new URL(requestUrl);
	const suffix = previewSuffix.toLowerCase();
	const host = url.hostname.toLowerCase();
	if (
		url.protocol === "https:" &&
		host.endsWith(suffix) &&
		host.length > suffix.length &&
		/^[a-z0-9-]+$/.test(host.slice(0, -suffix.length))
	) {
		return url.origin;
	}
	return configured;
}
