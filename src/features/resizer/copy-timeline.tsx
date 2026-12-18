import type { PlayerRef } from "@remotion/player";
import { Pause, Play, Timer } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";
import { NumberField } from "#/components/number-field";
import { snapTo } from "#/components/snap-slider";
import { Button } from "#/components/ui/button";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Slider } from "#/components/ui/slider";
import { Switch } from "#/components/ui/switch";
import { cn } from "#/lib/utils";
import {
	COPY_IN_LABELS,
	COPY_INS,
	COPY_OUT_LABELS,
	COPY_OUTS,
	type CopyIn,
	type CopyOut,
	type CopyTiming,
} from "#/render/copy-timing";
import { FPS } from "#/render/types";

const time = (seconds: number) => {
	const m = Math.floor(seconds / 60);
	const s = seconds - m * 60;
	return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};
/** Seconds on the 1/10 s the inputs work in. */
const tenth = (v: number) => Math.round(v * 10) / 10;

/** One text block on the timeline. */
export interface Segment {
	id: string;
	label: string;
	in: number;
	out: number | null;
}

/**
 * Plays, pauses and scrubs the video in the canvas's player, with the text
 * blocks as segments above the scrubber: click one to select it.
 */
export function Playback({
	playerRef,
	seconds,
	segments,
	selected,
	onSelect,
	snaps = [],
}: {
	playerRef: RefObject<PlayerRef | null>;
	seconds: number;
	segments: Segment[];
	selected: string | null;
	onSelect: (id: string) => void;
	/**
	 * Seconds the playhead leans toward while it is dragged (cuts, where
	 * copy comes in and goes out), each drawn as a mark under the track.
	 */
	snaps?: readonly number[];
}) {
	const [frame, setFrame] = useState(0);
	const [playing, setPlaying] = useState(false);
	const frames = Math.max(1, Math.round(seconds * FPS));
	useEffect(() => {
		const player = playerRef.current;
		if (!player) return;
		// A player that arrived, or was moved, before this listened.
		setFrame(player.getCurrentFrame());
		const onFrame = (e: { detail: { frame: number } }) =>
			setFrame(e.detail.frame);
		const onPlay = () => setPlaying(true);
		const onPause = () => setPlaying(false);
		player.addEventListener("frameupdate", onFrame);
		player.addEventListener("play", onPlay);
		player.addEventListener("pause", onPause);
		return () => {
			player.removeEventListener("frameupdate", onFrame);
			player.removeEventListener("play", onPlay);
			player.removeEventListener("pause", onPause);
		};
	});
	const at = frame / FPS;
	const share = (v: number) => (v / Math.max(seconds, 0.001)) * 100;
	return (
		<div className="flex flex-col gap-1">
			{segments.length > 0 && (
				<div className="relative ml-[3.25rem] mr-[6.75rem] h-7">
					{segments.map((seg) => {
						const left = share(seg.in);
						const width = Math.max(1.5, share(seg.out ?? seconds) - left);
						const on = seg.id === selected;
						return (
							<button
								key={seg.id}
								type="button"
								aria-pressed={on}
								title={seg.label}
								onClick={() => {
									onSelect(seg.id);
									playerRef.current?.pause();
									playerRef.current?.seekTo(Math.round(seg.in * FPS));
								}}
								className={cn(
									"absolute inset-y-0 truncate rounded-sm border px-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
									on
										? "border-primary bg-primary text-primary-foreground"
										: "border-border bg-muted hover:bg-muted/70",
								)}
								style={{ left: `${left}%`, width: `${width}%` }}
							>
								{seg.label}
							</button>
						);
					})}
				</div>
			)}
			<div className="flex items-center gap-3">
				<Button
					size="icon"
					variant="outline"
					aria-label={playing ? "Pause" : "Play"}
					onClick={() => playerRef.current?.toggle()}
				>
					{playing ? <Pause /> : <Play />}
				</Button>
				<div className="relative min-w-0 flex-1">
					<Slider
						aria-label="Position in the video"
						min={0}
						max={frames - 1}
						step={1}
						value={[Math.min(frame, frames - 1)]}
						onValueChange={([raw]) => {
							const f = snapTo(
								raw,
								snaps.map((t) => Math.round(t * FPS)),
								frames * 0.012,
							);
							playerRef.current?.pause();
							playerRef.current?.seekTo(f);
							setFrame(f);
						}}
					/>
					{snaps.length > 0 && (
						<div aria-hidden="true" className="relative mx-2 mt-1 h-1.5">
							{snaps.map((t) => (
								<span
									key={t}
									className="absolute top-0 h-1.5 w-px bg-border"
									style={{ left: `${share(t)}%` }}
								/>
							))}
						</div>
					)}
				</div>
				<span className="w-24 shrink-0 text-right text-sm tabular-nums text-muted-foreground">
					{time(at)} / {time(seconds)}
				</span>
			</div>
		</div>
	);
}

