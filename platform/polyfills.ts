/** Workers-only globals the app and render runners use. */
const g = globalThis as Record<string, unknown>;

if (!g.FixedLengthStream) {
	g.FixedLengthStream = class FixedLengthStream extends TransformStream<Uint8Array, Uint8Array> {
		constructor(_length: number | bigint) {
			super();
		}
	};
}
