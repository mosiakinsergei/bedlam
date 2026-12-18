import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import type { Version } from "#/features/automation/formats";
import { describeError } from "#/lib/use-action";
import type { SceneSpec } from "#/render/built-slot/schema";
import type {
	BuiltSlotState,
	HistoryEntry,
} from "#/server/db/campaign-built-slots.server";
import type { SlotMethod } from "./method";
import {
	getSlotBuildFn,
	promptSlotBuildFn,
	saveSlotBuildFn,
} from "./slot-builds.functions";
import {
	approveBuiltSlotFn,
	discardBuiltSlotDraftFn,
	getBuiltSlotFn,
	promptBuiltSlotFn,
	saveBuiltSlotFn,
	setSlotMethodFn,
} from "./slot-studio.functions";

/**
 * Whose slot the builder edits: a campaign's (one per version, approved
 * into its video), or one of the Slot builder tool's own (no campaign,
 * nothing to approve).
 */
export type SlotSource =
	| { campaignId: string; version: Version; buildId?: undefined }
	| { buildId: string; campaignId?: undefined; version?: undefined };

/**
 * The campaign's slot on the page: the method, and the built slot's draft as
 * a person edits it in the slot builder. Edits show at once in the builder
 * (its preview reads `spec` from here) and are saved behind, one history
 * step each; undo, redo, revert and "Back to the default" move along the
 * history. The video shows only what was approved (`state.built.inVideo`).
 */
export interface BuiltSlotStore {
	state: BuiltSlotState | null;
	/** The spec the preview draws now (may be ahead of the last save). */
	spec: SceneSpec | null;
	method: SlotMethod;
	loading: boolean;
	/** The slot couldn't be fetched; `reload` tries again. */
	loadFailed: boolean;
	reload(): void;
	saving: boolean;
	/** A prompt is with the model. */
	thinking: boolean;
	/** The last prompt's answer, shown under the prompt box. */
	reply: { summary: string; notSupported: string[] } | null;
	/** The real game shows beside the preview. */
	compare: boolean;
	setCompare(on: boolean): void;
	setMethod(method: SlotMethod): Promise<void>;
	/** Shows a spec without saving it (Try in Effects & options). */
	preview(spec: SceneSpec | null): void;
	/** Saves a spec as a new history step. */
	apply(spec: SceneSpec, entry: PersonEntry): Promise<void>;
	prompt(text: string, view: unknown): Promise<boolean>;
	/** Moves to a history entry (-1: the game's default). */
	goTo(index: number): Promise<void>;
	/**
	 * A placement changed on the campaign's video preview (owner,
	 * 2026-10-26): saved and approved into the video in one step. Only while
	 * the draft is what the video shows; false otherwise.
	 */
	placeInVideo(spec: SceneSpec, entry: PersonEntry): Promise<boolean>;
	/** Approves the draft into the video. */
	approve(): Promise<void>;
	/** Throws the draft away, back to the approved slot. */
	discardDraft(): Promise<void>;
}

/** A history step a person makes (discarding a draft is the server's own). */
type PersonEntry = Omit<HistoryEntry, "at" | "by" | "spec"> & {
	kind: Exclude<HistoryEntry["kind"], "discard">;
};

const Ctx = createContext<BuiltSlotStore | null>(null);

export function useBuiltSlot() {
	return useContext(Ctx);
}

