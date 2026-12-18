import type { CSSProperties } from "react";
import { Img, interpolate, random } from "remotion";
import { box } from "./layout";
import type { Rect, RenderImage } from "./types";

/**
 * Light effects shared by the sections: golden rays, a warm bloom, sparkles,
 * a coin burst and a glare sweep. All are deterministic per frame so renders
 * split across workers stay identical.
 */

/** Two counter-rotating ray layers over a warm bloom, centred on `rect`. */
export function GoldRays({
	rect,
	frame,
	intensity = 1,
}: {
	rect: Rect;
	frame: number;
	intensity?: number;
}) {
	const size = Math.max(rect[2], rect[3]) * 1.5;
	const cx = rect[0] + rect[2] / 2;
	const cy = rect[1] + rect[3] / 2;
	const pulse = 0.85 + 0.15 * Math.sin(frame / 6);
	const layer = (
		alpha: number,
		width: number,
		gap: number,
		turn: number,
	): CSSProperties => ({
		position: "absolute",
		left: cx - size / 2,
		top: cy - size / 2,
		width: size,
		height: size,
		borderRadius: "50%",
		background: `repeating-conic-gradient(from 0deg, rgba(255,214,90,${alpha}) 0deg ${width}deg, transparent ${width}deg ${gap}deg)`,
		maskImage: "radial-gradient(circle, black 8%, transparent 62%)",
		WebkitMaskImage: "radial-gradient(circle, black 8%, transparent 62%)",
		transform: `rotate(${turn}deg)`,
		mixBlendMode: "screen",
	});
	return (
		<div style={{ position: "absolute", inset: 0, opacity: intensity }}>
			<div
				style={{
					position: "absolute",
					left: cx - size * 0.3,
					top: cy - size * 0.3,
					width: size * 0.6,
					height: size * 0.6,
					borderRadius: "50%",
					background: `radial-gradient(circle, rgba(255,246,200,${0.9 * pulse}) 0%, rgba(255,205,70,${0.6 * pulse}) 18%, rgba(255,160,20,0.22) 38%, transparent 60%)`,
					mixBlendMode: "screen",
				}}
			/>
			<div style={layer(0.6, 6, 20, frame * 0.5)} />
			<div style={layer(0.35, 3, 13, -frame * 0.3 + 7)} />
		</div>
	);
}

/** Four-point star glints that twinkle at seeded positions inside `rect`. */
export function Sparkles({
	rect,
	frame,
	count = 10,
	seed = "s",
	size = 40,
}: {
	rect: Rect;
	frame: number;
	count?: number;
	seed?: string;
	size?: number;
}) {
	return (
		<>
			{Array.from({ length: count }, (_, i) => {
				const period = 24 + Math.floor(random(`${seed}p${i}`) * 20);
				const phase =
					((frame + random(`${seed}o${i}`) * period) % period) / period;
				const life = Math.sin(phase * Math.PI);
				const s = size * (0.5 + random(`${seed}s${i}`)) * life;
				const x = rect[0] + random(`${seed}x${i}`) * rect[2];
				const y = rect[1] + random(`${seed}y${i}`) * rect[3];
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: sparkles are positional.
						key={i}
						style={{
							position: "absolute",
							left: x - s / 2,
							top: y - s / 2,
							width: s,
							height: s,
							background:
								"radial-gradient(circle, #fff 0%, #fff6c8 18%, transparent 55%)",
							clipPath:
								"polygon(50% 0, 58% 42%, 100% 50%, 58% 58%, 50% 100%, 42% 58%, 0 50%, 42% 42%)",
							transform: `rotate(${frame * 2}deg)`,
							mixBlendMode: "screen",
						}}
					/>
				);
			})}
		</>
	);
}

/**
 * Gold coins thrown out from the centre of `rect`, falling under gravity;
 * with `gems`, light-blue gems instead, for markets that forbid money.
 */
