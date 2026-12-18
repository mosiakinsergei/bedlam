import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import type { MotionFileView } from "#/features/games/detail-types";

const REFRESH_MS = 20_000;

/** True while ffmpeg is still making a MOV's WebM preview. */
export const previewInFlight = (file: MotionFileView) =>
	file.previewStatus === "pending" || file.previewStatus === "processing";

/**
 * Reloads the page's data every 20 seconds while any MOV preview is still
 * being made, so it starts playing without a manual refresh. Stops once
 * none is waiting or the tab is hidden.
 */
export function usePreviewRefresh(files: MotionFileView[]) {
	const router = useRouter();
	const waiting = files.some(previewInFlight);
	useEffect(() => {
		if (!waiting) return;
		const timer = window.setInterval(() => {
			if (document.visibilityState === "visible") void router.invalidate();
		}, REFRESH_MS);
		return () => window.clearInterval(timer);
	}, [waiting, router]);
}
