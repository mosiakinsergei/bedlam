import { Player, type PlayerRef } from "@remotion/player";
import { Link } from "@tanstack/react-router";
import { Field, FieldError, FieldLabel } from "@ui-sdk/react/field";
import {
	SegmentedControl,
	SegmentedControlIndicator,
	SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Textarea } from "@ui-sdk/react/textarea";
import { ArrowLeft, Check, CircleDot, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFreeMoveKey } from "#/components/snap";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { ConfirmAction } from "#/features/admin/admin-ui";
import type { Version } from "#/features/automation/formats";
import {
	BuiltSlot,
	type BuiltSlotProps,
	builtSlotFrames,
} from "#/render/BuiltSlotLayer";
import { specTimeline } from "#/render/built-slot";
import { SLOT_FORMATS, type SlotFormat } from "#/render/built-slot/formats";
import type { ElementKey } from "#/render/built-slot/placement";
import type { BuiltGame } from "#/render/built-slot/scene";
import { shownBuiltSlot } from "#/render/built-slot/shown";
import { FPS } from "#/render/types";
import { BuiltHandles } from "./built-handles";
import {
	BuiltSlotProvider,
	type SlotSource,
	useBuiltSlot,
} from "./built-slot-store";
import { SLOT_METHOD_LABELS } from "./method";
import { ReferenceCompare } from "./reference-compare";
import { SlotAeExportButton } from "./slot-ae-export-button";
import {
	Gallery,
	HistoryBar,
	HistoryList,
	Poses,
	PromptBox,
} from "./slot-panel";
import { ElementSettings, SlotSettings } from "./slot-settings";
import { SlotVideoExportButton } from "./slot-video-export-button";

/**
 * The slot builder (owner, 2026-10-25): the built slot set up on its own,
 * as in Slot Lab, with its preview, settings, prompt, effects, poses and
 * history. It edits a draft; Approve puts the draft into the campaign's
 * video, and the working area shows only what was approved.
 */
export function SlotBuilderPage({
	campaignId,
	version,
	gameName,
	isAdmin,
}: {
	campaignId: string;
	version: Version;
	gameName: string;
	isAdmin: boolean;
}) {
	return (
		<BuiltSlotProvider campaignId={campaignId} version={version}>
			<Builder
				source={{ campaignId, version }}
				gameName={gameName}
				isAdmin={isAdmin}
			/>
		</BuiltSlotProvider>
	);
}

/**
 * The Slot builder tool's page (owner, 2026-12-10): the same builder for a
 * slot of its own, outside any campaign. There is no video to approve it
 * into: what it shows is what Export video and Export to After Effects take.
 */
export function SlotBuildPage({
	buildId,
	gameName,
	isAdmin,
}: {
	buildId: string;
	gameName: string;
	isAdmin: boolean;
}) {
	return (
		<BuiltSlotProvider buildId={buildId}>
			<Builder source={{ buildId }} gameName={gameName} isAdmin={isAdmin} />
		</BuiltSlotProvider>
	);
}