/**
 * When the copy comes in (and, if it should, goes out) and how: typed in
 * seconds or taken from where the video is paused.
 */
export function CopyTimingFields({
	timing,
	seconds,
	playerRef,
	onChange,
	disabled,
}: {
	timing: CopyTiming;
	seconds: number;
	playerRef: RefObject<PlayerRef | null>;
	onChange: (next: CopyTiming) => void;
	disabled?: boolean;
}) {
	// One block's timing at a time; the fields belong to it.
	const now = () => tenth((playerRef.current?.getCurrentFrame() ?? 0) / FPS);
	const clampTo = (v: number) => Math.min(seconds, Math.max(0, tenth(v)));
	const setIn = (v: number) => {
		const value = clampTo(v);
		onChange({
			...timing,
			in: value,
			out: timing.out === null ? null : Math.max(value, timing.out),
		});
	};
	const setOut = (v: number) =>
		onChange({ ...timing, out: Math.max(timing.in, clampTo(v)) });
	return (
		<FieldSet disabled={disabled}>
			<FieldLegend variant="label">When</FieldLegend>
			<FieldDescription>
				Pause the video where this text should come in and press Now, or type
				the second.
			</FieldDescription>
			<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
				<Field>
					<FieldLabel htmlFor="copy-in">In at (seconds)</FieldLabel>
					<NumberField
						id="copy-in"
						min={0}
						max={seconds}
						step={0.1}
						value={timing.in}
						onValueChange={setIn}
					/>
				</Field>
				<Button variant="outline" onClick={() => setIn(now())}>
					<Timer data-icon="inline-start" />
					Now
				</Button>
			</div>
			<Field>
				<FieldLabel htmlFor="copy-in-anim">Comes in with</FieldLabel>
				<Select
					value={timing.inAnim}
					onValueChange={(v) => onChange({ ...timing, inAnim: v as CopyIn })}
					disabled={disabled}
				>
					<SelectTrigger id="copy-in-anim" className="w-full">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectGroup>
							{COPY_INS.map((id) => (
								<SelectItem key={id} value={id}>
									{COPY_IN_LABELS[id]}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
			</Field>
			<Field orientation="horizontal">
				<Switch
					id="copy-out-on"
					checked={timing.out !== null}
					onCheckedChange={(on) =>
						onChange({
							...timing,
							out: on ? Math.max(timing.in, clampTo(seconds - 1)) : null,
						})
					}
				/>
				<FieldLabel htmlFor="copy-out-on">Take it out</FieldLabel>
			</Field>
			{timing.out !== null && (
				<>
					<div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
						<Field>
							<FieldLabel htmlFor="copy-out">Out at (seconds)</FieldLabel>
							<NumberField
								id="copy-out"
								min={timing.in}
								max={seconds}
								step={0.1}
								value={timing.out}
								onValueChange={setOut}
							/>
						</Field>
						<Button variant="outline" onClick={() => setOut(now())}>
							<Timer data-icon="inline-start" />
							Now
						</Button>
					</div>
					<Field>
						<FieldLabel htmlFor="copy-out-anim">Goes out with</FieldLabel>
						<Select
							value={timing.outAnim}
							onValueChange={(v) =>
								onChange({ ...timing, outAnim: v as CopyOut })
							}
							disabled={disabled}
						>
							<SelectTrigger id="copy-out-anim" className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectGroup>
									{COPY_OUTS.map((id) => (
										<SelectItem key={id} value={id}>
											{COPY_OUT_LABELS[id]}
										</SelectItem>
									))}
								</SelectGroup>
							</SelectContent>
						</Select>
					</Field>
				</>
			)}
		</FieldSet>
	);
}