export function CoinBurst({
	rect,
	frame,
	count = 28,
	seed = "c",
	gems = false,
}: {
	rect: Rect;
	frame: number;
	count?: number;
	seed?: string;
	gems?: boolean;
}) {
	if (frame < 0) return null;
	const cx = rect[0] + rect[2] / 2;
	const cy = rect[1] + rect[3] / 2;
	const unit = Math.min(rect[2], rect[3]);
	return (
		<>
			{Array.from({ length: count }, (_, i) => {
				const angle = random(`${seed}a${i}`) * Math.PI * 2;
				const speed = unit * (0.02 + random(`${seed}v${i}`) * 0.03);
				const t = frame;
				const x = cx + Math.cos(angle) * speed * t;
				const y = cy + Math.sin(angle) * speed * t + 0.0009 * unit * t * t;
				const d = unit * (0.05 + random(`${seed}d${i}`) * 0.05);
				const spin = Math.abs(Math.cos(t / 3 + i));
				const fade = interpolate(t, [30, 50], [1, 0], {
					extrapolateLeft: "clamp",
					extrapolateRight: "clamp",
				});
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: coins are positional.
						key={i}
						style={{
							position: "absolute",
							left: x - d / 2,
							top: y - d / 2,
							width: d * Math.max(0.15, spin),
							height: d,
							...(gems
								? {
										borderRadius: "18%",
										transform: "rotate(45deg)",
										background:
											"linear-gradient(135deg, #ffffff 0%, #b8f0ff 35%, #5cc8ff 70%, #2a6fdb 100%)",
										boxShadow: "0 0 12px rgba(140,220,255,0.85)",
									}
								: {
										borderRadius: "50%",
										background:
											"radial-gradient(circle at 35% 30%, #fffbe0 0%, #ffd54a 30%, #e09a12 70%, #8a5300 100%)",
										boxShadow: "0 0 12px rgba(255,200,60,0.8)",
									}),
							opacity: fade,
						}}
					/>
				);
			})}
		</>
	);
}

/**
 * A diagonal highlight that sweeps once across `children` between `from` and
 * `to` (frames), clipped to the shape given by `mask` (a CSS mask, such as a
 * logo URL) or to the box.
 */
export function GlareSweep({
	rect,
	frame,
	from,
	to,
	mask,
	style,
}: {
	rect: Rect;
	frame: number;
	from: number;
	to: number;
	mask?: string;
	style?: CSSProperties;
}) {
	const p = interpolate(frame, [from, to], [-0.6, 1.6], {
		extrapolateLeft: "clamp",
		extrapolateRight: "clamp",
	});
	if (p <= -0.6 || p >= 1.6) return null;
	const maskStyle: CSSProperties = mask
		? {
				maskImage: mask,
				WebkitMaskImage: mask,
				maskSize: "100% 100%",
				WebkitMaskSize: "100% 100%",
			}
		: {};
	return (
		<div
			style={{
				...box(rect),
				...maskStyle,
				background: `linear-gradient(115deg, transparent ${(p - 0.25) * 100}%, rgba(255,255,255,0.95) ${p * 100}%, transparent ${(p + 0.25) * 100}%)`,
				mixBlendMode: "overlay",
				...style,
			}}
		/>
	);
}

/** Out of both sides, clear of the logo above and the copy below. */
export const SIDE_ARCS: [number, number][] = [
	[-0.55, 0.55],
	[Math.PI - 0.55, Math.PI + 0.55],
];
/** Out of the left, top and bottom, clear of a copy column on the right. */
export const LEFT_ARCS: [number, number][] = [[Math.PI * 0.55, Math.PI * 1.45]];

/**
 * The game's own symbols thrown out of the reels when the win lands: each
 * flies from the middle of `rect` out along one of `arcs` to the frame's edge,
 * ending half
 * outside the frame, then floats and fades. `frame` counts from the landing.
 */
