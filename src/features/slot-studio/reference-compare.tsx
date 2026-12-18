import type { PlayerRef } from "@remotion/player";
import { type RefObject, useEffect, useRef, useState } from "react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { FPS } from "#/render/types";
import { useBuiltSlot } from "./built-slot-store";

/**
 * The real game beside the built slot (Slot Lab's reference clip, kept for
 * the campaign editor, owner 2026-10-24): one of the game's gameplay clips
 * plays aligned with the preview's gameplay section (it starts, pauses and
 * seeks with the preview), or a reference still shows. Muted.
 */
export function ReferenceCompare({
	player,
	frame,
	startFrame,
	endFrame,
}: {
	player: RefObject<PlayerRef | null>;
	frame: number;
	/** The gameplay section in the preview's frames. */
	startFrame: number;
	endFrame: number;
}) {
	const store = useBuiltSlot();
	const refs = store?.state?.built?.references;
	const options = [
		...(refs?.clips ?? []).map((c) => ({ ...c, kind: "clip" as const })),
		...(refs?.stills ?? []).map((s) => ({ ...s, kind: "still" as const })),
	];
	const [chosen, setChosen] = useState<string | null>(null);
	const pick = options.find((o) => o.id === chosen) ?? options[0];
	const video = useRef<HTMLVideoElement>(null);
	const [playing, setPlaying] = useState(false);

	useEffect(() => {
		const p = player.current;
		if (!p) return;
		const on = () => setPlaying(true);
		const off = () => setPlaying(false);
		p.addEventListener("play", on);
		p.addEventListener("pause", off);
		p.addEventListener("ended", off);
		return () => {
			p.removeEventListener("play", on);
			p.removeEventListener("pause", off);
			p.removeEventListener("ended", off);
		};
	}, [player]);

	// Aligned with the gameplay section: before it the clip waits at its start.
	useEffect(() => {
		const v = video.current;
		if (!v || pick?.kind !== "clip") return;
		const inSection = frame >= startFrame && frame < endFrame;
		const t = Math.max(0, (frame - startFrame) / FPS);
		if (Number.isFinite(v.duration) && t > v.duration) return;
		if (Math.abs(v.currentTime - t) > 0.25) v.currentTime = t;
		if (playing && inSection && v.paused) void v.play().catch(() => {});
		if ((!playing || !inSection) && !v.paused) v.pause();
	}, [frame, startFrame, endFrame, playing, pick]);

	if (!store?.compare || !pick) return null;
	return (
		<figure className="flex min-w-0 flex-col gap-2">
			<Select value={pick.id} onValueChange={setChosen}>
				<SelectTrigger size="sm" aria-label="What to compare with">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{options.map((o) => (
						<SelectItem key={o.id} value={o.id}>
							{o.kind === "clip" ? `Clip: ${o.label}` : o.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<div className="flex min-h-0 items-center justify-center overflow-hidden rounded-lg bg-black">
				{pick.kind === "clip" ? (
					<video
						ref={video}
						key={pick.id}
						src={pick.url}
						muted
						playsInline
						preload="auto"
						className="max-h-[70vh] w-full object-contain"
					/>
				) : (
					<img
						src={pick.url}
						alt={pick.label}
						className="max-h-[70vh] w-full object-contain"
					/>
				)}
			</div>
			<figcaption className="text-xs text-muted-foreground">
				The real game
				{pick.kind === "clip" ? ", playing with the gameplay section" : ""}.
			</figcaption>
		</figure>
	);
}
