import { Thumbnail } from "@remotion/player";
import { createRoot } from "react-dom/client";
import { AbsoluteFill } from "remotion";
import { layoutOf } from "#/render/layout";
import { Offer } from "#/render/offer";
import { OFFER_STYLE_TAGS, styleFor } from "#/render/parts";
import type { FormatId, Rect, RenderProps, StyleRole } from "#/render/types";
import type { MeasuredOffer } from "./describe";
import type { Vec2 } from "./types";

/**
 * Where Bedlam sets each line of the welcome offer, read off the template's
 * own Offer component drawn offscreen at the format's size: every layout
 * (side, inline, rotated, first-line, plaque...) comes out as Bedlam draws
 * it, rather than as a simplified stack. Browser only; needs the brand's
 * fonts loaded.
 */
const ROLES: StyleRole[] = ["subline", "cta", "headline", "offer"];
const WAIT_MS = 5000;

function Frame({ p }: { p: RenderProps }) {
	const offer = p.offer;
	if (!offer) return null;
	return (
		<AbsoluteFill data-offer-root="">
			<Offer
				props={p}
				offer={offer.text}
				layout={offer.layout}
				icon={offer.icon ?? null}
				rect={layoutOf(p).headline}
				shade={0}
			/>
		</AbsoluteFill>
	);
}

export async function measureOffers(
	specs: Partial<Record<FormatId, RenderProps>>,
): Promise<Partial<Record<FormatId, MeasuredOffer>>> {
	const out: Partial<Record<FormatId, MeasuredOffer>> = {};
	for (const [id, p] of Object.entries(specs) as [FormatId, RenderProps][]) {
		if (!p.offer) continue;
		try {
			const found = await measureOne(p);
			if (found) out[id] = found;
		} catch {
			// Left to the simplified arrangement.
		}
	}
	return out;
}

async function measureOne(p: RenderProps): Promise<MeasuredOffer | null> {
	const { width: W, height: H } = p.format;
	// Later roles win where two share one style object.
	for (const role of ROLES) OFFER_STYLE_TAGS.set(styleFor(p, role), role);
	const host = document.createElement("div");
	Object.assign(host.style, {
		position: "fixed",
		left: "-100000px",
		top: "0",
		width: `${W}px`,
		height: `${H}px`,
		pointerEvents: "none",
	});
	host.setAttribute("aria-hidden", "true");
	document.body.appendChild(host);
	const root = createRoot(host);
	try {
		root.render(
			<Thumbnail
				component={Frame}
				inputProps={{ p }}
				compositionWidth={W}
				compositionHeight={H}
				frameToDisplay={0}
				durationInFrames={1}
				fps={30}
				style={{ width: W, height: H }}
			/>,
		);
		const started = Date.now();
		let frame: Element | null = null;
		while (Date.now() - started < WAIT_MS) {
			await new Promise((r) => requestAnimationFrame(() => r(null)));
			frame = host.querySelector("[data-offer-root]");
			if (frame?.querySelector("[data-offer-style]")) break;
		}
		if (!frame?.querySelector("[data-offer-style]")) return null;
		const images = [...frame.querySelectorAll("img")];
		await Promise.all(images.map((img) => img.decode().catch(() => null)));
		await new Promise((r) => requestAnimationFrame(() => r(null)));

		const base = frame.getBoundingClientRect();
		const k = base.width / W || 1;
		const rel = (r: DOMRect): Rect => [
			(r.left - base.left) / k,
			(r.top - base.top) / k,
			r.width / k,
			r.height / k,
		];
		const texts: MeasuredOffer["texts"] = [];
		for (const el of frame.querySelectorAll<HTMLElement>(
			"[data-offer-style]",
		)) {
			// An image font's line carries its text beside the pictures.
			const text =
				el.querySelector("[data-text]")?.getAttribute("data-text") ??
				el.textContent ??
				"";
			if (!text.trim()) continue;
			const cs = getComputedStyle(el);
			const [x, y, w, h] = rel(el.getBoundingClientRect());
			texts.push({
				text,
				role: el.dataset.offerStyle as StyleRole,
				size: Number.parseFloat(cs.fontSize),
				lineHeight:
					Number.parseFloat(cs.lineHeight) || Number.parseFloat(cs.fontSize),
				// The line box's centre (its padding is even on both sides).
				centre: [x + w / 2, y + h / 2] as Vec2,
				rotation: rotationOf(el, frame),
			});
		}
		const icon = p.offer?.icon?.url;
		const icons = icon
			? images
					.filter((img) => img.getAttribute("src") === icon)
					.map((img) => rel(img.getBoundingClientRect()))
			: [];
		return { texts, icons };
	} finally {
		root.unmount();
		host.remove();
		for (const role of ROLES) OFFER_STYLE_TAGS.delete(styleFor(p, role));
	}
}

/** The element's turn on the page (degrees, clockwise), from its and its ancestors' transforms. */
function rotationOf(el: Element, stop: Element) {
	let deg = 0;
	for (let n: Element | null = el; n && n !== stop; n = n.parentElement) {
		const t = getComputedStyle(n).transform;
		const m = /^matrix\(([^,]+),\s*([^,]+)/.exec(t);
		if (m)
			deg +=
				(Math.atan2(Number.parseFloat(m[2]), Number.parseFloat(m[1])) * 180) /
				Math.PI;
	}
	return Math.round(deg * 100) / 100;
}
