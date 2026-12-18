/**
 * After Effects copies of footage it can't import (owner, 2026-10-23): AE
 * reads neither WebM nor VP9's alpha, so the cut-out slot take came in as a
 * magenta placeholder. The render Worker's preview container makes a MOV
 * (ProRes 4444 with alpha, or H.264 without) next to the original, under a
 * key derived from it, so no table records it; the original stays for the
 * web. Shared by the app (export, serving, cleanup) and the render Worker.
 */

/** Stored types After Effects can't import as footage. */
const NOT_FOR_AE = new Set(["video/webm"]);

export function needsAeCopy(mime: string | null | undefined) {
	return NOT_FOR_AE.has((mime ?? "").split(";")[0].trim().toLowerCase());
}

/** The copy's R2 key: beside the original, deleted with it. */
export function aeCopyKey(key: string) {
	return `${key}.ae.mov`;
}

/** Keys of originals that may have a copy (WebM by their extension). */
export function mayHaveAeCopy(key: string) {
	return /\.webm$/i.test(key);
}

/** Where one conversion stands. */
export type AeCopyState =
	/** Stored in R2. */
	| "ready"
	/** Waiting for, or in, the converter. */
	| "queued"
	| "converting"
	/** ffmpeg couldn't convert it (or gave up); retried after an hour. */
	| "failed"
	/** No converter: a render Worker from before these copies. */
	| "unavailable";
