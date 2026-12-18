import type { Result } from "#/lib/result";
import { MOTION_PART_RETRIES, type MotionKind } from "./files";

/** Browser side of chunked uploads (motion files, brand kit videos). Parts go one at a time per file. */

/** `retryable` marks network failures and server errors, not rejected input. */
type Reply<T> = Result<T> & { retryable?: boolean };

async function call<T>(url: string, init: RequestInit): Promise<Reply<T>> {
	try {
		const response = await fetch(url, { credentials: "same-origin", ...init });
		const type = response.headers.get("Content-Type") ?? "";
		if (type.includes("application/json"))
			return (await response.json()) as Result<T>;
		return {
			ok: false,
			code: "validation",
			message:
				response.status === 403
					? "Admin access is required."
					: `Upload failed (${response.status}).`,
			retryable: response.status >= 500,
		};
	} catch {
		return {
			ok: false,
			code: "validation",
			message: "Network error. Check your connection and retry.",
			retryable: true,
		};
	}
}

const postJson = <T>(url: string, body: unknown) =>
	call<T>(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});

export function uploadMotionFile(
	gameId: string,
	file: File,
	kind: MotionKind,
	onProgress: (fraction: number) => void,
	signal?: AbortSignal,
): Promise<Result<{ id: string }>> {
	return uploadInParts(
		`/api/games/${gameId}/motion`,
		{ filename: file.name, byteSize: file.size, kind },
		(uploadId) => `/api/motion-uploads/${encodeURIComponent(uploadId)}`,
		file,
		onProgress,
		signal,
	);
}

/**
 * Starts an upload at `startUrl`, sends the file's parts to
 * `{base}/parts/{n}`, then completes it, aborting on any failure.
 */
export async function uploadInParts(
	startUrl: string,
	startBody: Record<string, unknown>,
	baseFor: (uploadId: string) => string,
	file: File,
	onProgress: (fraction: number) => void,
	signal?: AbortSignal,
): Promise<Result<{ id: string }>> {
	const started = await postJson<{
		uploadId: string;
		partSize: number;
		partCount: number;
	}>(startUrl, startBody);
	if (!started.ok) return started;
	const { uploadId, partSize, partCount } = started.value;
	const base = baseFor(uploadId);
	const abort = () => postJson(`${base}/abort`, {});

	const parts: { partNumber: number; etag: string }[] = [];
	for (let n = 1; n <= partCount; n++) {
		const chunk = file.slice(
			(n - 1) * partSize,
			Math.min(n * partSize, file.size),
		);
		let result: Reply<{ partNumber: number; etag: string }> | null = null;
		for (let attempt = 0; attempt < MOTION_PART_RETRIES; attempt++) {
			if (signal?.aborted) {
				await abort();
				return { ok: false, code: "validation", message: "Upload cancelled." };
			}
			result = await call(`${base}/parts/${n}`, {
				method: "PUT",
				headers: { "Content-Type": "application/octet-stream" },
				body: chunk,
			});
			// A rejected file (wrong type, size mismatch) won't succeed on retry.
			if (result.ok || !result.retryable) break;
		}
		if (!result?.ok) {
			await abort();
			return (
				result ?? { ok: false, code: "validation", message: "Upload failed." }
			);
		}
		parts.push(result.value);
		onProgress(n / partCount);
	}
	const done = await postJson<{ id: string }>(`${base}/complete`, { parts });
	if (!done.ok) await abort();
	return done;
}
