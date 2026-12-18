import {
	BatteryFull,
	Bookmark,
	Camera,
	ChevronDown,
	ChevronRight,
	ChevronUp,
	Clapperboard,
	Heart,
	House,
	MessageCircle,
	MoreHorizontal,
	Music2,
	Plus,
	Repeat2,
	Search,
	Send,
	SignalHigh,
	Wifi,
	X,
} from "lucide-react";
import type { ReactNode } from "react";
import type { CheckFormat } from "./formats";

// The phone is drawn in iPhone points (390 × 844 screen) and scaled as a whole.
const SCREEN_W = 390;
const SCREEN_H = 844;
const BEZEL = 12;
export const PHONE_W = SCREEN_W + BEZEL * 2;
export const PHONE_H = SCREEN_H + BEZEL * 2;

const STATUS_H = 54;
const TAB_BAR_H = 83;
const FEED_HEADER_H = 44;
const POST_HEADER_H = 54;

type Media = { url: string; kind: "image" | "video" };

export function InstagramPhone({
	format,
	media,
	showZones,
	showUi,
	scale,
}: {
	format: CheckFormat;
	media: Media;
	showZones: boolean;
	showUi: boolean;
	scale: number;
}) {
	const paid = format.channel === "psmm";
	const feed = format.surface === "feed";
	const reels = format.surface === "reels";
	// Reels on current iPhones fill the screen edge to edge from the very top
	// (behind the status bar and the island) down to the tab bar, scaled to
	// fill that height, so a 9:16 ad is zoomed about 10% and loses ~20 pt each
	// side (measured from an iPhone screenshot, 2026-11-19). Stories and feed
	// posts fit the screen width.
	const mediaH = reels
		? SCREEN_H - TAB_BAR_H
		: format.height * (SCREEN_W / format.width);
	const mediaW = reels ? mediaH * (format.width / format.height) : SCREEN_W;
	const mediaLeft = (SCREEN_W - mediaW) / 2;
	const mediaTop = feed
		? STATUS_H + FEED_HEADER_H + POST_HEADER_H
		: reels
			? 0
			: STATUS_H;

	return (
		<div
			className="shrink-0"
			style={{ width: PHONE_W * scale, height: PHONE_H * scale }}
		>
			<div
				className="origin-top-left rounded-[64px] bg-neutral-900 shadow-lg ring-1 ring-neutral-700"
				style={{
					width: PHONE_W,
					height: PHONE_H,
					padding: BEZEL,
					transform: `scale(${scale})`,
				}}
			>
				<div
					className={`relative size-full overflow-hidden rounded-[52px] font-[system-ui,-apple-system,sans-serif] ${feed ? "bg-white text-neutral-950" : "bg-black text-white"}`}
				>
					<div
						className="absolute overflow-hidden bg-black"
						style={{
							top: mediaTop,
							left: mediaLeft,
							width: mediaW,
							height: mediaH,
						}}
					>
						{media.kind === "video" ? (
							<video
								src={media.url}
								className="size-full object-contain"
								autoPlay
								muted
								loop
								playsInline
							/>
						) : (
							<img
								src={media.url}
								alt=""
								className="size-full object-contain"
							/>
						)}
						{showZones && <ZoneOverlay format={format} />}
					</div>

					{showUi && format.surface === "stories" && (
						<StoriesUi top={mediaTop} height={mediaH} paid={paid} />
					)}
					{showUi && format.surface === "reels" && (
						<ReelsUi bottom={mediaTop + mediaH} paid={paid} />
					)}
					{showUi && feed && (
						<FeedUi top={mediaTop} height={mediaH} paid={paid} />
					)}

					<StatusBar dark={feed} />
					<div className="absolute top-[11px] left-1/2 h-[37px] w-[125px] -translate-x-1/2 rounded-full bg-black" />
					<div
						className={`absolute bottom-2 left-1/2 h-[5px] w-[134px] -translate-x-1/2 rounded-full ${feed ? "bg-neutral-950" : "bg-white"}`}
					/>
				</div>
			</div>
		</div>
	);
}

function ZoneOverlay({ format }: { format: CheckFormat }) {
	const { width: w, height: h } = format;
	const outer = `M0 0H${w}V${h}H0Z`;
	const safe = format.safe
		.map((poly) => `M${poly.map(([x, y]) => `${x} ${y}`).join("L")}Z`)
		.join("");
	return (
		<svg
			viewBox={`0 0 ${w} ${h}`}
			preserveAspectRatio="none"
			className="pointer-events-none absolute inset-0 size-full"
			aria-hidden="true"
		>
			<path d={outer + safe} fillRule="evenodd" fill="rgb(68 147 89 / 0.5)" />
			<path
				d={safe}
				fill="none"
				stroke="rgb(68 147 89)"
				strokeWidth={4}
				vectorEffect="non-scaling-stroke"
			/>
			{format.disclaimer && (
				<rect
					x={format.disclaimer[0]}
					y={format.disclaimer[1]}
					width={format.disclaimer[2]}
					height={format.disclaimer[3]}
					fill="rgb(160 40 45 / 0.6)"
				/>
			)}
		</svg>
	);
}

