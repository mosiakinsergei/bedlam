import { useRouter } from "@tanstack/react-router";
import { ChevronDown, Music, RefreshCw } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { SFX, SFX_ROLES, soundTimeline, winMoment } from "#/render/sound";
import type { RenderProps } from "#/render/types";
import { makeSoundFn, setSoundFn } from "./campaigns.functions";
import type { SoundView } from "./sound";

/** Campaigns whose first sound this page has asked for already. */
const asked = new Set<string>();

/**
 * The campaign's sound (DEVELOPMENT_PLAN.md phase 7): made automatically
 * the first time the video opens, played in the preview, and made again
 * with the person's own words. Switching it off renders silent videos.
 */
export function SoundPanel({
	campaignId,
	sound,
	available,
	props,
	plan,
	onChanged,
	onBusy,
}: {
	campaignId: string;
	sound: SoundView;
	/** Sound is set up (the Worker has its fal.ai key). */
	available: boolean;
	/** The previewed format, for the video's timing and win title. */
	props?: RenderProps;
	/**
	 * A video that isn't the slot kind (a video in acts) says its own
	 * timing, and which of the effects it uses.
	 */
	plan?: {
		timeline: { cut1: number; cut2: number; total: number; win: number | null };
		effects: number;
	};
	/** Something changed: the preview loads the new sound. */
	onChanged: () => void;
	/** The sound is being made here, so Render videos waits for it. */
	onBusy: (busy: boolean) => void;
}) {
	const id = useId();
	const router = useRouter();
	const make = useAction(makeSoundFn, { success: "Sound ready" });
	const toggle = useAction(setSoundFn);
	const [musicNote, setMusicNote] = useState("");
	const [fxNote, setFxNote] = useState("");
	const timeline =
		plan?.timeline ??
		(props
			? { ...soundTimeline(props), win: winMoment(props) }
			: { cut1: 0, cut2: 0, total: 3, win: null });
	const built = props?.footage.built?.spec;
	const winTitle = built?.win.show ? built.win.title : null;
	const effects = plan?.effects ?? SFX_ROLES.length;
	const busy = make.pending || sound.making;

	useEffect(() => onBusy(busy), [busy, onBusy]);

	const run = async (
		part: "all" | "music" | "fx" | "voice" | "missing",
		note = "",
	) => {
		const result = await make.run({
			id: campaignId,
			part,
			note: note.trim() || undefined,
			timeline,
		});
		if (result?.ok) {
			if (part === "music") setMusicNote("");
			if (part === "fx") setFxNote("");
			onChanged();
		}
	};

	// The first time the video opens with nothing made, the sound makes
	// itself; with parts missing (failed, or effects added since), those are
	// made once on their own.
	const idle = available && !sound.off && !sound.making && !make.pending;
	const nothing = !sound.music.ready && sound.fx.length === 0;
	const missing =
		!nothing &&
		(sound.stale ||
			!sound.music.ready ||
			sound.fx.length < effects ||
			(sound.voice && Boolean(winTitle) && !sound.voiceReady));
	// biome-ignore lint/correctness/useExhaustiveDependencies: once per campaign
	useEffect(() => {
		if (!idle || asked.has(campaignId)) return;
		if (nothing && sound.errors.length === 0) {
			asked.add(campaignId);
			void run("all");
		} else if (missing) {
			asked.add(campaignId);
			void run("missing");
		}
	}, [idle, nothing, missing, campaignId]);

	// Made from another page or tab: look again until it is done.
	useEffect(() => {
		if (!sound.making || make.pending) return;
		const timer = window.setInterval(() => void router.invalidate(), 8000);
		return () => window.clearInterval(timer);
	}, [sound.making, make.pending, router]);

	const setSwitch = async (next: { off?: boolean; voice?: boolean }) => {
		const result = await toggle.run({ id: campaignId, ...next });
		if (!result?.ok) return;
		onChanged();
		// The voice is made the first time it is switched on.
		if (next.voice && !sound.voiceReady) void run("voice");
	};

	const outgrown =
		sound.music.seconds !== null &&
		Math.abs(sound.music.seconds - timeline.total) > 1;

	return (
		<FieldSet>
			<FieldLegend variant="label" className={plan ? "sr-only" : undefined}>
				Sound
			</FieldLegend>
			{!available ? (
				<FieldDescription>
					Sound isn't set up yet: the Worker needs its fal.ai key (FAL_KEY).
				</FieldDescription>
			) : (
				<>
					<Field orientation="horizontal">
						<Switch
							id={`${id}-on`}
							checked={!sound.off}
							disabled={toggle.pending}
							onCheckedChange={(on) => void setSwitch({ off: !on })}
						/>
						<FieldLabel htmlFor={`${id}-on`}>
							Music and sound effects
						</FieldLabel>
					</Field>
					{!sound.off && (
						<>
							<div role="status" className="text-sm text-muted-foreground">
								{busy ? (
									<p className="flex items-center gap-2">
										<Spinner />
										Making the sound for this game (about a minute)…
									</p>
								) : sound.music.ready || sound.fx.length ? (
									<p>
										{sound.music.summary ?? "Music"}
										{sound.fx.length > 0 &&
											` · ${Math.min(sound.fx.length, effects)} of ${effects} effects`}
										. Press play on the preview to hear it.
									</p>
								) : (
									<p>No sound yet.</p>
								)}
							</div>
							{sound.reference && (
								<p className="text-sm text-muted-foreground">
									{sound.reference.used
										? "The music takes its style from the game's own recording."
										: sound.reference.note}
								</p>
							)}
							{outgrown && !busy && (
								<p className="text-sm text-amber-700 dark:text-amber-400">
									The music was made for {sound.music.seconds?.toFixed(1)} s;
									the video is now {timeline.total.toFixed(1)} s. Make new music
									so it ends with the video.
								</p>
							)}
							{sound.errors.length > 0 && !busy && (
								<ul className="flex flex-col gap-1 text-sm text-destructive">
									{sound.errors.map((e) => (
										<li key={e}>{e}</li>
									))}
								</ul>
							)}
							{missing && !busy && (
								<Button
									variant="outline"
									size="sm"
									className="self-start"
									onClick={() => void run("missing")}
								>
									<RefreshCw data-icon="inline-start" />
									Make the missing sounds
								</Button>
							)}
							<FormError error={make.error ?? toggle.error} />

							<Field>
								<FieldLabel htmlFor={`${id}-music`}>Music</FieldLabel>
								<div className="flex gap-2">
									<Input
										id={`${id}-music`}
										value={musicNote}
										maxLength={300}
										placeholder="What to change (optional)"
										onChange={(e) => setMusicNote(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Enter" && !busy)
												void run("music", musicNote);
										}}
									/>
									<Button
										variant="outline"
										size="sm"
										className="h-9 shrink-0"
										disabled={busy}
										onClick={() => void run("music", musicNote)}
									>
										<Music data-icon="inline-start" />
										New music
									</Button>
								</div>
							</Field>
							<Field>
								<FieldLabel htmlFor={`${id}-fx`}>Sound effects</FieldLabel>
								<div className="flex gap-2">
									<Input
										id={`${id}-fx`}
										value={fxNote}
										maxLength={300}
										placeholder="What to change (optional)"
										onChange={(e) => setFxNote(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Enter" && !busy) void run("fx", fxNote);
										}}
									/>
									<Button
										variant="outline"
										size="sm"
										className="h-9 shrink-0"
										disabled={busy}
										onClick={() => void run("fx", fxNote)}
									>
										<RefreshCw data-icon="inline-start" />
										New effects
									</Button>
								</div>
								<FieldDescription>
									{plan
										? "Placed on the video's own moments: each cut between acts, the round's result and the closing."
										: "Placed on the video's own moments: transitions, reels spinning and stopping, the game's characters and the win."}
								</FieldDescription>
							</Field>
							{winTitle && (
								<Field orientation="horizontal">
									<Switch
										id={`${id}-voice`}
										checked={sound.voice}
										disabled={toggle.pending || busy}
										onCheckedChange={(voice) => void setSwitch({ voice })}
									/>
									<FieldLabel htmlFor={`${id}-voice`}>
										Say “{winTitle}” in a voice
									</FieldLabel>
								</Field>
							)}
							{sound.brief && (
								<Collapsible>
									<CollapsibleTrigger asChild>
										<Button
											variant="ghost"
											size="sm"
											className="-ml-2 self-start"
										>
											<ChevronDown data-icon="inline-start" />
											What was asked (admins)
										</Button>
									</CollapsibleTrigger>
									<CollapsibleContent>
										<dl className="flex flex-col gap-2 pt-2 text-xs text-muted-foreground">
											<div>
												<dt className="font-medium text-foreground">Music</dt>
												<dd>{sound.brief.music.styles.join(", ")}</dd>
											</div>
											{SFX_ROLES.map((role) => (
												<div key={role}>
													<dt className="font-medium text-foreground">
														{SFX[role].label}
													</dt>
													<dd>{sound.brief?.fx[role]}</dd>
												</div>
											))}
										</dl>
									</CollapsibleContent>
								</Collapsible>
							)}
						</>
					)}
				</>
			)}
		</FieldSet>
	);
}
