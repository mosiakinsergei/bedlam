import { Button } from "@ui-sdk/react/button";
import { Field, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { OTPInput, OTPInputGroup, OTPInputSlot } from "@ui-sdk/react/otp-input";
import { Joystick } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader } from "#/components/ui/card";
import { Spinner } from "#/components/ui/spinner";

declare global {
	interface Window {
		turnstile?: {
			render: (
				el: HTMLElement,
				options: {
					sitekey: string;
					action: string;
					theme?: "auto";
					callback: (token: string) => void;
					"expired-callback": () => void;
					"error-callback": () => void;
				},
			) => string;
			reset: (id: string) => void;
			remove: (id: string) => void;
		};
	}
}

const TURNSTILE_SCRIPT =
	"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

function loadScript(src: string) {
	return new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = src;
		script.async = true;
		script.addEventListener("load", () => resolve());
		script.addEventListener("error", () => reject(new Error("Script failed")));
		document.head.appendChild(script);
	});
}

const CODE_SLOTS = [0, 1, 2, 3, 4, 5];
const RESEND_AFTER_SECONDS = 30;

type Step =
	| { kind: "email" }
	| { kind: "code"; email: string }
	/** Opened from the email: one click signs in, so link scanners can't. */
	| { kind: "confirm"; email: string; code: string };

/** Where to go after signing in: a same-site path, never back here. */
function nextPath() {
	const next = new URLSearchParams(window.location.search).get("next") ?? "/";
	try {
		// Resolving against our origin catches "//host" and "/\\host" tricks.
		const url = new URL(next, window.location.origin);
		if (url.origin !== window.location.origin) return "/";
		if (url.pathname.startsWith("/sign-in")) return "/";
		return url.pathname + url.search;
	} catch {
		return "/";
	}
}

