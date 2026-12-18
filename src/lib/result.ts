/** Expected mutation outcomes are returned, not thrown, so forms can react. */
export type FailureCode =
	| "conflict"
	| "validation"
	| "not_found"
	| "in_use"
	| "duplicate"
	// An outside service (the LLM or video model) failed or is not set up.
	| "upstream";

export type Result<T = undefined> =
	| { ok: true; value: T }
	| { ok: false; code: FailureCode; message: string; details?: string[] };

export const ok = <T = undefined>(value?: T): Result<T> => ({
	ok: true,
	value: value as T,
});

export const fail = (
	code: FailureCode,
	message: string,
	details?: string[],
): { ok: false; code: FailureCode; message: string; details?: string[] } => ({
	ok: false,
	code,
	message,
	details,
});

export const CONFLICT_MESSAGE =
	"Someone else changed this since you opened it. Reload to see their version, then reapply your edit.";
