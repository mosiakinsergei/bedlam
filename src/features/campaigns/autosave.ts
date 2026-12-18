import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Result } from "#/lib/result";
import { describeError } from "#/lib/use-action";
import { stableJson } from "./stable-json";

export type SaveStatus = "saved" | "saving" | "failed";

/** Where the page's revision is: the route and its loader data's record. */
export interface RevisionSource {
	routeId: string;
	record: string;
}
const CAMPAIGN: RevisionSource = {
	routeId: "/_app/campaigns/$campaignId",
	record: "campaign",
};

/** The record's revision as the route last loaded it. */
function loadedRevision(
	router: ReturnType<typeof useRouter>,
	source: RevisionSource,
) {
	const match = router.state.matches.find((m) => m.routeId === source.routeId);
	const data = match?.loaderData as
		| Record<string, { revision?: number } | undefined>
		| undefined;
	return data?.[source.record]?.revision;
}

/**
 * The working area saves as people work (owner, 2026-10-26: going to the
 * slot builder and back lost the typed offer). Saves run one at a time,
 * each with the revision the last one made; a save that meets another
 * part of the page's change reloads the revision and tries once more.
 * The page's data refreshes once the queue is empty.
 */
export function useCampaignAutosave(
	revision: number,
	/** The Resizer keeps its revision on its own route. */
	source: RevisionSource = CAMPAIGN,
) {
	const { routeId, record } = source;
	const router = useRouter();
	const rev = useRef(revision);
	useEffect(() => {
		rev.current = Math.max(rev.current, revision);
	}, [revision]);
	const queue = useRef<Promise<void>>(Promise.resolve());
	const waiting = useRef(0);
	const [status, setStatus] = useState<SaveStatus>("saved");
	const [error, setError] = useState<string | null>(null);
	const failed = useRef(false);

	const run = useCallback(
		(send: (revision: number) => Promise<Result<unknown>>) => {
			waiting.current += 1;
			setStatus("saving");
			queue.current = queue.current.then(async () => {
				try {
					let result = await send(rev.current);
					if (!result.ok && result.code === "conflict") {
						await router.invalidate();
						rev.current =
							loadedRevision(router, { routeId, record }) ?? rev.current;
						result = await send(rev.current);
					}
					if (result.ok) {
						rev.current += 1;
						failed.current = false;
						setError(null);
					} else {
						failed.current = true;
						setError(result.message);
					}
				} catch (cause) {
					failed.current = true;
					setError(describeError(cause));
				} finally {
					waiting.current -= 1;
					if (waiting.current === 0) {
						setStatus(failed.current ? "failed" : "saved");
						void router.invalidate();
					}
				}
			});
			return queue.current;
		},
		[router, routeId, record],
	);

	/** Resolves once every queued save is done; false when the last failed. */
	const idle = useCallback(async () => {
		await queue.current;
		return !failed.current;
	}, []);

	return { run, idle, status, error };
}

/**
 * Saves `value` a moment after it stops changing, and right away when the
 * editor closes. `saved` is the stored value; it replaces the local one
 * only when the local one has nothing unsaved, so a save coming back
 * never undoes a newer edit.
 */
export function useAutosaved<T>({
	saved,
	save,
	canSave = () => true,
	delay = 700,
}: {
	saved: T;
	save: (value: T) => Promise<unknown>;
	canSave?: (value: T) => boolean;
	delay?: number;
}) {
	const savedJson = stableJson(saved);
	const [value, setValue] = useState<T>(saved);
	const sent = useRef(savedJson);
	const latest = useRef(value);
	latest.current = value;
	const saveRef = useRef(save);
	saveRef.current = save;
	const canSaveRef = useRef(canSave);
	canSaveRef.current = canSave;

	// biome-ignore lint/correctness/useExhaustiveDependencies: savedJson stands for saved
	useEffect(() => {
		if (savedJson === sent.current) return;
		// Someone else's change (or a first value from the server): take it
		// unless this editor has something of its own not saved yet.
		if (stableJson(latest.current) !== sent.current) return;
		sent.current = savedJson;
		setValue(saved);
	}, [savedJson]);

	const flush = useCallback(() => {
		const next = latest.current;
		const json = stableJson(next);
		if (json === sent.current || !canSaveRef.current(next)) return;
		const before = sent.current;
		sent.current = json;
		void Promise.resolve(saveRef.current(next)).then((ok) => {
			// A failed save stays unsaved, so the next change or Retry sends it.
			if (ok === false && sent.current === json) sent.current = before;
		});
	}, []);

	const json = stableJson(value);
	useEffect(() => {
		if (json === sent.current) return;
		const timer = window.setTimeout(flush, delay);
		return () => window.clearTimeout(timer);
	}, [json, flush, delay]);
	// Leaving the page (the slot builder, another campaign) saves what is left.
	useEffect(() => flush, [flush]);

	return [value, setValue, flush] as const;
}
