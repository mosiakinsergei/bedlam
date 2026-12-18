// Bundles the Remotion templates once, at image build time.
import { bundle } from "@remotion/bundler";

const out = await bundle({
	entryPoint: "/app/src/render/index.ts",
	outDir: "/app/bundle",
});
console.log(`bundled to ${out}`);