export function BuiltSlotProvider(props: SlotSource & { children: ReactNode }) {
	const { children } = props;
	// The one or the other, so each call below knows which it has.
	const src = useMemo(
		() =>
			props.buildId === undefined
				? {
						build: null,
						campaign: { campaignId: props.campaignId, version: props.version },
					}
				: { build: props.buildId, campaign: null },
		[props.buildId, props.campaignId, props.version],
	);
	const [state, setState] = useState<BuiltSlotState | null>(null);
	const [trying, setTrying] = useState<SceneSpec | null>(null);
	const [loading, setLoading] = useState(true);
	const [loadFailed, setLoadFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const [saving, setSaving] = useState(false);
	const [thinking, setThinking] = useState(false);
	const [reply, setReply] = useState<BuiltSlotStore["reply"]>(null);
	const [compare, setCompare] = useState(false);
	// Saves run one after another so each carries the revision the last one made.
	const queue = useRef(Promise.resolve());
	/** Saves queued and not yet started. */
	const waiting = useRef(0);
	// The latest state for queued saves. Set as soon as it is known, not on the
	// next render: a save queued behind another ran before React re-rendered,
	// sent the old revision and came back "changed by someone else", and the
	// reload threw the person's edit away (owner, 2026-10-26).
	const stateRef = useRef(state);
	const setLatest = useCallback((next: BuiltSlotState | null) => {
		stateRef.current = next;
		setState(next);
	}, []);

	const load = useCallback(async () => {
		const next = src.campaign
			? await getBuiltSlotFn({ data: src.campaign })
			: await getSlotBuildFn({ data: { id: src.build } });
		setLatest(next);
		setTrying(null);
		return next;
	}, [src, setLatest]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a retry loads again.
	useEffect(() => {
		let live = true;
		setLoading(true);
		setLoadFailed(false);
		load()
			.catch((cause) => {
				if (!live) return;
				setLoadFailed(true);
				toast.error(describeError(cause));
			})
			.finally(() => live && setLoading(false));
		return () => {
			live = false;
		};
	}, [load, attempt]);

	const save = useCallback(
		(input: {
			spec: SceneSpec;
			entry?: PersonEntry | null;
			historyIndex?: number | null;
			/** Approve it into the video in the same step (edits on the video's preview). */
			approve?: boolean;
		}) => {
			waiting.current += 1;
			const run = queue.current.then(async () => {
				waiting.current -= 1;
				const current = stateRef.current;
				if (!current?.built) return;
				setSaving(true);
				try {
					const step = {
						revision: current.built.revision,
						spec: input.spec,
						entry: input.entry ?? null,
						historyIndex: input.historyIndex ?? null,
					};
					const result = src.campaign
						? await saveBuiltSlotFn({ data: { ...src.campaign, ...step } })
						: await saveSlotBuildFn({ data: { id: src.build, ...step } });
					if (!result.ok) {
						toast.error(result.message);
						if (result.code === "conflict") await load();
						return;
					}
					// The next save carries this revision; the stored state is read
					// once no other save waits, so it can't undo a newer edit on screen.
					const built = stateRef.current?.built;
					if (built && stateRef.current)
						stateRef.current = {
							...stateRef.current,
							built: { ...built, revision: result.value.revision },
						};
					if (input.approve && src.campaign) {
						const approved = await approveBuiltSlotFn({
							data: { ...src.campaign, revision: result.value.revision },
						});
						if (!approved.ok) {
							toast.error(approved.message);
							return void (await load());
						}
						const after = stateRef.current?.built;
						if (after && stateRef.current)
							stateRef.current = {
								...stateRef.current,
								built: { ...after, revision: result.value.revision + 1 },
							};
					}
					if (waiting.current === 0) await load();
				} catch (cause) {
					toast.error(describeError(cause));
				} finally {
					setSaving(false);
				}
			});
			queue.current = run;
			return run;
		},
		[src, load],
	);

	const store = useMemo<BuiltSlotStore>(() => {
		const apply: BuiltSlotStore["apply"] = async (spec, entry) => {
			// Shown at once; the stored copy follows.
			const s = stateRef.current;
			if (s?.built) setLatest({ ...s, built: { ...s.built, spec } });
			setTrying(null);
			await save({ spec, entry });
		};
		return {
			state,
			spec: trying ?? state?.built?.spec ?? null,
			method: state?.method ?? "ai",
			loading,
			loadFailed,
			reload: () => setAttempt((n) => n + 1),
			saving,
			thinking,
			reply,
			compare,
			setCompare,
			async setMethod(method) {
				if (!src.campaign) return;
				const result = await setSlotMethodFn({
					data: { campaignId: src.campaign.campaignId, method },
				});
				if (!result.ok) toast.error(result.message);
				await load();
			},
			preview(spec) {
				setTrying(spec);
			},
			apply,
			async placeInVideo(spec, entry) {
				const s = stateRef.current;
				if (!src.campaign || !s?.built || s.built.draftChanged) return false;
				setLatest({ ...s, built: { ...s.built, spec, inVideo: spec } });
				await save({ spec, entry, approve: true });
				return true;
			},
			async prompt(text, view) {
				const current = stateRef.current;
				if (!current?.built) return false;
				setThinking(true);
				setReply(null);
				try {
					const asked = {
						prompt: text,
						spec: trying ?? current.built.spec,
						view,
					};
					const result = src.campaign
						? await promptBuiltSlotFn({ data: { ...src.campaign, ...asked } })
						: await promptSlotBuildFn({ data: { id: src.build, ...asked } });
					if (!result.ok) {
						toast.error(result.message, {
							description: result.details?.join(" "),
						});
						return false;
					}
					setReply({
						summary: result.value.summary,
						notSupported: result.value.notSupported,
					});
					await apply(result.value.spec, {
						kind: "prompt",
						prompt: text,
						summary: result.value.summary,
						notSupported: result.value.notSupported,
					});
					return true;
				} catch (cause) {
					toast.error(describeError(cause));
					return false;
				} finally {
					setThinking(false);
				}
			},
			async approve() {
				await queue.current;
				const current = stateRef.current?.built;
				if (!current || !src.campaign) return;
				setSaving(true);
				try {
					const result = await approveBuiltSlotFn({
						data: { ...src.campaign, revision: current.revision },
					});
					if (!result.ok) toast.error(result.message);
					else toast.success("Approved: the video shows this slot");
					await load();
				} catch (cause) {
					toast.error(describeError(cause));
				} finally {
					setSaving(false);
				}
			},
			async discardDraft() {
				await queue.current;
				const current = stateRef.current?.built;
				if (!current || !src.campaign) return;
				setSaving(true);
				try {
					const result = await discardBuiltSlotDraftFn({
						data: { ...src.campaign, revision: current.revision },
					});
					if (!result.ok) toast.error(result.message);
					await load();
				} catch (cause) {
					toast.error(describeError(cause));
				} finally {
					setSaving(false);
				}
			},
			async goTo(index) {
				const current = stateRef.current?.built;
				if (!current) return;
				const spec =
					index < 0 ? current.defaultSpec : current.history[index]?.spec;
				if (!spec) return;
				const s = stateRef.current;
				if (s?.built)
					setLatest({ ...s, built: { ...s.built, spec, historyIndex: index } });
				await save({ spec, historyIndex: index });
			},
		};
	}, [
		state,
		trying,
		loading,
		loadFailed,
		saving,
		thinking,
		reply,
		compare,
		src,
		load,
		save,
		setLatest,
	]);
	return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
