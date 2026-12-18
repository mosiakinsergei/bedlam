export interface ProbedSource {
	codec: string | null;
	alpha: boolean;
	seconds: number | null;
}
export function ffmpegArgs(
	input: string,
	output: string,
	threads: number,
): string[];
export function aeArgs(
	input: string,
	output: string,
	threads: number,
	source: Pick<ProbedSource, "codec" | "alpha">,
): string[];
export function probedSource(json: unknown): ProbedSource;