/** One slot for every version (OSMM, PSMM, PGM), so no version shows here. */
function Builder({
	source,
	gameName,
	isAdmin,
}: {
	source: SlotSource;
	gameName: string;
	isAdmin: boolean;
}) {
	const store = useBuiltSlot();
	const [format, setFormat] = useState<SlotFormat>("9:16");
	// The part selected on the preview; its settings show beside it.
	const [selected, setSelected] = useState<ElementKey | null>(null);
	const built = store?.state?.built;
	const buildId = source.buildId;
	const back = (
		<Button variant="ghost" size="sm" asChild>
			{source.buildId !== undefined ? (
				<Link to="/slot-builder">
					<ArrowLeft data-icon="inline-start" /> All slots
				</Link>
			) : (
				<Link
					to="/campaigns/$campaignId"
					params={{ campaignId: source.campaignId }}
				>
					<ArrowLeft data-icon="inline-start" /> Back to the campaign
				</Link>
			)}
		</Button>
	);
	if (!store || store.loading)
		return (
			<div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)]">
				<Skeleton className="h-[70vh]" />
				<Skeleton className="h-[70vh]" />
			</div>
		);
	if (!built && store.loadFailed)
		return (
			<div role="alert" className="flex flex-col items-start gap-3">
				{back}
				<p className="text-sm">
					The slot couldn't be loaded. Nothing was changed.
				</p>
				<Button variant="outline" size="sm" onClick={store.reload}>
					Try again
				</Button>
			</div>
		);
	if (!built)
		return (
			<div className="flex flex-col items-start gap-3">
				{back}
				<p className="text-sm text-muted-foreground">
					{store.state?.choice.unavailableReason ??
						(buildId
							? "This game has no built slot any more."
							: "This game has no built slot, so the slot is made as an AI remake.")}
				</p>
			</div>
		);
	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center gap-2">
				{back}
				<h1 className="font-semibold">{buildId ? gameName : "Slot"}</h1>
				{buildId ? (
					<>
						<SaveNote />
						<SlotVideoExportButton buildId={buildId} format={format} />
					</>
				) : (
					<ApprovalBar />
				)}
				<SlotAeExportButton
					source={source}
					gameName={gameName}
					format={format}
				/>
			</div>
			{!buildId && store.method !== "built" && (
				<div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
					<span className="min-w-0 flex-1">
						This campaign uses the {SLOT_METHOD_LABELS.ai}. What you set up here
						shows in the video once it uses {SLOT_METHOD_LABELS.built}.
					</span>
					<Button
						size="sm"
						variant="outline"
						onClick={() => void store.setMethod("built")}
					>
						Use {SLOT_METHOD_LABELS.built}
					</Button>
				</div>
			)}
			<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)]">
				<Stage
					format={format}
					setFormat={setFormat}
					selected={selected}
					onSelect={setSelected}
				/>
				<div className="flex min-w-0 flex-col gap-4">
					<PromptBox view={() => shownBuiltSlot()?.measure() ?? null} />
					<ElementSettings
						selected={selected}
						onClose={() => setSelected(null)}
					/>
					<Tabs defaultValue="settings" className="flex min-w-0 flex-col gap-3">
						<TabsList
							aria-label="Change it by hand"
							className="overflow-x-auto"
						>
							<TabsTab value="settings">Settings</TabsTab>
							<TabsTab value="effects">Effects</TabsTab>
							<TabsTab value="characters">Characters</TabsTab>
							<TabsTab value="history">
								History
								{built.history.length > 0 && ` (${built.history.length})`}
							</TabsTab>
							{isAdmin && <TabsTab value="json">JSON</TabsTab>}
						</TabsList>
						<TabsPanel value="settings">
							<SlotSettings />
						</TabsPanel>
						<TabsPanel value="effects">
							<Gallery />
						</TabsPanel>
						<TabsPanel value="characters">
							<Poses />
						</TabsPanel>
						<TabsPanel value="history">
							<HistoryList />
						</TabsPanel>
						{isAdmin && (
							<TabsPanel value="json">
								<SpecJson />
							</TabsPanel>
						)}
					</Tabs>
					{built.problems.length > 0 && (
						<p className="text-xs text-muted-foreground">
							Adjusted on load: {built.problems.slice(0, 3).join("; ")}
						</p>
					)}
				</div>
			</div>
		</div>
	);
}

/** The Slot builder tool has nothing to approve: every change is saved as it is made. */
function SaveNote() {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built) return null;
	return (
		<span
			role="status"
			className="ml-auto flex items-center gap-1.5 text-sm text-muted-foreground"
		>
			{store.saving ? (
				"Saving…"
			) : (
				<>
					<Check aria-hidden className="size-4" />
					{built.history.length ? "Saved" : "The game's default slot"}
				</>
			)}
		</span>
	);
}

