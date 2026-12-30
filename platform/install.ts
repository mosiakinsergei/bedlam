/**
 * Node start-up for Bedlam outside Cloudflare: fills the `cloudflare:workers`
 * env with the bindings (SQLite for D1, S3 for R2, sharp for Images, the
 * render runners in this process talking to render servers over HTTP) and
 * starts the render Worker's one-minute cron.
 */
import "./polyfills";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { env, executionContext } from "./base";
import type { ContainerPool } from "./containers";
import { NodeD1Database } from "./d1";
import { DurableNamespace, ensureDurableTables } from "./durable";
import { NodeImagesBinding } from "./images";
import { NodeR2Bucket } from "./r2";
import { PreviewRunner } from "../render/src/previews";
import { Renderer, RenderRunner } from "../render/src/index";
import { maybeRunDriveDedupe } from "#/server/storage/drive-dedupe.server";

const g = globalThis as { __bedlamInstalled?: boolean };

function list(value: string | undefined) {
	return (value ?? "")
		.split(",")
		.map((s) => s.trim().replace(/\/+$/, ""))
		.filter(Boolean);
}

if (!g.__bedlamInstalled) {
	g.__bedlamInstalled = true;
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;

	const dbPath = process.env.DATABASE_PATH ?? "/data/bedlam.sqlite";
	mkdirSync(dirname(dbPath), { recursive: true });
	const DB = new NodeD1Database(dbPath);
	ensureDurableTables(DB);

	const MEDIA = new NodeR2Bucket({
		endpoint: process.env.S3_ENDPOINT ?? "",
		region: process.env.S3_REGION ?? "auto",
		bucket: process.env.S3_BUCKET ?? "",
		accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
		secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
		forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
	});

	const renderUrls = list(process.env.RENDER_SERVER_URLS);
	const previewUrl = list(process.env.PREVIEW_SERVER_URL)[0] ?? null;
	const RENDER_CONTAINER: ContainerPool = {
		label: "render",
		resolve(name) {
			if (!renderUrls.length) return null;
			const m = /^renderer-(\d+)$/.exec(name);
			const i = m ? Number(m[1]) : 0;
			return renderUrls[i % renderUrls.length] ?? null;
		},
	};
	const PREVIEW_CONTAINER: ContainerPool = {
		label: "preview",
		resolve: () => previewUrl,
	};

	const renderEnv: Record<string, unknown> = {
		DB,
		MEDIA,
		RENDER_CONTAINER,
		PREVIEW_CONTAINER,
	};
	const RENDER_RUNNER = new DurableNamespace("RenderRunner", RenderRunner as never, renderEnv as never, DB);
	const PREVIEW_RUNNER = new DurableNamespace("PreviewRunner", PreviewRunner as never, renderEnv as never, DB);
	renderEnv.RENDER_RUNNER = RENDER_RUNNER;
	renderEnv.PREVIEW_RUNNER = PREVIEW_RUNNER;
	const renderer = new Renderer(executionContext as never, renderEnv as never);

	Object.assign(env, {
		DB,
		MEDIA,
		IMAGES: new NodeImagesBinding(),
		...(renderUrls.length ? { RENDERER: renderer } : {}),
	});

	// One-off cleanup of the Slot Gameplays import (drive-dedupe.server.ts).
	setTimeout(() => maybeRunDriveDedupe(DB as never, MEDIA as never, dbPath), 20_000);

	if (renderUrls.length && process.env.DISABLE_CRON !== "true") {
		RENDER_RUNNER.restore();
		PREVIEW_RUNNER.restore();
		const tick = () =>
			renderer.scheduled().catch((error: unknown) => console.error("render cron failed", error));
		setTimeout(tick, 15_000);
		setInterval(tick, 60_000);
	}
	console.log(
		`bedlam node runtime: db ${dbPath}, bucket ${process.env.S3_BUCKET ?? "-"}, ${renderUrls.length} render server(s), preview ${previewUrl ? "on" : "off"}`,
	);
}
