import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import {
	ChevronDown,
	Film,
	MonitorPlay,
	Pencil,
	RefreshCw,
	Save,
	Sparkles,
	TriangleAlert,
} from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { ChecksNote, ErrorNote } from "#/components/error-note";
import { MarketLabel } from "#/components/market-flag";
import { NumberField } from "#/components/number-field";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
import {
	Field,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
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
import {
	ConfirmAction,
	FormError,
	PageHeader,
} from "#/features/admin/admin-ui";
import {
	describeWinLimit,
	showsWin,
	winAmountProblem,
} from "#/features/automation/win-limits";
import { RegulationInfo } from "#/features/compliance/regulation-info";
import {
	BuiltSlotProvider,
	useBuiltSlot,
} from "#/features/slot-studio/built-slot-store";
import {
	BuiltSlotSummary,
	SlotMethodChoice,
} from "#/features/slot-studio/slot-panel";
import { useAction } from "#/lib/use-action";
import { cn } from "#/lib/utils";
import { ActsPart } from "./acts-part";
import { ChannelBadge, KindBadge } from "./campaign-badges";
import {
	addPgmVersionFn,
	type getCampaignFn,
	saveScriptFn,
	setHeroFn,
	updateCampaignFn,
	writeScriptFn,
} from "./campaigns.functions";
import type { DisclaimerChoice } from "./disclaimer-picker";
import type { GameLogoChoice } from "./game-logo-picker";
import { heroCandidates } from "./hero";
import { HeroPicker, heroName } from "./hero-picker";
import { ReuseDialog } from "./reuse-dialog";
import {
	type CampaignScript,
	HOOK_APPROACHES,
	type HookApproach,
} from "./script";
import { SlotStatus, takeLabel, useSlotProduction } from "./slot-production";
import type { OfferInput, OfferLayoutId } from "./static";
import { StaticTab } from "./static-tab";
import { HookCard } from "./video-hook";
import { WorkingArea } from "./working-area";

const APPROACH_LABELS: Record<HookApproach, string> = {
	cinematic: "Cinematic character",
	mascot: "Mascot as drawn",
	scene: "Game moment",
};

const api = getRouteApi("/_app/campaigns/$campaignId");

/**
 * One campaign on one page (owner, 2026-10-23): no approval steps and no
 * tabs. A video campaign leads with its working area (the live preview,
 * Render videos and the After Effects export) once a take is picked; the
 * script, the hook and the slot follow, compact. Before that, the steps
 * come first. The static ads sit in their own section, leading for a
 * campaign that started with them.
 */
export function CampaignPage() {
	const { staticPart, ...loaded } = api.useLoaderData();
	const page: LoadedPage = {
		...loaded,
		staticOffer: staticPart.copy.offer,
		offerLayout: staticPart.offerLayout,
		offerLayouts: staticPart.offerLayouts,
		offerAllowed: staticPart.offerAllowed,
		gameLogos: staticPart.gameLogos,
		gameLogoId: staticPart.gameLogoId,
		disclaimer: {
			variants: staticPart.disclaimerVariants,
			variant: staticPart.settings.disclaimer ?? null,
			aiLabel: staticPart.aiLabel,
			usesAiLabel: staticPart.usesAiLabel,
			aiLabelUploaded: staticPart.aiLabelUploaded,
		},
	};
	const { campaign, jobs } = page;
	const navigate = useNavigate({ from: "/campaigns/$campaignId" });
	// The part the campaign leads with; `tab` opens the other one too.
	const lead = campaign.startsWith === "static" ? "static" : "video";
	const tab = api.useSearch().tab;
	const otherOpen = tab !== undefined && tab !== lead;
	const setOtherOpen = (open: boolean) =>
		void navigate({
			search: {
				tab: open ? (lead === "static" ? "video" : "static") : undefined,
			},
			replace: true,
			resetScroll: false,
		});
	const ready = jobs.some(
		(j) => j.kind === "hook_clip" && j.aspect === "tall" && j.selected,
	);

	const staticPartView = (
		<StaticTab
			campaignId={campaign.id}
			revision={campaign.revision}
			part={staticPart}
			models={campaign.aiModels}
			heroes={heroCandidates(page.manifest?.assets ?? [])}
			heroAssetId={campaign.heroAssetId}
		/>
	);
	const videoPart = <VideoPart page={page} ready={ready} />;

	return (
		<div className="flex flex-col gap-6">
			<PageHeader
				title={`${campaign.game.name} · ${campaign.brand.name}`}
				actions={
					<>
						<RegulationInfo
							market={campaign.market.name}
							channel={campaign.channelChosen ? campaign.channel : null}
							rules={staticPart.regulation}
							winLimit={campaign.winRule}
						/>
						<ReuseDialog campaign={campaign} />
						{!campaign.pgm && <PgmVersionButton campaignId={campaign.id} />}
						<Button variant="outline" size="sm" asChild>
							<Link to="/campaigns/new" search={{ game: campaign.game.slug }}>
								New {campaign.game.name} campaign
							</Link>
						</Button>
					</>
				}
			/>
			<div className="-mt-3 flex flex-wrap items-center gap-2 text-sm">
				<KindBadge kind={campaign.kind} />
				<Badge variant="outline" className="gap-1.5 font-medium">
					<MarketLabel market={campaign.market} />
				</Badge>
				<ChannelBadge
					channel={campaign.channel}
					chosen={campaign.channelChosen}
				/>
				{campaign.parentId && (
					<span className="text-muted-foreground">
						Reused from{" "}
						<Link
							to="/campaigns/$campaignId"
							params={{ campaignId: campaign.parentId }}
							className="underline underline-offset-4 hover:text-foreground"
						>
							another campaign
						</Link>
					</span>
				)}
			</div>
			{!page.hasDisclaimer && (
				<Alert>
					<TriangleAlert />
					<AlertTitle>No approved disclaimer</AlertTitle>
					<AlertDescription>
						{campaign.market.name} has no approved{" "}
						{campaign.version.toUpperCase()} disclaimer yet. Ads can't be made
						without one; an admin adds it under Compliance.
					</AlertDescription>
				</Alert>
			)}
			{lead === "video" ? videoPart : staticPartView}
			<FoldedPart
				title={lead === "video" ? "Static ads" : "Video"}
				open={otherOpen}
				onOpenChange={setOtherOpen}
			>
				{lead === "video" ? staticPartView : videoPart}
			</FoldedPart>
			<AdminDetails page={page} />
		</div>
	);
}

/**
 * "Create YouTube (PGM) version" (owner, 2026-10-23): landscape is no
 * longer part of the default pack. Once added, PGM shows as a version next
 * to OSMM and PSMM, and its 1920x1080 art, hook and closing shot are made
 * from the picks.
 */
function PgmVersionButton({ campaignId }: { campaignId: string }) {
	const add = useAction(addPgmVersionFn, {
		success: "YouTube (PGM) version added",
	});
	return (
		<Button
			variant="outline"
			size="sm"
			disabled={add.pending}
			onClick={() => void add.run({ id: campaignId })}
		>
			{add.pending ? (
				<Spinner data-icon="inline-start" />
			) : (
				<MonitorPlay data-icon="inline-start" />
			)}
			Create YouTube (PGM) version
		</Button>
	);
}

/** The part a campaign didn't start with, folded until opened. */
function FoldedPart({
	title,
	open,
	onOpenChange,
	children,
}: {
	title: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	children: ReactNode;
}) {
	return (
		<Collapsible open={open} onOpenChange={onOpenChange}>
			<section aria-label={title} className="flex flex-col gap-4">
				<CollapsibleTrigger asChild>
					<Button variant="outline" className="self-start">
						<ChevronDown
							data-icon="inline-start"
							className={cn(open && "rotate-180")}
						/>
						{title}
					</Button>
				</CollapsibleTrigger>
				<CollapsibleContent className="flex flex-col gap-6">
					{children}
				</CollapsibleContent>
			</section>
		</Collapsible>
	);
}

/**
 * The video: the working area first once a take is picked (owner,
 * 2026-10-23: it is the main working area and was hidden behind "Open the
 * preview"); the script, the hook and the slot below it. Before a take is
 * picked, the steps lead and the working area waits at the end.
 */
function VideoPart({ page, ready }: { page: LoadedPage; ready: boolean }) {
	const { campaign } = page;
	// A live casino game's video is made in acts (owner, 2026-11-10): a
	// script in acts and a storyboard, in place of hook, slot and packshot.
	if (campaign.videoKind === "acts" && page.acts)
		return (
			<div className="flex flex-col gap-6">
				<ActsPart
					campaign={campaign}
					acts={page.acts}
					isAdmin={page.isAdmin}
					ready={page.setup.script}
					clipsReady={page.setup.clips}
					renders={page.renders}
					canRender={page.setup.render}
					gameLogos={page.gameLogos}
					gameLogoId={page.gameLogoId}
					sound={page.sound}
					soundAvailable={page.setup.sound}
					showsOffer={page.offerAllowed}
					requirements={
						<Requirements key={`req-${campaign.revision}`} page={page} />
					}
				/>
			</div>
		);
	const steps = (
		<>
			{campaign.script ? (
				<ScriptCard key={`script-${campaign.revision}`} page={page} />
			) : (
				<WriteFirst page={page} ready={page.setup.script} />
			)}
			{campaign.hasScript && <HookCard page={page} />}
			{campaign.hasScript && <SlotSection page={page} />}
		</>
	);
	return (
		<BuiltSlotProvider campaignId={campaign.id} version={campaign.version}>
			<div className="flex flex-col gap-6">
				{ready && <WorkingArea page={page} />}
				{steps}
				{!ready && campaign.hasScript && <WorkingArea page={page} />}
			</div>
		</BuiltSlotProvider>
	);
}

export type LoadedPage = Awaited<ReturnType<typeof getCampaignFn>> & {
	/** The campaign's PSMM welcome offer from its static part, if any. */
	staticOffer: OfferInput | null;
	/** PSMM: how the offer is arranged, the same everywhere. */
	offerLayout: OfferLayoutId;
	/** The brand's own offer layouts, the first its default. */
	offerLayouts: OfferLayoutId[];
	/** PSMM in a market that allows a welcome offer. */
	offerAllowed: boolean;
	/** The game logos to pick from, and the pick (null: automatic). */
	gameLogos: GameLogoChoice[];
	gameLogoId: string | null;
	/** The disclaimer language and AI label, shared with the static ads. */
	disclaimer: DisclaimerChoice;
};

/**
 * Requirements in one line, opened to change them. They feed the script
 * when it is written; changing them later leaves the script as it is
 * (Rewrite writes it again). The win amount is the slot's, set in the Slot
 * section (owner, 2026-10-28).
 */
function Requirements({ page }: { page: LoadedPage }) {
	const { campaign } = page;
	const update = useAction(updateCampaignFn, { success: "Saved" });
	const [brief, setBrief] = useState(campaign.brief);
	const changed = brief !== campaign.brief;
	// Open before the script is written (it feeds the script).
	const [open, setOpen] = useState(!campaign.hasScript);
	async function submit(event: FormEvent) {
		event.preventDefault();
		const result = await update.run({
			id: campaign.id,
			revision: campaign.revision,
			brief,
		});
		if (result?.ok && campaign.hasScript) setOpen(false);
	}
	if (!open)
		return (
			<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
				<span className="min-w-0 flex-1 truncate">
					<span className="text-muted-foreground">Requirements </span>
					{campaign.brief.trim() || "none"}
				</span>
				<Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
					<Pencil data-icon="inline-start" />
					Edit
				</Button>
			</div>
		);
	return (
		<form onSubmit={submit} className="flex flex-col gap-4">
			<FormError error={update.error} />
			<Field>
				<FieldLabel htmlFor="req-brief">Requirements</FieldLabel>
				<Textarea
					id="req-brief"
					rows={2}
					value={brief}
					onChange={(e) => setBrief(e.target.value)}
				/>
			</Field>
			<div className="flex gap-2">
				<Button
					type="submit"
					variant="outline"
					disabled={!changed || update.pending}
				>
					<Save data-icon="inline-start" />
					Save requirements
				</Button>
				{campaign.hasScript && (
					<Button
						type="button"
						variant="ghost"
						onClick={() => {
							setBrief(campaign.brief);
							setOpen(false);
						}}
					>
						Cancel
					</Button>
				)}
			</div>
		</form>
	);
}

/**
 * The win the AI slot shows, beside the slot it appears in. The market's
 * rule is a hint and a warning; any amount saves (owner, 2026-10-28).
 * The built slot sets its own amount in the slot builder.
 */
function SlotWinAmount({ page }: { page: LoadedPage }) {
	const { campaign } = page;
	const update = useAction(updateCampaignFn, { success: "Saved" });
	const [winAmount, setWinAmount] = useState(String(campaign.winAmount));
	if (!showsWin(campaign.winRule))
		return (
			<p className="text-sm text-muted-foreground">
				No win amount: {campaign.market.name} shows no win on screen.
			</p>
		);
	const amount = Number(winAmount);
	const valid = Number.isInteger(amount) && amount > 0;
	const changed = valid && amount !== campaign.winAmount;
	const outside = valid
		? winAmountProblem(campaign.winRule, amount, campaign.market.name)
		: null;
	return (
		<form
			className="flex flex-col gap-1"
			onSubmit={async (event) => {
				event.preventDefault();
				if (changed)
					await update.run({
						id: campaign.id,
						revision: campaign.revision,
						winAmount: amount,
					});
			}}
		>
			<FormError error={update.error} />
			<div className="flex flex-wrap items-center gap-2">
				<Label htmlFor="slot-win" className="text-sm">
					Win amount
				</Label>
				<Input
					id="slot-win"
					inputMode="numeric"
					className="h-8 w-28"
					value={winAmount}
					onChange={(e) => setWinAmount(e.target.value)}
					aria-describedby="slot-win-hint"
				/>
				{changed && (
					<Button
						type="submit"
						variant="outline"
						size="sm"
						disabled={update.pending}
					>
						<Save data-icon="inline-start" />
						Save
					</Button>
				)}
			</div>
			{outside ? (
				<ChecksNote
					boxed={false}
					items={[`${outside} It saves anyway; it's your call.`]}
				/>
			) : (
				<p id="slot-win-hint" className="text-xs text-muted-foreground">
					No currency. {campaign.market.name} allows{" "}
					{describeWinLimit(campaign.winRule)}.
				</p>
			)}
		</form>
	);
}

/** The offer in one line, as it reads: "100% BONUS UPP TILL 2500 KR". */
function offerLine(offer: OfferInput | null) {
	if (!offer) return null;
	const line = [offer.intro, offer.top, offer.word, offer.middle, offer.bottom]
		.map((p) => p?.trim())
		.filter(Boolean)
		.join(" ");
	return line || null;
}

function WriteFirst({ page, ready }: { page: LoadedPage; ready: boolean }) {
	const write = useAction(writeScriptFn, { success: "Script written" });
	const pick = useAction(setHeroFn);
	const { campaign } = page;
	const heroes = heroCandidates(page.manifest?.assets ?? []);
	return (
		<Card>
			<CardHeader>
				<CardTitle>Script</CardTitle>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{!ready && (
					<KeyMissing name="OPENROUTER_API_KEY" what="Script writing" />
				)}
				<FormError error={write.error ?? pick.error} />
				<Requirements key={`req-${campaign.revision}`} page={page} />
				{heroes.length > 0 && (
					<HeroPicker
						label="Who leads the ad?"
						choices={heroes}
						value={campaign.heroAssetId}
						disabled={pick.pending || write.pending}
						onPick={(heroAssetId) =>
							void pick.run({
								id: campaign.id,
								revision: campaign.revision,
								heroAssetId,
								rewrite: false,
							})
						}
					/>
				)}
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

function KeyMissing({ name, what }: { name: string; what: string }) {
	return (
		<Alert>
			<TriangleAlert />
			<AlertTitle>{what} isn't set up</AlertTitle>
			<AlertDescription>
				<p>
					Add the <code>{name}</code> secret to the Worker, then reload.
				</p>
			</AlertDescription>
		</Alert>
	);
}

const replaceTuple = (
	t: [string, string],
	i: 0 | 1,
	v: string,
): [string, string] => (i === 0 ? [v, t[1]] : [t[0], v]);

/**
 * The script, editable at any time (owner, 2026-10-23: no approval, no
 * read-only state). The concept and the on-screen copy show; the hook's
 * details open on request, and its prompts only for admins.
 */
function ScriptCard({ page }: { page: LoadedPage }) {
	const { campaign, manifest, problems, isAdmin } = page;
	// biome-ignore lint/style/noNonNullAssertion: rendered only with a script.
	const [script, setScript] = useState<CampaignScript>(campaign.script!);
	const save = useAction(saveScriptFn, { success: "Script saved" });
	const write = useAction(writeScriptFn, { success: "Script rewritten" });
	const dirty = JSON.stringify(script) !== JSON.stringify(campaign.script);
	const ref = { id: campaign.id, revision: campaign.revision };
	const set = (patch: Partial<CampaignScript>) =>
		setScript((s) => ({ ...s, ...patch }));
	const hookAssets = manifest?.assets.filter((a) => a.hook) ?? [];
	const character = script.hook.character;
	const psmm = page.offerAllowed;
	// The person's character pick, confirmed before the script is rewritten.
	const pick = useAction(setHeroFn, { success: "Character changed" });
	const [pendingHero, setPendingHero] = useState<{ id: string | null } | null>(
		null,
	);
	const heroes = heroCandidates(manifest?.assets ?? []);
	const error = save.error ?? write.error ?? pick.error;

	return (
		<Card>
			<CardHeader>
				<CardTitle>Script</CardTitle>
				<CardAction>
					<ConfirmAction
						trigger={
							<Button
								variant="ghost"
								size="sm"
								disabled={write.pending || !page.setup.script}
							>
								{write.pending ? (
									<Spinner data-icon="inline-start" />
								) : (
									<RefreshCw data-icon="inline-start" />
								)}
								{write.pending ? "Rewriting…" : "Rewrite"}
							</Button>
						}
						title="Write a new script?"
						description="This replaces the current script, including your edits. Stills and takes made so far stay."
						confirmLabel="Rewrite"
						onConfirm={() => write.run(ref)}
					/>
				</CardAction>
			</CardHeader>
			<CardContent className="flex flex-col gap-5">
				<FormError error={error} />
				<Requirements key={`req-${campaign.revision}`} page={page} />
				{!dirty && <ChecksNote items={problems} boxed={false} />}
				{heroes.length > 0 && (
					<div className="flex flex-col gap-2">
						<HeroPicker
							choices={heroes}
							value={campaign.heroAssetId}
							aiPick={character.source === "asset" ? character.assetId : null}
							disabled={pick.pending}
							onPick={(heroAssetId) => {
								const current =
									campaign.heroAssetId ??
									(character.source === "asset" ? character.assetId : null);
								// The AI's own choice, made the person's: nothing to rewrite.
								if (heroAssetId !== null && heroAssetId === current)
									void pick.run({ ...ref, heroAssetId, rewrite: false });
								else setPendingHero({ id: heroAssetId });
							}}
						/>
						{pendingHero && (
							<Alert>
								<AlertTitle>
									{pendingHero.id
										? `Rewrite the script around ${heroName(heroes.find((h) => h.assetId === pendingHero.id)?.subject ?? "this character")}?`
										: "Let the AI choose the character and rewrite the script?"}
								</AlertTitle>
								<AlertDescription className="flex flex-col gap-2">
									The opening follows the character, so the script is written
									again. Stills and takes made so far stay.
									<span className="flex gap-2">
										<Button
											size="sm"
											disabled={pick.pending}
											onClick={async () => {
												const result = await pick.run({
													...ref,
													heroAssetId: pendingHero.id,
													rewrite: true,
												});
												if (result?.ok) setPendingHero(null);
											}}
										>
											{pick.pending ? (
												<Spinner data-icon="inline-start" />
											) : (
												<RefreshCw data-icon="inline-start" />
											)}
											{pick.pending ? "Rewriting…" : "Rewrite the script"}
										</Button>
										<Button
											size="sm"
											variant="ghost"
											onClick={() => setPendingHero(null)}
										>
											Cancel
										</Button>
									</span>
								</AlertDescription>
							</Alert>
						)}
					</div>
				)}
				<Field>
					<FieldLabel htmlFor="s-concept">Concept</FieldLabel>
					<Textarea
						id="s-concept"
						rows={2}
						value={script.concept}
						onChange={(e) => set({ concept: e.target.value })}
					/>
				</Field>
				{psmm ? (
					// PSMM shows the offer instead of copy. It isn't part of the
					// script and is edited in the working area or the static ads.
					<p className="text-sm">
						<span className="text-muted-foreground">Welcome offer: </span>
						{offerLine(page.staticOffer) ?? "not written yet"}
					</p>
				) : (
					<FieldSet>
						<FieldLegend variant="label">On-screen copy</FieldLegend>
						<FieldGroup className="grid gap-4 sm:grid-cols-2">
							<TwoToneFields
								id="s-hook"
								label="Opening"
								value={script.hook.headline}
								onChange={(headline) =>
									set({ hook: { ...script.hook, headline } })
								}
							/>
							<TwoToneFields
								id="s-pack"
								label="Closing"
								value={script.packshot.headline}
								onChange={(headline) => set({ packshot: { headline } })}
							/>
						</FieldGroup>
					</FieldSet>
				)}
				<Collapsible>
					<CollapsibleTrigger asChild>
						<Button variant="ghost" size="sm" className="self-start">
							<ChevronDown data-icon="inline-start" />
							Hook details
						</Button>
					</CollapsibleTrigger>
					<CollapsibleContent className="pt-2">
						<FieldGroup className="grid gap-4 sm:grid-cols-3">
							<Field>
								<FieldLabel htmlFor="s-character">Character</FieldLabel>
								<Select
									value={
										character.source === "asset"
											? character.assetId
											: "generated"
									}
									onValueChange={(v) =>
										set({
											hook: {
												...script.hook,
												character:
													v === "generated"
														? {
																source: "generated",
																description: "",
																styleAssetId: hookAssets[0]?.assetId ?? "",
															}
														: { source: "asset", assetId: v },
											},
										})
									}
								>
									<SelectTrigger id="s-character" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectGroup>
											{hookAssets.map((a) => (
												<SelectItem key={a.assetId} value={a.assetId}>
													{a.subject.replaceAll("-", " ")} ({a.file})
												</SelectItem>
											))}
											<SelectItem value="generated">
												New character (generated)
											</SelectItem>
										</SelectGroup>
									</SelectContent>
								</Select>
							</Field>
							<Field>
								<FieldLabel htmlFor="s-approach">Hook approach</FieldLabel>
								<Select
									value={script.hook.approach ?? "cinematic"}
									onValueChange={(v) =>
										set({
											hook: { ...script.hook, approach: v as HookApproach },
										})
									}
								>
									<SelectTrigger id="s-approach" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectGroup>
											{HOOK_APPROACHES.map((a) => (
												<SelectItem key={a} value={a}>
													{APPROACH_LABELS[a]}
												</SelectItem>
											))}
										</SelectGroup>
									</SelectContent>
								</Select>
							</Field>
							<Field>
								<FieldLabel htmlFor="s-seconds">Seconds</FieldLabel>
								<NumberField
									id="s-seconds"
									min={2}
									max={6}
									step={0.5}
									value={script.hook.seconds}
									onValueChange={(seconds) =>
										set({
											hook: {
												...script.hook,
												seconds,
											},
										})
									}
								/>
							</Field>
							{character.source === "generated" && (
								<>
									<Field className="sm:col-span-2">
										<FieldLabel htmlFor="s-desc">
											Who the character is
										</FieldLabel>
										<Textarea
											id="s-desc"
											rows={2}
											value={character.description}
											onChange={(e) =>
												set({
													hook: {
														...script.hook,
														character: {
															...character,
															description: e.target.value,
														},
													},
												})
											}
										/>
									</Field>
									<Field>
										<FieldLabel htmlFor="s-style">Art style from</FieldLabel>
										<Select
											value={character.styleAssetId}
											onValueChange={(v) =>
												set({
													hook: {
														...script.hook,
														character: { ...character, styleAssetId: v },
													},
												})
											}
										>
											<SelectTrigger id="s-style" className="w-full">
												<SelectValue />
											</SelectTrigger>
											<SelectContent>
												<SelectGroup>
													{(manifest?.assets ?? []).map((a) => (
														<SelectItem key={a.assetId} value={a.assetId}>
															{a.file}
														</SelectItem>
													))}
												</SelectGroup>
											</SelectContent>
										</Select>
									</Field>
								</>
							)}
							<Field className="sm:col-span-3">
								<FieldLabel htmlFor="s-action">
									What the character does
								</FieldLabel>
								<Textarea
									id="s-action"
									rows={2}
									value={script.hook.action}
									onChange={(e) =>
										set({
											hook: { ...script.hook, action: e.target.value },
										})
									}
								/>
							</Field>
							{isAdmin && (
								<>
									<Field className="sm:col-span-3">
										<FieldLabel htmlFor="s-inspiration">
											What the hook is built on
										</FieldLabel>
										<Textarea
											id="s-inspiration"
											rows={2}
											value={script.hook.inspiration ?? ""}
											onChange={(e) =>
												set({
													hook: {
														...script.hook,
														inspiration: e.target.value || undefined,
													},
												})
											}
										/>
									</Field>
									<Field className="sm:col-span-3">
										<FieldLabel htmlFor="s-still">
											Concept still prompt (admins)
										</FieldLabel>
										<Textarea
											id="s-still"
											rows={3}
											value={script.hook.stillPrompt ?? ""}
											onChange={(e) =>
												set({
													hook: {
														...script.hook,
														stillPrompt: e.target.value || undefined,
													},
												})
											}
										/>
									</Field>
									<Field className="sm:col-span-3">
										<FieldLabel htmlFor="s-prompt">
											Video prompt (admins)
										</FieldLabel>
										<Textarea
											id="s-prompt"
											rows={3}
											value={script.hook.videoPrompt}
											onChange={(e) =>
												set({
													hook: { ...script.hook, videoPrompt: e.target.value },
												})
											}
										/>
									</Field>
								</>
							)}
						</FieldGroup>
					</CollapsibleContent>
				</Collapsible>
				{dirty && (
					<div className="flex flex-wrap gap-2">
						<Button
							disabled={save.pending}
							onClick={() => void save.run({ ...ref, script })}
						>
							{save.pending ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Save data-icon="inline-start" />
							)}
							Save script
						</Button>
						<Button
							variant="ghost"
							// biome-ignore lint/style/noNonNullAssertion: rendered only with a script.
							onClick={() => setScript(campaign.script!)}
						>
							Discard changes
						</Button>
					</div>
				)}
			</CardContent>
		</Card>
	);
}

function TwoToneFields({
	id,
	label,
	value,
	onChange,
}: {
	id: string;
	label: string;
	value: [string, string];
	onChange: (v: [string, string]) => void;
}) {
	return (
		<>
			<Field>
				<FieldLabel htmlFor={`${id}-gold`}>{label}: first line</FieldLabel>
				<Input
					id={`${id}-gold`}
					value={value[0]}
					onChange={(e) => onChange(replaceTuple(value, 0, e.target.value))}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor={`${id}-white`}>{label}: second line</FieldLabel>
				<Input
					id={`${id}-white`}
					value={value[1]}
					onChange={(e) => onChange(replaceTuple(value, 1, e.target.value))}
				/>
			</Field>
		</>
	);
}

/**
 * The slot, after the hook: "Built from game art" (the game's own art, set
 * up in the slot builder and shown in the working area once approved) or "AI remake" (made in the
 * background while people work on the hook, its takes picked in the working
 * area). The game's default is preselected.
 */
function SlotSection({ page }: { page: LoadedPage }) {
	const production = useSlotProduction(page);
	const builtSlot = useBuiltSlot();
	const built = builtSlot?.method === "built";
	return (
		<section
			aria-labelledby="slot-heading"
			className="flex flex-col gap-2 rounded-xl border px-4 py-3"
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 id="slot-heading" className="flex items-center gap-2 font-semibold">
					<Film aria-hidden className="size-4 text-muted-foreground" />
					Slot
				</h2>
				<div data-sc="slot-source" className="flex items-center gap-2">
					<SlotMethodChoice />
				</div>
			</div>
			{built ? (
				<BuiltSlotSummary campaignId={page.campaign.id} />
			) : (
				<>
					<SlotWinAmount key={page.campaign.revision} page={page} />
					<SlotStatus production={production} />
				</>
			)}
			{!built && production.offered.length === 0 && !production.error && (
				<p className="text-sm text-muted-foreground">
					The slot is made in the background from the gameplay moment; its takes
					are picked in the working area.
				</p>
			)}
		</section>
	);
}

const STATUS_LABEL = {
	queued: "Queued",
	running: "Generating",
	done: "Ready",
	failed: "Failed",
} as const;

/** Models, prompts and every job, for admins checking what the AI did. */
function AdminDetails({ page }: { page: LoadedPage }) {
	const { models, jobs, campaign } = page;
	if (!models) return null;
	return (
		<Collapsible>
			<CollapsibleTrigger asChild>
				<Button variant="ghost" size="sm" className="self-start">
					<ChevronDown data-icon="inline-start" />
					Details (admins)
				</Button>
			</CollapsibleTrigger>
			<CollapsibleContent className="flex flex-col gap-3 pt-2 text-sm">
				<p className="text-muted-foreground">
					Script {campaign.scriptModel ?? models.scriptModel}
					{campaign.scriptWrittenAt
						? ` (${new Date(campaign.scriptWrittenAt).toLocaleString()})`
						: ""}{" "}
					· images {campaign.aiModels.image} · video {campaign.aiModels.video}
				</p>
				<ul className="flex flex-col divide-y rounded-md border">
					{jobs.map((job) => (
						<li key={job.id} className="flex flex-col gap-1 p-2">
							<span className="font-medium">
								{job.kind === "hook_clip" ? "Clip" : "Still"} · {job.role} ·{" "}
								{job.aspect} · {STATUS_LABEL[job.status]}
								{job.selected ? " · picked" : ""}
							</span>
							<span className="text-xs text-muted-foreground">
								{job.model} · {new Date(job.createdAt).toLocaleString()}
							</span>
							{job.request && (
								<span className="text-xs">Change asked: {job.request}</span>
							)}
							{job.prompt && (
								<details className="text-xs text-muted-foreground">
									<summary className="cursor-pointer">Prompt</summary>
									<p className="mt-1 whitespace-pre-wrap">{job.prompt}</p>
								</details>
							)}
							<ErrorNote message={job.error} className="text-xs" />
						</li>
					))}
				</ul>
				{page.slots.length > 0 && (
					<ul className="flex flex-col divide-y rounded-md border">
						{page.slots.map((slot) => (
							<li key={slot.id} className="flex flex-col gap-1 p-2">
								<span className="font-medium">
									Slot · {takeLabel(slot)} · {STATUS_LABEL[slot.status]}
									{slot.selected ? " · picked" : ""}
									{slot.current ? "" : " · earlier moment"}
								</span>
								<span className="text-xs text-muted-foreground">
									{slot.model} · {new Date(slot.createdAt).toLocaleString()}
								</span>
								{slot.prompt && (
									<details className="text-xs text-muted-foreground">
										<summary className="cursor-pointer">Prompt</summary>
										<p className="mt-1 whitespace-pre-wrap">{slot.prompt}</p>
									</details>
								)}
								<ErrorNote message={slot.error} className="text-xs" />
							</li>
						))}
					</ul>
				)}
			</CollapsibleContent>
		</Collapsible>
	);
}
