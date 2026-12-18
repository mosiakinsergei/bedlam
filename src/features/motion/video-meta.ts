/**
 * A video's size and length as the browser reads them, from a picked file or
 * a URL. Null when the browser can't open it (MOV, or a broken file).
 */
export function videoMeta(
	source: File | string,
): Promise<{ width: number; height: number; duration: number } | null> {
	return new Promise((resolve) => {
		const url =
			typeof source === "string" ? source : URL.createObjectURL(source);
		const video = document.createElement("video");
		const done = (
			value: { width: number; height: number; duration: number } | null,
		) => {
			if (typeof source !== "string") URL.revokeObjectURL(url);
			video.removeAttribute("src");
			resolve(value);
		};
		video.preload = "metadata";
		video.muted = true;
		video.onloadedmetadata = () =>
			done(
				video.videoWidth && video.videoHeight && Number.isFinite(video.duration)
					? {
							width: video.videoWidth,
							height: video.videoHeight,
							duration: video.duration,
						}
					: null,
			);
		video.onerror = () => done(null);
		video.src = url;
	});
}

/** Gameplay recordings a video model can describe. */
export const DESCRIBABLE_VIDEO = /^video\/(mp4|webm)$/;