async function post(path: string, body: unknown) {
	const response = await fetch(`/api/auth/${path}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		credentials: "same-origin",
		body: JSON.stringify(body),
	}).catch(() => null);
	if (!response)
		return {
			ok: false,
			error: "Couldn't reach the server. Check your connection and try again.",
		};
	const data = (await response.json().catch(() => ({}))) as {
		error?: string;
		captcha?: boolean;
	};
	return { ok: response.ok, ...data };
}

function useTurnstile(active: boolean) {
	const container = useRef<HTMLDivElement>(null);
	const widget = useRef<string | null>(null);
	const [token, setToken] = useState("");
	const [unavailable, setUnavailable] = useState(false);

	useEffect(() => {
		if (!active) return;
		let cancelled = false;
		(async () => {
			const settings = (await fetch("/api/auth/settings")
				.then((r) => r.json())
				.catch(() => ({}))) as { turnstileSiteKey?: string };
			if (!settings.turnstileSiteKey) {
				setUnavailable(true);
				return;
			}
			if (!window.turnstile) {
				await loadScript(TURNSTILE_SCRIPT).catch(() => setUnavailable(true));
			}
			if (cancelled || !container.current || !window.turnstile) return;
			widget.current = window.turnstile.render(container.current, {
				sitekey: settings.turnstileSiteKey,
				action: "sign-in",
				theme: "auto",
				callback: setToken,
				"expired-callback": () => setToken(""),
				"error-callback": () => setToken(""),
			});
		})();
		return () => {
			cancelled = true;
			if (widget.current) window.turnstile?.remove(widget.current);
			widget.current = null;
		};
	}, [active]);

	// Tokens work once; get a fresh one after every attempt.
	const reset = useCallback(() => {
		setToken("");
		if (widget.current) window.turnstile?.reset(widget.current);
	}, []);

	return { container, token, reset, unavailable };
}

export function SignInPage() {
	const [step, setStep] = useState<Step>({ kind: "email" });
	const [email, setEmail] = useState("");
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [resendIn, setResendIn] = useState(0);
	const turnstile = useTurnstile(step.kind !== "confirm");

	// The emailed link carries the address and code in the fragment.
	useEffect(() => {
		const hash = new URLSearchParams(window.location.hash.slice(1));
		const linkEmail = hash.get("email");
		const linkCode = hash.get("code");
		if (linkEmail && linkCode) {
			setStep({ kind: "confirm", email: linkEmail, code: linkCode });
			window.history.replaceState(
				null,
				"",
				window.location.pathname + window.location.search,
			);
		}
	}, []);

	useEffect(() => {
		if (resendIn <= 0) return;
		const timer = window.setTimeout(() => setResendIn((s) => s - 1), 1000);
		return () => window.clearTimeout(timer);
	}, [resendIn]);

	async function requestCode(address: string) {
		setError(null);
		setNotice(null);
		setBusy(true);
		const result = await post("email-otp/send-verification-otp", {
			email: address,
			turnstileToken: turnstile.token,
		});
		setBusy(false);
		turnstile.reset();
		if (!result.ok) {
			setError(result.error ?? "Something went wrong. Try again.");
			return false;
		}
		setCode("");
		setResendIn(RESEND_AFTER_SECONDS);
		return true;
	}

	async function sendCode(event: React.FormEvent) {
		event.preventDefault();
		if (await requestCode(email))
			setStep({ kind: "code", email: email.trim() });
	}

	async function resend(address: string) {
		if (await requestCode(address)) setNotice("A new email is on its way.");
	}

	async function signIn(signInEmail: string, otp: string) {
		setError(null);
		setNotice(null);
		setBusy(true);
		const result = await post("sign-in/email-otp", { email: signInEmail, otp });
		if (!result.ok) {
			setBusy(false);
			setCode("");
			setError(result.error ?? "That code didn't work. Request a new one.");
			return;
		}
		window.location.assign(nextPath());
	}

	function startOver() {
		setError(null);
		setNotice(null);
		setCode("");
		setStep({ kind: "email" });
	}

	const checking = !turnstile.token && !turnstile.unavailable;

	return (
		<main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
			<Card className="w-full max-w-sm">
				<CardHeader>
					<div className="mb-2 flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
						<Joystick className="size-5" aria-hidden />
					</div>
					<h1 className="text-xl leading-none font-semibold">Games Library</h1>
					<p className="text-sm text-muted-foreground">
						{step.kind === "email" &&
							"Sign in with your work email. We'll send you a link and a code."}
						{step.kind === "code" && (
							<>
								If{" "}
								<span className="font-medium text-foreground">
									{step.email}
								</span>{" "}
								has access, a sign-in email is on its way. Open the link, or
								enter the 6-digit code.
							</>
						)}
						{step.kind === "confirm" && (
							<>
								Sign in as{" "}
								<span className="font-medium text-foreground">
									{step.email}
								</span>
								.
							</>
						)}
					</p>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					{step.kind === "email" && (
						<form onSubmit={sendCode} className="flex flex-col gap-4">
							<Field invalid={error ? true : undefined}>
								<FieldLabel>Work email</FieldLabel>
								<Input
									type="email"
									autoComplete="email"
									inputMode="email"
									required
									autoFocus
									value={email}
									onValueChange={setEmail}
								/>
								{error && <FieldError match>{error}</FieldError>}
							</Field>
							<Button
								type="submit"
								data-variant="solid"
								className="w-full"
								focusableWhenDisabled
								disabled={busy || !turnstile.token || !email.trim()}
							>
								{busy && <Spinner />}
								Email me a sign-in link
							</Button>
						</form>
					)}
					{step.kind === "code" && (
						<form
							className="flex flex-col gap-4"
							onSubmit={(e) => {
								e.preventDefault();
								void signIn(step.email, code);
							}}
						>
							<Field invalid={error ? true : undefined}>
								<FieldLabel>Code</FieldLabel>
								<OTPInput
									autoFocus
									required
									readOnly={busy}
									value={code}
									onValueChange={(value) => {
										setCode(value);
										setError(null);
									}}
									onValueCommit={(value) => void signIn(step.email, value)}
								>
									<OTPInputGroup className="w-full">
										{CODE_SLOTS.map((index) => (
											<OTPInputSlot
												key={index}
												index={index}
												className="h-11 w-auto flex-1 text-lg"
											/>
										))}
									</OTPInputGroup>
								</OTPInput>
								{error && <FieldError match>{error}</FieldError>}
							</Field>
							<Button
								type="submit"
								data-variant="solid"
								className="w-full"
								focusableWhenDisabled
								disabled={busy || code.length !== CODE_SLOTS.length}
							>
								{busy && <Spinner />}
								Sign in
							</Button>
							<div className="flex flex-wrap justify-between gap-2">
								<Button
									focusableWhenDisabled
									disabled={busy || resendIn > 0 || !turnstile.token}
									onClick={() => void resend(step.email)}
								>
									{resendIn > 0
										? `Send again in ${resendIn}s`
										: "Send a new code"}
								</Button>
								<Button onClick={startOver}>Use a different email</Button>
							</div>
						</form>
					)}
					{step.kind === "confirm" && (
						<>
							{error && (
								<p role="alert" className="text-sm text-destructive">
									{error}
								</p>
							)}
							<Button
								autoFocus
								data-variant="solid"
								className="w-full"
								focusableWhenDisabled
								disabled={busy}
								onClick={() => void signIn(step.email, step.code)}
							>
								{busy && <Spinner />}
								Sign in
							</Button>
							{error && <Button onClick={startOver}>Request a new link</Button>}
						</>
					)}
					{/* Invisible in production; the dev test key still shows a small box. */}
					<div ref={turnstile.container} className="empty:hidden" />
					<p
						role="status"
						className="text-sm text-muted-foreground empty:hidden"
					>
						{notice}
						{!notice &&
							step.kind === "email" &&
							checking &&
							"Checking your browser…"}
					</p>
					{turnstile.unavailable && step.kind !== "confirm" && (
						<p role="alert" className="text-sm text-destructive">
							Sign-in isn't available right now. Reload the page, or try again
							later.
						</p>
					)}
				</CardContent>
			</Card>
		</main>
	);
}
