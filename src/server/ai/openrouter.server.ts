/**
 * Minimal OpenRouter chat client for script writing. JSON mode only; the
 * caller validates the reply. The key never leaves the Worker.
 */

import { type ImageInfo, imageInfo } from "./image-info";

export type ChatContent =
	| string
	| (
			| { type: "text"; text: string }
			| { type: "image_url"; image_url: { url: string } }
	  )[];

export interface ChatMessage {
	role: "system" | "user" | "assistant";
	content: ChatContent;
}

export class UpstreamError extends Error {}

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export async function chatJson(
	apiKey: string,
	model: string,
	messages: ChatMessage[],
	fetcher: typeof fetch = fetch,
	/** A strict JSON schema for the reply; plain JSON mode without one. */
	schema?: { name: string; schema: object },
): Promise<{ text: string; model: string }> {
	const response = await fetcher(ENDPOINT, {
		method: "POST",
		headers: {
			authorization: `Bearer ${apiKey}`,
			"content-type": "application/json",
			"x-title": "Games Library ad automation",
		},
		body: JSON.stringify({
			model,
			messages,
			response_format: schema
				? {
						type: "json_schema",
						json_schema: {
							name: schema.name,
							strict: true,
							schema: schema.schema,
						},
					}
				: { type: "json_object" },
		}),
	});
	const body = (await response.json().catch(() => null)) as {
		model?: string;
		choices?: { message?: { content?: string } }[];
		error?: { message?: string };
	} | null;
	if (!response.ok || !body)
		throw new UpstreamError(
			`OpenRouter answered ${response.status}${body?.error?.message ? `: ${body.error.message}` : "."}`,
		);
	const text = body.choices?.[0]?.message?.content;
	if (!text) throw new UpstreamError("OpenRouter returned no text.");
	return { text, model: body.model ?? model };
}

/** Parses a JSON reply, tolerating a fenced code block around it. */
export function parseJsonReply(text: string): unknown {
	const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
	return JSON.parse(fenced ? fenced[1] : text);
}

const IMAGES_ENDPOINT = "https://openrouter.ai/api/v1/images/generations";

/**
 * The size and references in the shape the model takes. OpenAI's models take
 * a pixel `size`, the others an aspect ratio and a resolution tier; every
 * model takes its references as `input_references`. (Until 2026-10-21 a
 * single reference went to OpenAI's models as `image`, which OpenRouter
 * ignores: GPT Image made a new picture instead of editing the one sent.)
 */
export function imageRequestFields(
	model: string,
	size: string,
	reference: string | string[] | null,
) {
	const list = (Array.isArray(reference) ? reference : [reference]).filter(
		(r): r is string => Boolean(r),
	);
	const references = list.map((url) => ({
		type: "image_url",
		image_url: { url },
	}));
	if (model.startsWith("openai/")) {
		return list.length ? { size, input_references: references } : { size };
	}
	return {
		aspect_ratio: aspectRatio(size),
		resolution: "2K",
		...(list.length ? { input_references: references } : {}),
	};
}

/** "1024x1536" → "2:3". */
function aspectRatio(size: string) {
	const [w, h] = size.split("x").map(Number);
	const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
	const d = gcd(w, h);
	return `${w / d}:${h / d}`;
}

/**
 * One image from an OpenRouter image model, optionally starting from one or
 * more reference images (data URLs; the first is the image being made or
 * changed). Returns the bytes with their type and size.
 */
export async function generateImage(
	apiKey: string,
	model: string,
	prompt: string,
	reference: string | string[] | null,
	size: string,
	fetcher: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array } & ImageInfo> {
	const response = await fetcher(IMAGES_ENDPOINT, {
		method: "POST",
		headers: {
			authorization: `Bearer ${apiKey}`,
			"content-type": "application/json",
			"x-title": "Games Library ad automation",
		},
		body: JSON.stringify({
			model,
			prompt,
			n: 1,
			...imageRequestFields(model, size, reference),
		}),
	});
	const body = (await response.json().catch(() => null)) as {
		data?: { b64_json?: string; url?: string }[];
		error?: { message?: string };
	} | null;
	if (!response.ok || !body)
		throw new UpstreamError(
			`OpenRouter image model answered ${response.status}${body?.error?.message ? `: ${body.error.message}` : "."}`,
		);
	const first = body.data?.[0];
	const b64 =
		first?.b64_json ??
		(first?.url?.startsWith("data:") ? first.url.split(",")[1] : undefined);
	if (!b64) throw new UpstreamError("The image model returned no image.");
	const binary = atob(b64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	const info = imageInfo(bytes);
	if (!info)
		throw new UpstreamError("The image model returned an unreadable image.");
	return { bytes, ...info };
}