function StatusBar({ dark }: { dark: boolean }) {
	return (
		<div
			className={`absolute inset-x-0 top-0 flex h-[54px] items-center justify-between px-[34px] pt-[6px] text-[17px] font-semibold ${dark ? "text-neutral-950" : "text-white"}`}
		>
			<span>9:41</span>
			<span className="flex items-center gap-[5px]">
				<SignalHigh className="size-[18px]" strokeWidth={2.5} />
				<Wifi className="size-[17px]" strokeWidth={2.5} />
				<BatteryFull className="size-[26px]" strokeWidth={1.75} />
			</span>
		</div>
	);
}

function Avatar({ size, ring = false }: { size: number; ring?: boolean }) {
	return (
		<span
			className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 via-rose-500 to-fuchsia-600 ${ring ? "p-[2px]" : ""}`}
			style={{ width: size, height: size }}
		>
			<span className="size-full rounded-full border-2 border-black bg-neutral-500" />
		</span>
	);
}

const shadow = "[text-shadow:0_1px_3px_rgb(0_0_0/0.45)]";

function Abs({
	children,
	className = "",
	style,
}: {
	children: ReactNode;
	className?: string;
	style: React.CSSProperties;
}) {
	return (
		<div className={`absolute ${className}`} style={style}>
			{children}
		</div>
	);
}

function StoriesUi({
	top,
	height,
	paid,
}: {
	top: number;
	height: number;
	paid: boolean;
}) {
	return (
		<>
			<Abs
				className="flex gap-[3px]"
				style={{ top: top + 8, left: 8, right: 8 }}
			>
				<span className="h-[2px] flex-1 rounded-full bg-white" />
				<span className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/40">
					<span className="block h-full w-1/2 bg-white" />
				</span>
				<span className="h-[2px] flex-1 rounded-full bg-white/40" />
			</Abs>
			<Abs
				className={`flex items-center gap-[8px] ${shadow}`}
				style={{ top: top + 18, left: 12, right: 12 }}
			>
				<Avatar size={32} />
				<span className="flex min-w-0 flex-1 flex-col leading-tight">
					<span className="text-[13px] font-semibold">
						brandname{" "}
						{!paid && <span className="font-normal text-white/75">5h</span>}
					</span>
					{paid && <span className="text-[11px]">Sponsored</span>}
				</span>
				<MoreHorizontal className="size-[24px]" />
				<X className="size-[26px]" />
			</Abs>
			{paid && (
				<Abs
					className={`flex flex-col items-center gap-[2px] ${shadow}`}
					style={{ top: top + height - 124, left: 0, right: 0 }}
				>
					<ChevronUp className="size-[20px]" strokeWidth={2.5} />
					<span className="rounded-full bg-white px-[18px] py-[8px] text-[14px] font-semibold text-neutral-950 [text-shadow:none]">
						Learn more
					</span>
				</Abs>
			)}
			<Abs
				className="flex items-center gap-[14px]"
				style={{ top: top + height + 8, left: 12, right: 14 }}
			>
				<span className="flex h-[44px] flex-1 items-center rounded-full border border-white/60 px-[16px] text-[15px] text-white/85">
					Send message
				</span>
				<Heart className="size-[26px]" />
				<Send className="size-[25px]" />
			</Abs>
		</>
	);
}

function ReelsUi({ bottom, paid }: { bottom: number; paid: boolean }) {
	const actions: [ReactNode, string][] = [
		[<Heart key="h" className="size-[27px]" />, "12.4K"],
		[<MessageCircle key="c" className="size-[27px] -scale-x-100" />, "214"],
		[<Repeat2 key="r" className="size-[27px]" />, "88"],
		[<Send key="s" className="size-[26px]" />, "1,302"],
	];
	return (
		<>
			{/* Instagram darkens the top under the status bar and the bottom
			    under the caption so white text stays legible. */}
			<div className="pointer-events-none absolute inset-x-0 top-0 h-[120px] bg-gradient-to-b from-black/45 to-transparent" />
			<div
				className="pointer-events-none absolute inset-x-0 h-[220px] bg-gradient-to-t from-black/50 to-transparent"
				style={{ top: bottom - 220 }}
			/>
			<Abs
				className={`flex items-center justify-between ${shadow}`}
				style={{ top: STATUS_H + 6, left: 16, right: 16 }}
			>
				<span className="flex items-center gap-[2px] text-[22px] font-bold">
					Reels <ChevronDown className="size-[20px]" strokeWidth={2.5} />
				</span>
				<Camera className="size-[26px]" />
			</Abs>

			<Abs
				className={`flex w-[44px] flex-col items-center gap-[14px] ${shadow}`}
				style={{ bottom: SCREEN_H - bottom + 14, right: 6 }}
			>
				{actions.map(([icon, count]) => (
					<span key={count} className="flex flex-col items-center gap-[3px]">
						{icon}
						<span className="text-[12px] font-medium">{count}</span>
					</span>
				))}
				<MoreHorizontal className="size-[24px]" />
				<span className="size-[28px] rounded-[7px] border-2 border-white bg-neutral-600" />
			</Abs>

			<Abs
				className={`flex flex-col gap-[8px] ${shadow}`}
				style={{ bottom: SCREEN_H - bottom + 14, left: 12, right: 64 }}
			>
				<span className="flex items-center gap-[8px]">
					<Avatar size={30} />
					<span className="flex flex-col leading-tight">
						<span className="text-[14px] font-semibold">brandname</span>
						{paid && <span className="text-[12px]">Sponsored</span>}
					</span>
					<span className="rounded-[8px] border border-white/80 px-[10px] py-[3px] text-[13px] font-semibold">
						Follow
					</span>
				</span>
				<span className="truncate text-[14px]">
					Spin the reels and land the bonus today…{" "}
					<span className="text-white/70">more</span>
				</span>
				<span className="flex items-center gap-[6px] text-[13px]">
					<Music2 className="size-[13px]" />
					brandname · Original audio
				</span>
				{paid && (
					<span className="mt-[2px] flex h-[38px] items-center justify-between rounded-[8px] bg-white/25 px-[12px] text-[14px] font-semibold backdrop-blur-sm">
						Learn more <ChevronRight className="size-[18px]" />
					</span>
				)}
			</Abs>

			<TabBar dark />
		</>
	);
}

function FeedUi({
	top,
	height,
	paid,
}: {
	top: number;
	height: number;
	paid: boolean;
}) {
	const below = top + height;
	return (
		<>
			<Abs
				className="flex h-[44px] items-center justify-between px-[14px]"
				style={{ top: STATUS_H, left: 0, right: 0 }}
			>
				<Plus className="size-[26px]" />
				<span className="font-[Georgia,serif] text-[26px] font-semibold italic tracking-tight">
					Instagram
				</span>
				<Heart className="size-[26px]" />
			</Abs>
			<Abs
				className="flex items-center gap-[10px] px-[12px]"
				style={{
					top: STATUS_H + FEED_HEADER_H,
					height: POST_HEADER_H,
					left: 0,
					right: 0,
				}}
			>
				<Avatar size={34} ring />
				<span className="flex flex-1 flex-col leading-tight">
					<span className="text-[13px] font-semibold">brandname</span>
					<span className="text-[11px]">
						{paid ? "Sponsored" : "Original audio"}
					</span>
				</span>
				<MoreHorizontal className="size-[20px]" />
			</Abs>
			<Abs className="flex flex-col" style={{ top: below, left: 0, right: 0 }}>
				{paid && (
					<span className="flex h-[44px] items-center justify-between border-b border-neutral-200 bg-neutral-100 px-[14px] text-[14px] font-semibold">
						Learn more <ChevronRight className="size-[18px]" />
					</span>
				)}
				<span className="flex h-[46px] items-center gap-[16px] px-[14px]">
					<Heart className="size-[25px]" />
					<MessageCircle className="size-[25px] -scale-x-100" />
					<Repeat2 className="size-[25px]" />
					<Send className="size-[24px]" />
					<Bookmark className="ml-auto size-[24px]" />
				</span>
				<span className="px-[14px] text-[13px] font-semibold">1,204 likes</span>
				<span className="px-[14px] pt-[4px] text-[13px]">
					<span className="font-semibold">brandname</span> Spin the reels and
					land the bonus today…
				</span>
			</Abs>
			<TabBar dark={false} />
		</>
	);
}

function TabBar({ dark }: { dark: boolean }) {
	return (
		<div
			className={`absolute inset-x-0 bottom-0 flex items-start justify-around px-[12px] pt-[12px] ${dark ? "bg-black text-white" : "border-t border-neutral-200 bg-white text-neutral-950"}`}
			style={{ height: TAB_BAR_H }}
		>
			<House className="size-[26px]" />
			<Clapperboard className="size-[26px]" />
			<Send className="size-[25px]" />
			<Search className="size-[26px]" />
			<span className="size-[27px] rounded-full bg-neutral-400" />
		</div>
	);
}
