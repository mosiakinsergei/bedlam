/**
 * Loudness matching for campaign sound. ElevenLabs's files come back at
 * wildly different levels (a hook effect at -58 dBFS, music at -19), so a
 * mix that trusts them buries some sounds entirely. Every file is asked for
 * as raw PCM (16-bit, little-endian, 44.1 kHz), measured on its active part
 * (a short hit isn't judged by the silence around it), brought to its
 * role's target and kept from clipping by a soft limiter, then stored as WAV.
 */

export const SAMPLE_RATE = 44100;

/** Channels in PCM of a known length: 1 or 2. */
export function channelsOf(bytes: number, seconds: number | null) {
	if (!seconds || seconds <= 0) return 1;
	return bytes / (SAMPLE_RATE * 2 * seconds) > 1.5 ? 2 : 1;
}

const WINDOW_SECONDS = 0.05;
/** Windows this far below the loudest are silence, not part of the sound. */
const GATE_DB = 30;
/** Most a file is raised: past this it is noise, not a quiet sound. */
const MAX_GAIN_DB = 36;
/** The limiter starts bending peaks above this. */
const KNEE = 0.7;

const db = (amplitude: number) => 20 * Math.log10(Math.max(amplitude, 1e-9));
const amplitudeOf = (decibels: number) => 10 ** (decibels / 20);

/** Samples as -1..1, all channels interleaved. */
function samples(pcm: Uint8Array) {
	const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
	const out = new Float32Array(Math.floor(pcm.byteLength / 2));
	for (let i = 0; i < out.length; i++)
		out[i] = view.getInt16(i * 2, true) / 32768;
	return out;
}

/** RMS level of the active part, in dBFS; -Infinity for silence. */
export function activeLevel(x: Float32Array, channels: number) {
	const size = Math.max(1, Math.round(SAMPLE_RATE * WINDOW_SECONDS) * channels);
	const windows: number[] = [];
	for (let start = 0; start < x.length; start += size) {
		let sum = 0;
		const end = Math.min(x.length, start + size);
		for (let i = start; i < end; i++) sum += x[i] * x[i];
		if (end > start) windows.push(sum / (end - start));
	}
	const loudest = Math.max(0, ...windows);
	if (loudest <= 0) return Number.NEGATIVE_INFINITY;
	const floor = loudest * amplitudeOf(-GATE_DB) ** 2;
	const active = windows.filter((w) => w >= floor);
	return db(Math.sqrt(active.reduce((a, b) => a + b, 0) / active.length));
}

/** Peaks above the knee bend smoothly towards 1, never past it. */
function limit(v: number) {
	const a = Math.abs(v);
	if (a <= KNEE) return v;
	const over = (a - KNEE) / (1 - KNEE);
	return Math.sign(v) * (KNEE + (1 - KNEE) * Math.tanh(over));
}

function wav(x: Float32Array, channels: number) {
	const data = x.length * 2;
	const out = new Uint8Array(44 + data);
	const view = new DataView(out.buffer);
	const text = (at: number, s: string) => {
		for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
	};
	text(0, "RIFF");
	view.setUint32(4, 36 + data, true);
	text(8, "WAVE");
	text(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channels, true);
	view.setUint32(24, SAMPLE_RATE, true);
	view.setUint32(28, SAMPLE_RATE * channels * 2, true);
	view.setUint16(32, channels * 2, true);
	view.setUint16(34, 16, true);
	text(36, "data");
	view.setUint32(40, data, true);
	for (let i = 0; i < x.length; i++)
		view.setInt16(
			44 + i * 2,
			Math.round(Math.max(-1, Math.min(1, x[i])) * 32767),
			true,
		);
	return out;
}

/**
 * The PCM brought to `targetDb` (RMS of its active part, dBFS), limited,
 * as a WAV file. `gainDb` is what was applied; `levelDb` what it measured.
 */
export function normalizePcm(
	pcm: Uint8Array,
	channels: number,
	targetDb: number,
) {
	const frame = 2 * channels;
	const whole = pcm.subarray(0, pcm.byteLength - (pcm.byteLength % frame));
	const x = samples(whole);
	const levelDb = activeLevel(x, channels);
	const gainDb = Number.isFinite(levelDb)
		? Math.min(MAX_GAIN_DB, targetDb - levelDb)
		: 0;
	const gain = amplitudeOf(gainDb);
	for (let i = 0; i < x.length; i++) x[i] = limit(x[i] * gain);
	return {
		wav: wav(x, channels),
		gainDb: Math.round(gainDb * 10) / 10,
		levelDb: Number.isFinite(levelDb) ? Math.round(levelDb * 10) / 10 : null,
	};
}
