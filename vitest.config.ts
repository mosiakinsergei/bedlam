import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run in Node against pure modules and a D1-compatible SQLite adapter.
// The Cloudflare/Start Vite plugins are intentionally not loaded here.
// Component tests are `.test.tsx` files that start with
// `// @vitest-environment jsdom` and import `test/dom-setup`.
export default defineConfig({
	resolve: {
		alias: { "#": fileURLToPath(new URL("./src", import.meta.url)) },
	},
	test: {
		include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.ts"],
		environment: "node",
	},
});