/** Where the draft stands against the video, with Approve and Discard draft. */
function ApprovalBar() {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	if (!store || !built) return null;
	const { approved, draftChanged } = built;
	const who = (email: string) => email.split("@")[0];
	return (
		<div className="ml-auto flex flex-wrap items-center gap-2">
			{approved && !draftChanged ? (
				<span className="flex items-center gap-1.5 text-sm text-muted-foreground">
					<Check aria-hidden className="size-4" />
					In the video · approved by {who(approved.by)},{" "}
					{new Date(approved.at).toLocaleString()}
				</span>
			) : (
				<span
					role="status"
					className="flex items-center gap-1.5 text-sm text-muted-foreground"
				>
					<CircleDot aria-hidden className="size-4 text-amber-500" />
					{approved
						? "Draft changed since approval"
						: "Not approved yet: the video shows the game's default slot"}
				</span>
			)}
			{approved && draftChanged && (
				<ConfirmAction
					trigger={
						<Button size="sm" variant="outline" disabled={store.saving}>
							<Undo2 data-icon="inline-start" /> Discard draft
						</Button>
					}
					title="Discard the draft?"
					description="Every change since the last approval is dropped, and the slot goes back to what the video shows now."
					confirmLabel="Discard draft"
					onConfirm={() => store.discardDraft()}
				/>
			)}
			{(!approved || draftChanged) && (
				<Button
					size="sm"
					disabled={store.saving || store.thinking}
					onClick={() => void store.approve()}
				>
					<Check data-icon="inline-start" /> Approve
				</Button>
			)}
		</div>
	);
}

const FORMATS = Object.keys(SLOT_FORMATS) as SlotFormat[];

/** The slot alone, large: formats, the player with its phases, handles, and the real game beside it. */
function Stage({
	format,
	setFormat,
	selected,
	onSelect,
}: {
	format: SlotFormat;
	setFormat: (format: SlotFormat) => void;
	selected: ElementKey | null;
	onSelect: (key: ElementKey | null) => void;
}) {
	const store = useBuiltSlot();
	const built = store?.state?.built;
	const player = useRef<PlayerRef>(null);
	const [frame, setFrame] = useState(0);
	// The scene loads the game's art once; a reload of the state mustn't reload it.
	const game = useRef<BuiltGame | null>(null);
	if (built && game.current?.catalog.slug !== built.game.catalog.slug)
		game.current = built.game;
	const spec = store?.spec ?? null;

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new format is a new Player
	useEffect(() => {
		const p = player.current;
		if (!p) return;
		const onFrame = (e: { detail: { frame: number } }) =>
			setFrame(e.detail.frame);
		p.addEventListener("frameupdate", onFrame);
		return () => p.removeEventListener("frameupdate", onFrame);
	}, [format]);

	const props = useMemo<BuiltSlotProps | null>(() => {
		if (!spec || !game.current) return null;
		const [width, height] = SLOT_FORMATS[format].size;
		return {
			game: game.current,
			spec,
			seconds: specTimeline(spec).dur,
			format,
			width,
			height,
			stage: null,
			transparent: false,
		};
	}, [spec, format]);
	if (!store || !built || !props) return null;
	const frames = builtSlotFrames(props);
	const { phases } = specTimeline(props.spec);
	const comparable =
		built.references.clips.length > 0 || built.references.stills.length > 0;

	const stage = (
		<div
			className="relative mx-auto w-full"
			style={{
				aspectRatio: `${props.width} / ${props.height}`,
				maxHeight: "72vh",
				maxWidth: `calc(72vh * ${props.width / props.height})`,
			}}
		>
			<Player
				ref={player}
				key={format}
				component={BuiltSlot}
				inputProps={props}
				durationInFrames={frames}
				fps={FPS}
				compositionWidth={props.width}
				compositionHeight={props.height}
				controls
				loop
				style={{ width: "100%", height: "100%" }}
			/>
			<BuiltHandles
				player={player}
				frame={frame}
				active
				selected={selected}
				onSelect={onSelect}
			/>
		</div>
	);

	return (
		<div className="flex min-w-0 flex-col gap-3">
			<div className="flex flex-wrap items-center gap-3">
				<SegmentedControl
					aria-label="Format"
					value={format}
					onValueChange={(v) => v && setFormat(v as SlotFormat)}
				>
					<SegmentedControlIndicator />
					{FORMATS.map((f) => (
						<SegmentedControlItem key={f} value={f}>
							{f}
						</SegmentedControlItem>
					))}
				</SegmentedControl>
				{comparable && (
					<Field className="ml-auto flex-row items-center gap-2">
						<Switch checked={store.compare} onCheckedChange={store.setCompare}>
							<SwitchThumb />
						</Switch>
						<FieldLabel className="text-sm">
							Compare with the real game
						</FieldLabel>
					</Field>
				)}
			</div>
			{store.compare && comparable ? (
				<div className="grid items-start gap-4 md:grid-cols-2">
					{stage}
					<ReferenceCompare
						player={player}
						frame={frame}
						startFrame={0}
						endFrame={frames}
					/>
				</div>
			) : (
				stage
			)}
			<BuilderHint />
			<Phases
				phases={phases}
				seconds={props.seconds}
				at={frame / FPS}
				onSeek={(t) => player.current?.seekTo(Math.round(t * FPS))}
			/>
			<HistoryBar />
		</div>
	);
}

