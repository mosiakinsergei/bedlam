/**
 * The server and job of `container_job` ("<server>:<job id>"; the job is
 * empty until the server took it). A plain job id is from before there were
 * several servers: it runs on the old single one (server null).
 */
export function jobOf(value: string | null): {
	server: number | null;
	job: string | null;
} {
	if (!value) return { server: null, job: null };
	const match = /^(\d+):(.*)$/.exec(value);
	if (!match) return { server: null, job: value };
	return { server: Number(match[1]), job: match[2] || null };
}

/** A render killed by a signal (the instance being stopped), not by its input. */
export function interruptedBySignal(error: string | null | undefined) {
	return /signal SIG(TERM|KILL|INT)\b/.test(error ?? "");
}
