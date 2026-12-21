import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Node build (Railway): `cloudflare:workers` and `@cloudflare/containers`
// resolve to the stand-ins in platform/, which run D1 on SQLite, R2 on S3,
// Images on sharp and the render runners in-process.
const platform = (file: string) =>
	fileURLToPath(new URL(`./platform/${file}`, import.meta.url));

// The deployed version, shown bottom right (src/components/version-badge.tsx).
// Railway passes RAILWAY_GIT_COMMIT_SHA to the Docker build.
const buildSha =
	process.env.RAILWAY_GIT_COMMIT_SHA ?? process.env.BUILD_SHA ?? "";

const config = defineConfig({
	define: {
		__BUILD_SHA__: JSON.stringify(buildSha),
		__BUILD_TIME__: JSON.stringify(new Date().toISOString()),
	},
	resolve: {
		tsconfigPaths: true,
		alias: {
			"cloudflare:workers": platform("base.ts"),
			"@cloudflare/containers": platform("containers.ts"),
		},
	},
	ssr: {
		external: ["sharp", "@aws-sdk/client-s3"],
	},
	plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
});

export default config;
