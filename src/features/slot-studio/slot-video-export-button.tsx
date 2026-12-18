import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { briefError } from "#/lib/friendly-error";
import { describeError } from "#/lib/use-action";
import type { SlotFormat } from "#/render/built-slot/formats";
import { useBuiltSlot } from "./built-slot-store";
import {
	requestSlotBuildVideoFn,
	slotBuildRenderStatusFn,
} from "./slot-builds.functions";

const POLL_MS = 5000;
/** Longer than the render Worker lets one video take. */
const WAIT_MS = 35 * 60 * 1000;

/**
 * Saves the slot as an MP4 in the format shown: the whole slot on its own
 * background, as the builder plays it. The render Worker makes it; this
 * waits and then downloads it. A video already made from the same slot
 * downloads at once.
 */
export function SlotVideoExportButton({
	buildId,
	format,
}: {
	buildId: string;
	format: SlotFormat;
}) {
	const store = useBuiltSlot();
	const [status, setStatus] = useState<string | null>(null);
	const abort = useRef<AbortController | null>(null);
	// Leaving the page stops the waiting, not the render.
	useEffect(() => () => abort.current?.abort(), []);
	if (!store?.state?.built) return null;

	const run = async () => {
		const controller = new AbortController();
		abort.current = controller;
		const { signal } = controller;
		setStatus("Starting…");
		try {
			const queued = await requestSlotBuildVideoFn({
				data: { id: buildId, format },
			});
			if (!queued.ok) throw new Error(queued.message);
			let video = queued.value;
			const started = Date.now();
			while (video.status === "queued" || video.status === "rendering") {
				if (Date.now() - started > WAIT_MS)
					throw new Error(
						"The video is still rendering. Export again in a few minutes.",
					);
				setStatus(
					video.status === "queued"
						? "Waiting for a render server…"
						: "Rendering the video…",
				);
				await new Promise((resolve) => setTimeout(resolve, POLL_MS));
				if (signal.aborted) return;
				const [now] = await slotBuildRenderStatusFn({
					data: { id: buildId, ids: [video.id] },
				});
				if (signal.aborted) return;
				if (!now) throw new Error("The video is no longer there.");
				video = now;
			}
			if (video.status !== "done" || !video.url)
				throw new Error(video.error ?? "The video couldn't be rendered.");
			const link = document.createElement("a");
			link.href = video.url;
			link.download = "";
			document.body.appendChild(link);
			link.click();
			link.remove();
			toast.success("Slot video saved", { description: `MP4, ${format}.` });
		} catch (cause) {
			if (!signal.aborted)
				toast.error("The slot's video export failed", {
					description: briefError(describeError(cause)),
				});
		} finally {
			if (abort.current === controller) {
				abort.current = null;
				setStatus(null);
			}
		}
	};

	return (
		<div className="flex min-w-0 items-center gap-2">
			{status && (
				<p
					className="max-w-40 truncate text-sm text-muted-foreground sm:max-w-64"
					aria-live="polite"
				>
					{status}
				</p>
			)}
			{status && (
				<Button
					size="sm"
					variant="ghost"
					title="The video keeps rendering; export again to pick it up."
					onClick={() => {
						abort.current?.abort();
						abort.current = null;
						setStatus(null);
					}}
				>
					Stop waiting
				</Button>
			)}
			<Button
				size="sm"
				disabled={status !== null || store.saving}
				title={
					store.saving ? "Saving the slot first…" : `The slot as MP4, ${format}`
				}
				onClick={() => void run()}
			>
				{status ? (
					<Spinner data-icon="inline-start" />
				) : (
					<Download data-icon="inline-start" />
				)}
				Export video
			</Button>
		</div>
	);
}
