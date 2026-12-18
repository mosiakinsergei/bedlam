import {
	type AeCopyState,
	aeCopyKey,
	mayHaveAeCopy,
	needsAeCopy,
} from "#/render/ae-copy";
import type { RenderSpec } from "#/render/spec";
import type { Renderer } from "../db/campaign-renders.server";

/**
 * After Effects copies of the WebM footage a campaign's videos use (the
 * cut-out slot take, a WebM gameplay recording): AE imports neither WebM
 * nor its alpha. The render Worker's preview container makes each copy
 * once and stores it beside the original (`aeCopyKey`); the export waits
 * for them and packs the copy in place of the WebM.
 */

/** One WebM a format uses and where its copy stands. */
export interface AeFootageFile {
	/** The original's R2 key. */
	key: string;
	state: AeCopyState;
}

/** The files of `specs` After Effects can't import, by file name. */
export function webmFiles(specs: Pick<RenderSpec, "files">[]) {
	const files = new Map<string, string>();
	for (const spec of specs)
		for (const [name, file] of Object.entries(spec.files))
			if (needsAeCopy(file.mime) && !files.has(name)) files.set(name, file.key);
	return files;
}

/**
 * Where each original's copy stands, asking the render Worker to make the
 * missing ones. A render Worker that can't (or isn't bound) leaves them
 * "unavailable"; the export then shows placeholders for them.
 */
export async function aeCopyStates(
	bucket: R2Bucket,
	renderer: Renderer | null,
	keys: string[],
): Promise<Record<string, AeCopyState>> {
	const states: Record<string, AeCopyState> = {};
	const missing: string[] = [];
	for (const key of new Set(keys)) {
		if (await bucket.head(aeCopyKey(key))) states[key] = "ready";
		else missing.push(key);
	}
	if (!missing.length) return states;
	let asked: Record<string, "queued" | "converting" | "failed"> = {};
	try {
		asked = (await renderer?.convertForAe?.(missing)) ?? {};
	} catch (error) {
		console.error(
			"asking for After Effects copies failed",
			error instanceof Error ? error.message : error,
		);
	}
	for (const key of missing) states[key] = asked[key] ?? "unavailable";
	return states;
}

/** Asks for a copy as soon as an original is stored, so exports find it made. */
export async function requestAeCopy(renderer: Renderer | null, key: string) {
	if (!mayHaveAeCopy(key)) return;
	try {
		await renderer?.convertForAe?.([key]);
	} catch (error) {
		console.error(
			"asking for an After Effects copy failed",
			error instanceof Error ? error.message : error,
		);
	}
}

/** `keys` and the AE copies that may sit beside them, for deleting both. */
export function withAeCopies(keys: string[]) {
	return [...keys, ...keys.filter(mayHaveAeCopy).map(aeCopyKey)];
}
