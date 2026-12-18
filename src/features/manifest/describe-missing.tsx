import { useRouter } from "@tanstack/react-router";
import { RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { videoMeta } from "#/features/motion/video-meta";
import { invalidateSearchIndex } from "#/features/search/search-cache";
import { briefError } from "#/lib/friendly-error";
import { describeError } from "#/lib/use-action";
import {
	autoDescribeVideoFn,
	describeGapsFn,
	describeNewAssetFn,
	finishGameFn,
	videoDescribeStatusFn,
} from "./describe.functions";

/** Images described at a time, as the uploader does. */
const CONCURRENCY = 3;
/** How often the page checks on videos another open page is describing. */
const POLL_MS = 15_000;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Describes what in this game has no description yet, on its own, while
 * the page is open (owner, 2026-10-26: no card and no "Describe them now"
 * button; imported and uploaded files are described without anyone
 * asking). Gameplay videos are anyone's to describe and are claimed on the
 * server, so several open pages never describe one twice; images are
 * described for whoever may change them (their own, or any for admins),
 * then the game's profile and manifest. The page shows one quiet line
 * while it works, nothing when done, and a small retry when something
 * failed.
 */
export function DescribeMissing({ gameId }: { gameId: string }) {
	const router = useRouter();
	/** What is being described now: images and videos, by this page or another. */
	const [working, setWorking] = useState({ images: 0, videos: 0 });
	const [failed, setFailed] = useState<{ ids: string[]; problems: string[] }>({
		ids: [],
		problems: [],
	});
	const started = useRef(false);
	const live = useRef(true);

	const run = useCallback(
		async (retryIds: string[] = []) => {
			const problems: string[] = [];
			const failedIds: string[] = [];
			const note = (what: string, cause: unknown) =>
				problems.push(`${what}: ${describeError(cause)}`);
			const [gaps, videos] = await Promise.all([
				describeGapsFn({ data: { gameId } }).catch(() => null),
				videoDescribeStatusFn({ data: { gameId } }).catch(() => null),
			]);
			if (!gaps || !videos || !live.current) return;
			const retrying = new Set(retryIds);
			const assetIds = retryIds.length ? [] : gaps.assetIds;
			const mine = videos.filter((v) =>
				retrying.size ? retrying.has(v.id) : v.state === "waiting",
			);
			const elsewhere = videos.filter(
				(v) => v.state === "describing" && !retrying.has(v.id),
			);
			const gaveUp = retrying.size
				? []
				: videos.filter((v) => v.state === "gave_up");
			if (
				assetIds.length + mine.length + elsewhere.length === 0 &&
				(gaps.hasProfile || retrying.size)
			) {
				setFailed({
					ids: gaveUp.map((v) => v.id),
					problems: gaveUp.length
						? ["The video model couldn't find the spins after a few tries."]
						: [],
				});
				return;
			}
			setFailed({ ids: [], problems: [] });
			setWorking({
				images: assetIds.length,
				videos: mine.length + elsewhere.length,
			});
			let described = 0;

			let next = 0;
			await Promise.all(
				Array.from(
					{ length: Math.min(CONCURRENCY, assetIds.length) },
					async () => {
						while (next < assetIds.length) {
							const assetId = assetIds[next++];
							try {
								const r = await describeNewAssetFn({ data: { assetId } });
								if (r.ok) described++;
								else problems.push(`An image: ${briefError(r.message)}`);
							} catch (cause) {
								note("An image", cause);
							}
							if (live.current)
								setWorking((w) => ({ ...w, images: w.images - 1 }));
						}
					},
				),
			);

			for (const video of mine) {
				if (!live.current) return;
				// The browser reads WebM too; without it the server reads the MP4.
				const meta = await videoMeta(
					`/media/motion/${video.id}?variant=play`,
				).catch(() => null);
				try {
					const r = await autoDescribeVideoFn({
						data: {
							motionFileId: video.id,
							meta: meta && {
								duration: meta.duration,
								width: Math.round(meta.width),
								height: Math.round(meta.height),
							},
							retry: retrying.has(video.id),
						},
					});
					if (r.ok) described++;
					// Another page took it; it is checked on below.
					else if (r.code === "conflict") elsewhere.push(video);
					else {
						failedIds.push(video.id);
						problems.push(`A video: ${briefError(r.message)}`);
					}
				} catch (cause) {
					failedIds.push(video.id);
					note("A video", cause);
				}
				if (live.current) setWorking((w) => ({ ...w, videos: w.videos - 1 }));
			}

			// Videos another page is describing: check until they are done.
			let waiting = elsewhere.map((v) => v.id);
			if (live.current) setWorking((w) => ({ ...w, videos: waiting.length }));
			while (waiting.length > 0 && live.current) {
				await new Promise((resolve) => setTimeout(resolve, POLL_MS));
				const now = await videoDescribeStatusFn({ data: { gameId } }).catch(
					() => null,
				);
				if (!now) break;
				const left = new Map(now.map((v) => [v.id, v.state]));
				for (const id of waiting)
					if (!left.has(id)) described++;
					else if (left.get(id) !== "describing") {
						failedIds.push(id);
						problems.push("A video: the other run didn't finish it.");
					}
				waiting = waiting.filter((id) => left.get(id) === "describing");
				if (live.current) setWorking((w) => ({ ...w, videos: waiting.length }));
			}
			if (!live.current) return;

			// A game's first descriptions also get its profile; the manifest follows.
			if (described > 0 || !gaps.hasProfile)
				try {
					const finished = await finishGameFn({ data: { gameId } });
					if (!finished.ok)
						problems.push(`Game description: ${briefError(finished.message)}`);
				} catch (cause) {
					note("Game description", cause);
				}
			if (!live.current) return;
			setWorking({ images: 0, videos: 0 });
			for (const v of gaveUp) failedIds.push(v.id);
			if (gaveUp.length)
				problems.push(
					"The video model couldn't find the spins after a few tries.",
				);
			setFailed({ ids: failedIds, problems });
			if (described > 0) {
				invalidateSearchIndex();
				await router.invalidate();
			}
		},
		[gameId, router],
	);

	useEffect(() => {
		live.current = true;
		if (!started.current) {
			started.current = true;
			void run();
		}
		return () => {
			live.current = false;
		};
	}, [run]);

	const busy = working.images + working.videos;
	if (busy > 0) {
		const parts = [
			working.images > 0 && plural(working.images, "image"),
			working.videos > 0 && plural(working.videos, "gameplay video"),
		].filter(Boolean);
		return (
			<p
				className="flex items-center gap-2 text-sm text-muted-foreground"
				role="status"
			>
				<Spinner />
				Describing {parts.join(" and ")}…
			</p>
		);
	}
	if (failed.problems.length === 0) return null;
	return (
		<div
			className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"
			role="status"
		>
			<span title={failed.problems.slice(0, 5).join("\n")}>
				{failed.ids.length > 0
					? `Couldn't describe ${plural(failed.ids.length, "gameplay video")} for campaigns.`
					: "Couldn't describe everything for campaigns."}
			</span>
			<Button
				variant="link"
				size="sm"
				className="h-auto p-0"
				onClick={() => void run(failed.ids)}
			>
				<RotateCw data-icon="inline-start" />
				Retry
			</Button>
		</div>
	);
}
