import { GENERATION_LIMIT_MS } from "#/lib/generation-limit";

/**
 * How far a campaign has got, worked out from what the database records
 * rather than stored (owner, 2026-10-15). Video campaigns run script →
 * opening shot → hook clip → slot take → videos; static-only campaigns run
 * art → files.
 */

/** What `listCampaigns` reads per campaign, in plain values. */
export interface ProgressFacts {
	hasScript: boolean;
	/**
	 * A static campaign nobody made hook stills, clips or videos for (the
	 * person's own art, uploaded as the opening still too, doesn't count).
	 */
	staticOnly: boolean;
	/** A picked opening still (people always pick it). */
	opening: boolean;
	/** A picked, finished vertical hook clip. */
	clip: boolean;
	clipsDone: number;
	clipsFailed: number;
	/** Oldest queued or running hook job (stills, clips, YouTube takes), if any. */
	jobsBusySince: string | null;
	/**
	 * The slot take in the videos was a person's: picked by hand, or an edit
	 * someone asked for. An automatic pick doesn't count (owner, 2026-10-15:
	 * "almost certainly garbage").
	 */
	slotPicked: boolean;
	/**
	 * The campaign's slot is built from game art: the video draws the built
	 * slot (approved, else the game's default), so there's no take to pick.
	 */
	slotBuilt: boolean;
	/** Takes on offer (not removed). */
	slots: number;
	slotsDone: number;
	slotsFailed: number;
	slotsBusySince: string | null;
	/** Some render batch finished every format. */
	videosRendered: boolean;
	/** The latest batch's failed formats. */
	videosFailed: number;
	videosBusySince: string | null;
	/** Static art to build the ads on (a picked image). */
	art: boolean;
	staticRendered: boolean;
	staticFailed: number;
	staticBusySince: string | null;
}

export type StepId =
	| "script"
	| "opening"
	| "clip"
	| "slot"
	| "videos"
	| "art"
	| "files";

export interface Step {
	id: StepId;
	/** What to do next, when it isn't done. */
	label: string;
	done: boolean;
}

export type Flag =
	| { kind: "working"; label: string }
	| { kind: "stuck"; label: string }
	| { kind: "failed"; label: string };

export interface Progress {
	kind: "video" | "static";
	steps: Step[];
	/** The first step not done; null when the campaign is finished. */
	next: Step | null;
	/** "Videos ready" / "Files ready", or the next step's label. */
	label: string;
	doneCount: number;
	flags: Flag[];
}

/** Nothing generated may take longer than 10 minutes (owner, 2026-10-15). */
export const WORK_STUCK_MS = GENERATION_LIMIT_MS;
/** Renders take minutes; an hour without a result means it stopped. */
export const RENDER_STUCK_MS = 60 * 60 * 1000;

const plural = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

export function campaignProgress(f: ProgressFacts, now = Date.now()): Progress {
	const flags: Flag[] = [];
	const busy = (since: string | null, limit: number, what: string) => {
		if (!since) return false;
		flags.push(
			now - Date.parse(since) > limit
				? { kind: "stuck", label: `${what} stuck` }
				: { kind: "working", label: `${what} in progress` },
		);
		return true;
	};

	if (f.staticOnly) {
		const steps: Step[] = [
			{ id: "art", label: "Make the art", done: f.art },
			{ id: "files", label: "Render the files", done: f.staticRendered },
		];
		const rendering = busy(f.staticBusySince, RENDER_STUCK_MS, "Files");
		if (!rendering && f.staticFailed > 0)
			flags.push({
				kind: "failed",
				label: `${plural(f.staticFailed, "file", "files")} failed`,
			});
		return finish("static", steps, "Files ready", flags);
	}

	// Older campaigns rendered before slot production have no takes at all,
	// and a built slot needs none.
	const slotStep = !f.slotBuilt && (f.slots > 0 || !f.videosRendered);
	const steps: Step[] = [
		{ id: "script", label: "Write the script", done: f.hasScript },
		{ id: "opening", label: "Pick the opening shot", done: f.opening },
		{ id: "clip", label: "Animate the hook", done: f.clip },
		...(slotStep
			? [{ id: "slot", label: "Pick a slot take", done: f.slotPicked } as Step]
			: []),
		{ id: "videos", label: "Render the videos", done: f.videosRendered },
	];
	const hookBusy = busy(f.jobsBusySince, WORK_STUCK_MS, "Hook");
	if (!hookBusy && f.opening && !f.clip && f.clipsDone === 0 && f.clipsFailed)
		flags.push({ kind: "failed", label: "Hook clips failed" });
	// Takes made before switching to the built slot don't reach the video.
	if (slotStep) {
		const slotsBusy = busy(f.slotsBusySince, WORK_STUCK_MS, "Slot takes");
		if (!slotsBusy && f.slotsDone === 0 && f.slotsFailed > 0)
			flags.push({ kind: "failed", label: "Slot takes failed" });
	}
	const rendering = busy(f.videosBusySince, RENDER_STUCK_MS, "Videos");
	if (!rendering && f.videosFailed > 0)
		flags.push({
			kind: "failed",
			label: `${plural(f.videosFailed, "video", "videos")} failed`,
		});
	return finish("video", steps, "Videos ready", flags);
}

function finish(
	kind: Progress["kind"],
	steps: Step[],
	doneLabel: string,
	flags: Flag[],
): Progress {
	const next = steps.find((s) => !s.done) ?? null;
	return {
		kind,
		steps,
		next,
		label: next ? next.label : doneLabel,
		doneCount: steps.filter((s) => s.done).length,
		flags,
	};
}
