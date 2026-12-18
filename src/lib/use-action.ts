import { useRouter } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { invalidateSearchIndex } from "#/features/search/search-cache";
import { explainError } from "./friendly-error";
import type { FailureCode, Result } from "./result";

export interface ActionFailure {
	code: FailureCode | "unknown";
	message: string;
	details?: string[];
}

/**
 * Runs an admin mutation, surfaces expected failures inline and as a toast,
 * and refreshes route data and the search projection on success.
 */
export function useAction<TInput, TValue>(
	fn: (opts: { data: TInput }) => Promise<Result<TValue>>,
	options: { success?: string } = {},
) {
	const router = useRouter();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<ActionFailure | null>(null);

	const run = useCallback(
		async (data: TInput): Promise<Result<TValue> | null> => {
			setPending(true);
			setError(null);
			try {
				const result = await fn({ data });
				if (result.ok) {
					if (options.success) toast.success(options.success);
					invalidateSearchIndex();
					await router.invalidate();
				} else {
					setError(result);
					// Listed checks are plain already; the form shows them all.
					if (result.details?.length && result.code !== "upstream")
						toast.error(
							result.details.length === 1
								? `👀 ${result.details[0]}`
								: `👀 A few things first: ${result.details.length} listed below.`,
						);
					else toastError(result.message);
				}
				return result;
			} catch (cause) {
				const message = describeError(cause);
				setError({ code: "unknown", message });
				toastError(message);
				return null;
			} finally {
				setPending(false);
			}
		},
		[fn, options.success, router],
	);

	return { run, pending, error, reset: () => setError(null) };
}

/** A failure toast in plain words, with an emoji when the cause is known. */
export function toastError(message: string, description?: string) {
	const friendly = explainError(message);
	if (friendly)
		toast.error(`${friendly.emoji} ${friendly.title}`, {
			description: friendly.hint,
		});
	else toast.error(message, description ? { description } : undefined);
}

export function describeError(cause: unknown): string {
	if (cause instanceof Error) {
		if (/Admin access required/.test(cause.message))
			return "Admin access is required for this change.";
		if (/Sign-in required/.test(cause.message))
			return "Your session expired. Reload to sign in again.";
		try {
			// Server-side validation errors arrive as serialized issue lists.
			const issues = JSON.parse(cause.message) as { message?: string }[];
			if (Array.isArray(issues) && issues[0]?.message)
				return issues.map((i) => i.message).join(" ");
		} catch {}
		return cause.message || "Something went wrong. Try again.";
	}
	return "Something went wrong. Try again.";
}

/** Posts a single file to an upload route and returns its Result. */
export async function postFile(
	url: string,
	file: File,
	fields: Record<string, string | number | null | undefined> = {},
): Promise<Result<unknown>> {
	const form = new FormData();
	form.set("file", file);
	for (const [key, value] of Object.entries(fields)) {
		if (value !== null && value !== undefined && value !== "")
			form.set(key, String(value));
	}
	try {
		const response = await fetch(url, {
			method: "POST",
			body: form,
			credentials: "same-origin",
		});
		const type = response.headers.get("Content-Type") ?? "";
		if (type.includes("application/json"))
			return (await response.json()) as Result<unknown>;
		return {
			ok: false,
			code: "validation",
			message:
				response.status === 403
					? "Admin access is required."
					: `Upload failed (${response.status}).`,
		};
	} catch {
		return {
			ok: false,
			code: "validation",
			message: "Network error. Check your connection and retry.",
		};
	}
}

/** Reads natural dimensions of a browser-renderable image, if possible. */
export function measureImage(
	file: File,
): Promise<{ width: number; height: number } | null> {
	if (!/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type))
		return Promise.resolve(null);
	return new Promise((resolve) => {
		const url = URL.createObjectURL(file);
		const img = new Image();
		img.onload = () => {
			resolve({ width: img.naturalWidth, height: img.naturalHeight });
			URL.revokeObjectURL(url);
		};
		img.onerror = () => {
			resolve(null);
			URL.revokeObjectURL(url);
		};
		img.src = url;
	});
}