function BuilderHint() {
	const key = useFreeMoveKey();
	return (
		<p className="text-sm text-muted-foreground">
			Drag a part to move it, its corner or + and − to size it, arrows to nudge.
			Everything snaps; hold {key} to move freely.
		</p>
	);
}

/** The timeline's phases: where the playhead is, and a click goes to a phase. */
function Phases({
	phases,
	seconds,
	at,
	onSeek,
}: {
	phases: ReturnType<typeof specTimeline>["phases"];
	seconds: number;
	at: number;
	onSeek: (t: number) => void;
}) {
	return (
		<div className="flex flex-col gap-1">
			<ol
				aria-label="Phases"
				className="relative flex h-7 overflow-hidden rounded-md border text-xs"
			>
				{phases.map((p) => {
					const on = at >= p.t0 && at < p.t1;
					return (
						<li
							key={`${p.kind}-${p.i ?? ""}-${p.t0}`}
							style={{ flexGrow: Math.max(0.01, p.t1 - p.t0) }}
							className="min-w-0 basis-0 border-r last:border-r-0"
						>
							<button
								type="button"
								onClick={() => onSeek(p.t0)}
								aria-current={on ? "step" : undefined}
								title={`${p.name}: ${p.t0.toFixed(1)}–${p.t1.toFixed(1)} s`}
								className="size-full truncate px-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-current:bg-muted aria-current:font-medium"
							>
								{p.name}
							</button>
						</li>
					);
				})}
				<span
					aria-hidden
					className="pointer-events-none absolute inset-y-0 w-px bg-primary"
					style={{
						left: `${Math.min(100, (at / Math.max(0.01, seconds)) * 100)}%`,
					}}
				/>
			</ol>
			<p className="text-xs tabular-nums text-muted-foreground">
				{at.toFixed(1)} / {seconds.toFixed(1)} s
			</p>
		</div>
	);
}

/** The spec as JSON, for admins. */
function SpecJson() {
	const store = useBuiltSlot();
	const [text, setText] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	if (!store?.spec) return null;
	const shown = text ?? JSON.stringify(store.spec, null, 2);
	return (
		<div className="flex flex-col gap-2">
			<Field invalid={error !== null}>
				<FieldLabel>The slot's spec, for admins</FieldLabel>
				<Textarea
					value={shown}
					onValueChange={(v) => {
						setText(v);
						setError(null);
					}}
					rows={14}
					spellCheck={false}
					className="w-full font-mono text-xs"
				/>
				{error && <FieldError>{error}</FieldError>}
			</Field>
			<div className="flex gap-2">
				<Button
					size="sm"
					variant="outline"
					disabled={text === null}
					onClick={() => {
						try {
							const spec = JSON.parse(shown);
							void store.apply(spec, {
								kind: "edit",
								summary: "Spec (JSON)",
							});
							setText(null);
						} catch {
							setError("That isn't valid JSON.");
						}
					}}
				>
					Apply JSON
				</Button>
				{text !== null && (
					<Button size="sm" variant="ghost" onClick={() => setText(null)}>
						Reset
					</Button>
				)}
			</div>
		</div>
	);
}
