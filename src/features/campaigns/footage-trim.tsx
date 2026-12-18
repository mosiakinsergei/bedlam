import {
	Slider,
	SliderControl,
	SliderIndicator,
	SliderThumb,
	SliderTrack,
} from "@ui-sdk/react/slider";
import { Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { type ActFootage, MAX_FOOTAGE_SECONDS, MIN_ACT_SECONDS } from "./acts";

const tenth = (v: number) => Math.round(v * 10) / 10;

/**
 * A piece with one end moved, inside a video `max` seconds long: the other
 * end is pulled along so the piece stays between one second and the
 * longest an act may play.
 */
export function fitPiece(
	start: number,
	end: number,
	moved: "start" | "end",
	max: number,
) {
	let s = Math.max(0, Math.min(start, max - MIN_ACT_SECONDS));
	let e = Math.min(max, Math.max(end, MIN_ACT_SECONDS));
	if (moved === "start") {
		e = Math.min(max, Math.max(e, s + MIN_ACT_SECONDS));
		e = Math.min(e, s + MAX_FOOTAGE_SECONDS);
	} else {
		s = Math.max(0, Math.min(s, e - MIN_ACT_SECONDS));
		s = Math.max(s, e - MAX_FOOTAGE_SECONDS);
	}
	return { start: tenth(s), end: tenth(e) };
}

/**
 * The piece of a game video an act plays, cut on the video itself: the two
 * thumbs are its start and end (the picture follows the one being moved),
 * "here" sets either from where the video stands, and Play runs just the
 * piece. It stays between one second and the longest an act may play.
 */
export function FootageTrim({
	label,
	src,
	value,
	onChange,
}: {
	/** "Act 3", for the names of its controls. */
	label: string;
	/** The video's playable URL. */
	src: string;
	value: ActFootage;
	onChange: (next: Pick<ActFootage, "start" | "end">) => void;
}) {
	const video = useRef<HTMLVideoElement | null>(null);
	const [duration, setDuration] = useState(0);
	const stopAt = useRef<number | null>(null);
	const max = Math.max(duration, value.end, MIN_ACT_SECONDS);

	// Play stops at the end of the piece.
	useEffect(() => {
		const node = video.current;
		if (!node) return;
		const onTime = () => {
			if (stopAt.current !== null && node.currentTime >= stopAt.current) {
				node.pause();
				stopAt.current = null;
			}
		};
		node.addEventListener("timeupdate", onTime);
		return () => node.removeEventListener("timeupdate", onTime);
	}, []);

	const seek = (t: number) => {
		if (video.current) video.current.currentTime = t;
	};
	function set(start: number, end: number, moved: "start" | "end") {
		const piece = fitPiece(start, end, moved, max);
		onChange(piece);
		seek(moved === "start" ? piece.start : piece.end);
	}

	return (
		<div className="flex flex-col gap-3">
			<video
				ref={video}
				src={src}
				aria-label={`${label}: the game video`}
				className="aspect-video w-full rounded-md bg-black object-contain"
				controls
				muted
				playsInline
				preload="metadata"
				onLoadedMetadata={(e) => {
					setDuration(e.currentTarget.duration || 0);
					e.currentTarget.currentTime = value.start;
				}}
			/>
			<Slider
				value={[value.start, value.end]}
				min={0}
				max={max}
				step={0.1}
				minStepsBetweenThumbs={MIN_ACT_SECONDS * 10}
				disabled={duration === 0}
				onValueChange={(next, details) => {
					const [s, e] = next as number[];
					set(s, e, details.thumb === 0 ? "start" : "end");
				}}
			>
				<SliderControl>
					<SliderTrack>
						<SliderIndicator />
						<SliderThumb aria-label={`${label}: the piece starts at`} />
						<SliderThumb aria-label={`${label}: the piece ends at`} />
					</SliderTrack>
				</SliderControl>
			</Slider>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					variant="outline"
					size="sm"
					disabled={duration === 0}
					onClick={() =>
						set(video.current?.currentTime ?? 0, value.end, "start")
					}
				>
					Start here
				</Button>
				<Button
					variant="outline"
					size="sm"
					disabled={duration === 0}
					onClick={() =>
						set(value.start, video.current?.currentTime ?? max, "end")
					}
				>
					End here
				</Button>
				<Button
					variant="ghost"
					size="sm"
					disabled={duration === 0}
					onClick={() => {
						const node = video.current;
						if (!node) return;
						node.currentTime = value.start;
						stopAt.current = value.end;
						void node.play();
					}}
				>
					<Play data-icon="inline-start" />
					Play the piece
				</Button>
				<span className="ms-auto text-muted-foreground text-sm tabular-nums">
					{value.start.toFixed(1)}–{value.end.toFixed(1)} s ·{" "}
					{tenth(value.end - value.start).toFixed(1)} s long
				</span>
			</div>
		</div>
	);
}
