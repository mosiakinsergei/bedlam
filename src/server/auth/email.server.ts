/**
 * The sign-in email, sent through Resend. It carries a link that opens the
 * sign-in page with the code filled in (in the URL fragment, which browsers
 * never send to the server, so codes stay out of request logs) and the code
 * itself for typing on another device. The link signs nobody in on its own:
 * the page asks for a click, so mail scanners that open links can't use up
 * the code.
 */

export interface SignInEmail {
	to: string;
	code: string;
	/** The app's origin, e.g. https://bedlam.mdesign.team */
	origin: string;
	minutes: number;
}

export interface ResendConfig {
	apiKey: string;
	from: string;
}

export function signInLink(email: string, code: string, origin: string) {
	const fragment = new URLSearchParams({ email, code }).toString();
	return `${origin}/sign-in#${fragment}`;
}

function escapeHtml(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

export function renderSignInEmail(mail: SignInEmail) {
	const link = signInLink(mail.to, mail.code, mail.origin);
	const subject = "Sign in to Games Library";
	const text = [
		"Use this link to sign in to Games Library:",
		link,
		"",
		`Or enter this code: ${mail.code}`,
		"",
		`The link and code work once and expire in ${mail.minutes} minutes. If you didn't ask to sign in, ignore this email.`,
	].join("\n");
	const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="440" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td style="font-size:18px;font-weight:600;padding-bottom:16px">Sign in to Games Library</td></tr>
<tr><td style="padding-bottom:24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Sign in</a></td></tr>
<tr><td style="font-size:14px;color:#52525b;padding-bottom:8px">Or enter this code:</td></tr>
<tr><td style="font-size:28px;font-weight:700;letter-spacing:6px;font-family:ui-monospace,Menlo,monospace;padding-bottom:24px">${escapeHtml(mail.code)}</td></tr>
<tr><td style="font-size:13px;color:#71717a">The link and code work once and expire in ${mail.minutes} minutes. If you didn't ask to sign in, ignore this email.</td></tr>
</table></td></tr></table></body></html>`;
	return { subject, text, html };
}

export class EmailError extends Error {}

export async function sendSignInEmail(
	mail: SignInEmail,
	config: ResendConfig,
	fetcher: typeof fetch = fetch,
) {
	const { subject, text, html } = renderSignInEmail(mail);
	const response = await fetcher("https://api.resend.com/emails", {
		method: "POST",
		headers: {
			authorization: `Bearer ${config.apiKey}`,
			"content-type": "application/json",
		},
		body: JSON.stringify({
			from: config.from,
			to: [mail.to],
			subject,
			text,
			html,
		}),
	});
	if (!response.ok) {
		// Resend's error body names the problem (domain not verified, bad key);
		// it never contains the code or link.
		const detail = await response.text().catch(() => "");
		throw new EmailError(
			`Resend answered ${response.status}: ${detail.slice(0, 200)}`,
		);
	}
}
