import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Plus, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import { lazy, type ReactNode, Suspense, useState } from "react";
import { ChecksNote } from "#/components/error-note";
import { LeaveGuard } from "#/components/leave-guard";
import { NumberField } from "#/components/number-field";
import { Button } from "#/components/ui/button";
import {
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import { ConfirmAction, FormError } from "#/features/admin/admin-ui";
import type { Version } from "#/features/automation/formats";
import { useAction } from "#/lib/use-action";
import type { ActsView } from "#/server/db/campaign-acts.server";
import type { RenderView } from "#/server/db/campaign-renders.server";
import { type ActsScript, actsSeconds } from "./acts";
import { saveActsFn, writeActsFn } from "./acts.functions";
import { ActsWorkspace } from "./acts-workspace";
import type { CampaignModels } from "./ai-models";
import type { GameLogoChoice } from "./game-logo-picker";
import type { RenderSettings } from "./render-settings";
import type { SoundView } from "./sound";

// The preview's player is heavy; it loads once there is something to show.
const ActsAssemblyEditor = lazy(() => import("./acts-assembly"));

export interface ActsPartProps {
	campaign: {
		id: string;
		revision: number;
		aiModels: CampaignModels;
		version: Version;
		channelChosen: boolean;
		pgm: boolean;
		renderSettings: RenderSettings;
	};
	/** The game's logos to pick from, and the pick (null: automatic). */
	gameLogos: GameLogoChoice[];
	gameLogoId: string | null;
	/** The campaign's sound, and whether sound can be made at all. */
	sound: SoundView;
	soundAvailable: boolean;
	/** The campaign's finished and running videos. */
	renders: RenderView[];
	/** The render Worker is set up. */
	canRender: boolean;
	acts: ActsView;
	isAdmin: boolean;
	/** Script writing and stills are set up (the OpenRouter key). */
	ready: boolean;
	/** Video generation is set up (the fal key). */
	clipsReady: boolean;
	/** PSMM in a market that allows a welcome offer: it shows, not the copy. */
	showsOffer: boolean;
	/** The campaign's requirements line, as the slot video's script has it. */
	requirements: ReactNode;
}

/**
 * The video of a live casino campaign (owner, 2026-11-10): a script in
 * acts, then the storyboard, one still per act, approved before any video
 * is made. Clips and the assembled video follow in later steps.
 */
export function ActsPart(props: ActsPartProps) {
	const { campaign, acts } = props;
	// Kept here, above the editor that restarts with each save, so saving
	// never throws the person back to another tab or act.
	const [tab, setTab] = useState<ActsTab | null>(null);
	const [actId, setActId] = useState<string | null>(null);
	if (!acts.script) return <WriteFirst {...props} />;
	return (
		<ActsEditor
			key={`acts-${campaign.revision}`}
			{...props}
			saved={acts.script}
			tab={tab}
			onTab={setTab}
			actId={actId}
			onAct={setActId}
		/>
	);
}

type ActsTab = "script" | "acts" | "edit";

function WriteFirst({ campaign, ready, requirements }: ActsPartProps) {
	const write = useAction(writeActsFn, { success: "Script written" });
	return (
		<Card>
			<CardHeader>
				<CardTitle>Script</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				<FormError error={write.error} />
				<p className="max-w-prose text-muted-foreground text-sm">
					A live casino video is told in acts: short, realistic shots of one
					round of the game. The AI writes them from what it knows about the
					game; you edit them, then make and approve the storyboard.
				</p>
				{requirements}
				<div>
					<Button
						disabled={!ready || write.pending}
						onClick={() =>
							void write.run({ id: campaign.id, revision: campaign.revision })
						}
					>
						{write.pending ? (
							<Spinner data-icon="inline-start" />
						) : (
							<Sparkles data-icon="inline-start" />
						)}
						{write.pending ? "Writing the script…" : "Write the script"}
					</Button>
				</div>
			</CardContent>
		</Card>
	);
}

function ActsEditor({
	campaign,
	acts,
	ready,
	clipsReady,
	showsOffer,
	requirements,
	renders,
	canRender,
	gameLogos,
	gameLogoId,
	sound,
	soundAvailable,
	saved,
	tab,
	onTab,
	actId,
	onAct,
}: ActsPartProps & {
	saved: ActsScript;
	tab: ActsTab | null;
	onTab: (tab: ActsTab) => void;
	actId: string | null;
	onAct: (actId: string) => void;
}) {
	const [script, setScript] = useState<ActsScript>(saved);
	const save = useAction(saveActsFn, { success: "Script saved" });
	const write = useAction(writeActsFn, { success: "Script rewritten" });
	const dirty = JSON.stringify(script) !== JSON.stringify(saved);
	const ref = { id: campaign.id, revision: campaign.revision };
	const set = (patch: Partial<ActsScript>) =>
		setScript((s) => ({ ...s, ...patch }));
	const setCast = (i: number, patch: Partial<ActsScript["cast"][number]>) =>
		set({
			cast: script.cast.map((c, n) => (n === i ? { ...c, ...patch } : c)),
		});
	const saveButton = (
		<Button
			disabled={!dirty || save.pending}
			onClick={() => void save.run({ ...ref, script })}
		>
			{save.pending ? (
				<Spinner data-icon="inline-start" />
			) : (
				<Save data-icon="inline-start" />
			)}
			Save changes
		</Button>
	);

	const picked = acts.jobs.filter((j) => j.selected && j.status === "done");
	const hasStill = picked.some((j) => j.kind === "still");
	const generated = saved.acts.filter((a) => a.kind === "generated");
	const allClips =
		generated.length > 0 &&
		generated.every((a) =>
			picked.some((j) => j.kind === "clip" && j.actId === a.id),
		);
	// Where the work stands, until the person picks a tab themselves.
	const shown: ActsTab =
		tab ?? (allClips ? "edit" : hasStill ? "acts" : "script");

	return (
		<Card>
			<LeaveGuard
				when={dirty}
				title="Leave without saving the script?"
				description="Your changes to the script and its acts aren't saved yet."
			/>
			<CardHeader>
				<CardTitle>Video</CardTitle>
				<CardAction className="flex flex-wrap items-center gap-2">
					{dirty && saveButton}
					<ConfirmAction
						trigger={
							<Button
								variant="ghost"
								size="sm"
								disabled={write.pending || !ready}
							>
								{write.pending ? (
									<Spinner data-icon="inline-start" />
								) : (
									<RefreshCw data-icon="inline-start" />
								)}
								{write.pending ? "Rewriting…" : "Rewrite the script"}
							</Button>
						}
						title="Write a new script?"
						description="This replaces every act, including your edits, and the storyboard needs approving again. Stills and videos made so far stay with acts that keep their place."
						confirmLabel="Rewrite"
						onConfirm={() => write.run(ref)}
					/>
				</CardAction>
			</CardHeader>
			<CardContent>
				<Tabs
					value={shown}
					onValueChange={(value) => onTab(value as ActsTab)}
					className="flex flex-col gap-5"
				>
					<TabsList aria-label="Steps of the video" className="self-start">
						<TabsTab value="script">Script</TabsTab>
						<TabsTab value="acts">
							Acts
							<span className="text-muted-foreground tabular-nums">
								{saved.acts.length}
							</span>
						</TabsTab>
						<TabsTab value="edit" disabled={!hasStill}>
							Edit and render
						</TabsTab>
					</TabsList>

					<TabsPanel value="script" className="flex flex-col gap-5">
						<FormError error={save.error ?? write.error} />
						{requirements}
						{!dirty && <ChecksNote items={acts.problems} boxed={false} />}
						<Field>
							<FieldLabel htmlFor="a-concept">Concept</FieldLabel>
							<Textarea
								id="a-concept"
								rows={2}
								value={script.concept}
								onChange={(e) => set({ concept: e.target.value })}
							/>
						</Field>
						<FieldSet>
							<FieldLegend variant="label">On-screen copy</FieldLegend>
							{showsOffer && (
								<FieldDescription>
									PSMM shows the welcome offer in place of this copy.
								</FieldDescription>
							)}
							<FieldGroup className="grid gap-4 sm:grid-cols-3">
								<Field>
									<FieldLabel htmlFor="a-copy-1">First line</FieldLabel>
									<Input
										id="a-copy-1"
										value={script.copy.headline[0]}
										onChange={(e) =>
											set({
												copy: {
													...script.copy,
													headline: [e.target.value, script.copy.headline[1]],
												},
											})
										}
									/>
								</Field>
								<Field>
									<FieldLabel htmlFor="a-copy-2">Second line</FieldLabel>
									<Input
										id="a-copy-2"
										value={script.copy.headline[1]}
										onChange={(e) =>
											set({
												copy: {
													...script.copy,
													headline: [script.copy.headline[0], e.target.value],
												},
											})
										}
									/>
								</Field>
								<Field>
									<FieldLabel htmlFor="a-copy-from">Comes in at</FieldLabel>
									<Select
										value={script.copy.fromAct}
										onValueChange={(fromAct) =>
											set({ copy: { ...script.copy, fromAct } })
										}
									>
										<SelectTrigger id="a-copy-from" className="w-full">
											<SelectValue placeholder="Pick an act" />
										</SelectTrigger>
										<SelectContent>
											<SelectGroup>
												{script.acts.map((a, i) => (
													<SelectItem key={a.id} value={a.id}>
														Act {i + 1}: {a.title}
													</SelectItem>
												))}
											</SelectGroup>
										</SelectContent>
									</Select>
									<FieldDescription>It stays to the end.</FieldDescription>
								</Field>
							</FieldGroup>
						</FieldSet>
						<Field>
							<FieldLabel htmlFor="a-style">Look</FieldLabel>
							<Textarea
								id="a-style"
								rows={3}
								value={script.style}
								onChange={(e) => set({ style: e.target.value })}
							/>
							<FieldDescription>
								Every still is made in this one look: light, lens, colours.
							</FieldDescription>
						</Field>
						<FieldSet>
							<FieldLegend variant="label">Cast</FieldLegend>
							<FieldDescription>
								Who and what comes back from act to act, described once so it
								looks the same everywhere.
							</FieldDescription>
							<div className="flex flex-col gap-3">
								{script.cast.map((c, i) => (
									<div key={c.id} className="flex items-start gap-2">
										<Input
											aria-label={`Cast ${i + 1}: name`}
											className="w-40 shrink-0"
											value={c.name}
											onChange={(e) => setCast(i, { name: e.target.value })}
										/>
										<Textarea
											aria-label={`Cast ${i + 1}: look`}
											rows={2}
											value={c.look}
											onChange={(e) => setCast(i, { look: e.target.value })}
										/>
										<Button
											variant="ghost"
											size="icon"
											aria-label={`Remove ${c.name || `cast ${i + 1}`}`}
											onClick={() =>
												set({ cast: script.cast.filter((_, n) => n !== i) })
											}
										>
											<Trash2 />
										</Button>
									</div>
								))}
								{script.cast.length < 5 && (
									<Button
										variant="outline"
										size="sm"
										className="self-start"
										onClick={() =>
											set({
												cast: [
													...script.cast,
													{
														id: `cast-${Date.now().toString(36)}`,
														name: "",
														look: "",
													},
												],
											})
										}
									>
										<Plus data-icon="inline-start" />
										Add to the cast
									</Button>
								)}
							</div>
						</FieldSet>
						<Field>
							<FieldLabel htmlFor="a-continuity">
								What stays the same
							</FieldLabel>
							<Textarea
								id="a-continuity"
								rows={2}
								value={script.continuity}
								onChange={(e) => set({ continuity: e.target.value })}
							/>
							<FieldDescription>
								Facts no act may contradict, such as the number bet on and hit.
							</FieldDescription>
						</Field>
						<div className="flex flex-wrap items-end gap-4">
							<Field className="w-40">
								<FieldLabel htmlFor="a-closing">Closing (s)</FieldLabel>
								<NumberField
									id="a-closing"
									min={2}
									max={4}
									step={0.5}
									value={script.closing.seconds}
									onValueChange={(seconds) => set({ closing: { seconds } })}
								/>
							</Field>
							<p className="pb-2 text-muted-foreground text-sm">
								{script.acts.length} acts and the game's logo to close:{" "}
								{actsSeconds(script)} s in all.
							</p>
						</div>
					</TabsPanel>

					<TabsPanel value="acts">
						<ActsWorkspace
							campaign={campaign}
							acts={acts}
							ready={ready}
							clipsReady={clipsReady}
							script={script}
							setScript={setScript}
							dirty={dirty}
							saveButton={saveButton}
							selected={actId}
							onSelect={onAct}
						/>
					</TabsPanel>

					<TabsPanel value="edit">
						{dirty ? (
							<div className="flex flex-wrap items-center gap-3">
								{saveButton}
								<p className="text-muted-foreground text-sm">
									Save the script first: the video is put together from what is
									saved.
								</p>
							</div>
						) : (
							<Suspense
								fallback={
									<p className="flex items-center gap-2 text-muted-foreground text-sm">
										<Spinner /> Loading the editor…
									</p>
								}
							>
								<ActsAssemblyEditor
									campaign={campaign}
									script={saved}
									stamp={picked.map((j) => j.id).join(",")}
									thumbs={Object.fromEntries(
										saved.acts.map((a) => [
											a.id,
											picked.find((j) => j.kind === "still" && j.actId === a.id)
												?.mediaUrl ?? null,
										]),
									)}
									gameLogos={gameLogos}
									gameLogoId={gameLogoId}
									sound={sound}
									soundAvailable={soundAvailable}
									renders={renders}
									canRender={canRender}
								/>
							</Suspense>
						)}
					</TabsPanel>
				</Tabs>
			</CardContent>
		</Card>
	);
}