export function SymbolBurst({
	rect,
	frame,
	symbols,
	glow,
	arcs = SIDE_ARCS,
	count = 6,
	seed = "sym",
}: {
	rect: Rect;
	frame: number;
	symbols: RenderImage[];
	glow: string;
	/** Directions to throw in, as [from, to] radians (0 is right, π/2 down). */
	arcs?: [number, number][];
	count?: number;
	seed?: string;
}) {
	if (frame < 0 || symbols.length === 0) return null;
	const cx = rect[0] + rect[2] / 2;
	const cy = rect[1] + rect[3] / 2;
	const unit = Math.min(rect[2], rect[3]);
	const fade = interpolate(frame, [48, 66], [1, 0], {
		extrapolateLeft: "clamp",
		extrapolateRight: "clamp",
	});
	if (fade <= 0) return null;
	return (
		<>
			{Array.from({ length: count }, (_, i) => {
				const image = symbols[i % symbols.length];
				const [tx, ty, tw, th] = image.trim ?? [
					0,
					0,
					image.width,
					image.height,
				];
				if (!tw || !th) return null;
				const delay = Math.floor(random(`${seed}w${i}`) * 6);
				const t = frame - delay;
				if (t < 0) return null;
				// Round-robin over the arcs, spread evenly within each.
				const arc = arcs[i % arcs.length];
				const slots = Math.ceil(count / arcs.length);
				const slot = Math.floor(i / arcs.length);
				const along = slots > 1 ? slot / (slots - 1) : 0.5;
				const angle =
					arc[0] +
					(arc[1] - arc[0]) * along +
					(random(`${seed}a${i}`) - 0.5) * 0.15;
				const dx = Math.cos(angle);
				const dy = Math.sin(angle);
				// Distance from the centre to the frame's edge along the angle.
				const edge = Math.min(
					Math.abs(rect[2] / 2 / (dx || 1e-6)),
					Math.abs(rect[3] / 2 / (dy || 1e-6)),
				);
				const out = interpolate(t, [0, 14], [0, 1], {
					extrapolateLeft: "clamp",
					extrapolateRight: "clamp",
					easing: (x) => 1 - (1 - x) ** 3,
				});
				const drift = Math.max(0, t - 14) * unit * 0.0016;
				const dist = edge * (0.15 + out * 0.95) + drift;
				const bob = Math.sin(t / 7 + i) * unit * 0.008;
				const size =
					unit * (0.24 + random(`${seed}s${i}`) * 0.08) * (0.35 + out * 0.65);
				const fit = size / Math.max(tw, th);
				const w = tw * fit;
				const h = th * fit;
				const x = cx + dx * dist - w / 2;
				const y = cy + dy * dist - h / 2 + bob;
				const spin =
					(random(`${seed}r${i}`) - 0.5) * 30 * (1 - out) +
					Math.sin(t / 9 + i) * 6;
				const flash = interpolate(t, [0, 4, 12], [1.8, 1.5, 1], {
					extrapolateLeft: "clamp",
					extrapolateRight: "clamp",
				});
				return (
					<div
						// biome-ignore lint/suspicious/noArrayIndexKey: symbols are positional.
						key={i}
						style={{
							position: "absolute",
							left: x,
							top: y,
							width: w,
							height: h,
							overflow: "hidden",
							opacity: fade,
							transform: `rotate(${spin}deg)`,
							filter: `brightness(${flash}) drop-shadow(0 0 ${unit * 0.03}px ${glow}) drop-shadow(0 ${unit * 0.015}px ${unit * 0.02}px rgba(0,0,0,0.55)) blur(${(1 - out) * 3}px)`,
						}}
					>
						<Img
							src={image.url}
							style={{
								position: "absolute",
								left: -tx * fit,
								top: -ty * fit,
								width: image.width * fit,
								height: image.height * fit,
								maxWidth: "none",
							}}
						/>
					</div>
				);
			})}
		</>
	);
}

/**
 * A glowing rim around the reels: a slowly turning gradient in the game's
 * win colours that breathes, and flares when `flare` (0 to 1) rises.
 */
export function ReelFrame({
	rect,
	frame,
	colors,
	glow,
	flare = 0,
	style,
}: {
	rect: Rect;
	frame: number;
	colors: readonly string[];
	glow: string;
	flare?: number;
	style?: CSSProperties;
}) {
	const unit = Math.min(rect[2], rect[3]);
	const rim = Math.max(4, unit * 0.012);
	const breath = 0.5 + 0.5 * Math.sin(frame / 9);
	const ring = [...colors, ...[...colors].reverse().slice(1)].join(", ");
	return (
		<div
			style={{
				position: "absolute",
				left: rect[0] - rim,
				top: rect[1] - rim,
				width: rect[2] + rim * 2,
				height: rect[3] + rim * 2,
				borderRadius: 6 + rim,
				background: `conic-gradient(from ${frame * 3}deg, ${ring})`,
				boxShadow: `0 0 ${unit * (0.03 + breath * 0.02 + flare * 0.06)}px ${glow}, 0 0 ${unit * (0.01 + flare * 0.03)}px #ffffff${Math.round(
					(0.25 + flare * 0.5) * 255,
				)
					.toString(16)
					.padStart(2, "0")}`,
				filter: `brightness(${1 + breath * 0.15 + flare * 0.5})`,
				...style,
			}}
		/>
	);
}
