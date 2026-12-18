// ffmpeg command lines of the preview container (server.mjs), kept apart
// so the app's tests can check them without starting the server.

/**
 * The preview: VP9 at constant quality (CRF 33, no bitrate cap) and Opus
 * stereo at 128 kb/s, scaled down to fit 1920×1080 (1080×1920 when
 * portrait; never up), at most 60 fps, 8-bit 4:2:0 so every browser that
 * plays WebM plays it. QuickTime rotation is applied. Only the first video
 * and audio streams are kept; metadata, subtitles and timecode tracks go.
 */
export function ffmpegArgs(input, output, threads) {
	const fit =
		"scale=w='if(gte(iw,ih),min(1920,iw),min(1080,iw))'" +
		":h='if(gte(iw,ih),min(1080,ih),min(1920,ih))'" +
		":force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p";
	return [
		"-hide_banner",
		"-nostdin",
		"-y",
		"-i",
		input,
		"-map",
		"0:v:0",
		"-map",
		"0:a:0?",
		"-map_metadata",
		"-1",
		"-sn",
		"-dn",
		"-vf",
		fit,
		"-fpsmax",
		"60",
		"-c:v",
		"libvpx-vp9",
		"-crf",
		"33",
		"-b:v",
		"0",
		"-deadline",
		"good",
		"-cpu-used",
		"4",
		"-row-mt",
		"1",
		"-tile-columns",
		"2",
		"-g",
		"240",
		"-threads",
		String(threads),
		"-c:a",
		"libopus",
		"-b:a",
		"128k",
		"-ac",
		"2",
		"-f",
		"webm",
		"-progress",
		"pipe:1",
		"-nostats",
		output,
	];
}

/**
 * A copy After Effects imports, of a WebM it can't (owner, 2026-10-23: the
 * cut-out slot take came in as a magenta placeholder). With transparency:
 * ProRes 4444 with 8-bit alpha at qscale 8 (2026-10-29: prores_ks's
 * default quality was more than twice the size for no visible gain; the
 * render container's layer clips use the same). ffmpeg's native VP8/VP9 decoders drop the
 * alpha, which WebM keeps in a side channel, so libvpx decodes it. Without
 * transparency: H.264 at near-lossless quality with AAC sound, far smaller
 * than ProRes for long gameplay. Both in a QuickTime MOV, full size, the
 * source's own frame rate.
 *
 * `source` is what ffprobe found: `codec` of the first video stream and
 * whether its `alpha_mode` tag is set.
 */
export function aeArgs(input, output, threads, source) {
	const decoder =
		source.codec === "vp9"
			? ["-c:v", "libvpx-vp9"]
			: source.codec === "vp8"
				? ["-c:v", "libvpx"]
				: [];
	const head = [
		"-hide_banner",
		"-nostdin",
		"-y",
		...(source.alpha ? decoder : []),
		"-i",
		input,
		"-map",
		"0:v:0",
		"-map_metadata",
		"-1",
		"-sn",
		"-dn",
	];
	const encode = source.alpha
		? [
				"-an",
				"-c:v",
				"prores_ks",
				"-profile:v",
				"4444",
				"-pix_fmt",
				"yuva444p10le",
				"-alpha_bits",
				"8",
				"-qscale:v",
				"8",
				"-vendor",
				"apl0",
				"-threads",
				String(threads),
			]
		: [
				"-map",
				"0:a:0?",
				"-vf",
				"scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
				"-c:v",
				"libx264",
				"-crf",
				"16",
				"-preset",
				"medium",
				"-threads",
				String(threads),
				"-c:a",
				"aac",
				"-b:a",
				"192k",
				"-movflags",
				"+faststart",
			];
	return [
		...head,
		...encode,
		"-f",
		"mov",
		"-progress",
		"pipe:1",
		"-nostats",
		output,
	];
}

/** ffprobe's JSON for the first video stream: its codec and alpha flag. */
export function probedSource(json) {
	const stream = json?.streams?.[0] ?? {};
	const tags = stream.tags ?? {};
	const alphaTag = tags.alpha_mode ?? tags.ALPHA_MODE;
	const seconds = Number.parseFloat(json?.format?.duration ?? "");
	return {
		codec: typeof stream.codec_name === "string" ? stream.codec_name : null,
		alpha: alphaTag === "1" || alphaTag === 1,
		seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : null,
	};
}
