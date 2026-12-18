import { CheckCircle2, Sparkles } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { ScrollArea, ScrollBar } from "#/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { cn } from "#/lib/utils";

export interface HeroChoice {
	assetId: string;
	subject: string;
	previewUrl: string;
}

/** "big-bass-fisherman" as "Big bass fisherman". */
export function heroName(subject: string) {
	const words = subject.replaceAll("-", " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The empty choice's value in the row ("Let the AI choose"). */
const NONE = "none";

/**
 * The game's characters as pictures, to pick the one that leads the ad.
 * Shows only the pick (or the AI's choice) until "Change" opens the
 * candidates in one row that scrolls sideways: swipe, scroll, or move with
 * the arrow keys and pick with Enter or Space. Picking closes it again.
 * `value` is the person's pick; `aiPick` the automatic choice, named when
 * nobody picked. The empty choice clears the pick.
 */
export function HeroPicker({
	choices,
	value,
	aiPick = null,
	onPick,
	disabled = false,
	label = "Character",
	noneLabel = "Let the AI choose",
	autoLabel = "AI's choice",
	hint,
	wide = false,
}: {
	choices: HeroChoice[];
	value: string | null;
	aiPick?: string | null;
	onPick: (assetId: string | null) => void;
	disabled?: boolean;
	label?: string;
	/** What the empty choice means here ("Just the slot"). */
	noneLabel?: string;
	/** How the automatic choice is named ("first one"). */
	autoLabel?: string;
	/** A line under the open row, about what picking does. */
	hint?: string;
	/** Landscape tiles, for slot images. */
	wide?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const rowId = useId();
	const change = useRef<HTMLButtonElement>(null);
	const row = useRef<HTMLDivElement>(null);
	const shown = choices.find((h) => h.assetId === (value ?? aiPick)) ?? null;
	const current = value ?? NONE;

	// Opening moves focus to the current choice and centres it in the row.
	// Only the row scrolls: scrollIntoView would also scroll the page's
	// clipped layout sideways, moving everything behind the sidebar.
	useEffect(() => {
		if (!open) return;
		const item = row.current?.querySelector<HTMLElement>(
			`[data-value="${CSS.escape(current)}"]`,
		);
		const viewport = row.current?.closest<HTMLElement>(
			"[data-sc=scroll-area-viewport]",
		);
		if (!item) return;
		item.focus({ preventScroll: true });
		if (!viewport) return;
		const box = viewport.getBoundingClientRect();
		const tile = item.getBoundingClientRect();
		viewport.scrollLeft +=
			tile.left + tile.width / 2 - (box.left + box.width / 2);
	}, [open, current]);

	const close = () => {
		setOpen(false);
		change.current?.focus();
	};

	return (
		<div className="flex min-w-0 flex-col gap-2">
			<div className="flex flex-wrap items-center gap-2 text-sm">
				<span className="text-muted-foreground">{label}</span>
				{shown ? (
					<span className="flex min-w-0 items-center gap-2">
						<Thumb choice={shown} wide={wide} className="h-10" />
						<span className="truncate font-medium">
							{heroName(shown.subject)}
						</span>
						{value === null && (
							<span className="text-xs text-muted-foreground">
								({autoLabel})
							</span>
						)}
					</span>
				) : (
					<span className="font-medium">{noneLabel}</span>
				)}
				<Button
					ref={change}
					variant="ghost"
					size="sm"
					aria-expanded={open}
					aria-controls={rowId}
					disabled={disabled && !open}
					onClick={() => (open ? close() : setOpen(true))}
				>
					{open ? "Close" : "Change"}
				</Button>
			</div>
			{open && (
				// Its width comes from the page, never from the row of tiles,
				// which would otherwise widen <main> past the screen.
				<div
					id={rowId}
					className="flex min-w-0 flex-col gap-1 [contain:inline-size]"
				>
					<ScrollArea className="w-full">
						<ToggleGroup
							ref={row}
							type="single"
							aria-label={label}
							value={current}
							disabled={disabled}
							onValueChange={(v) => {
								// Choosing the current one again leaves it picked.
								if (!v) return;
								onPick(v === NONE ? null : v);
								close();
							}}
							onKeyDown={(e) => {
								if (e.key === "Escape") {
									e.preventDefault();
									close();
								}
							}}
							spacing={2}
							className="w-max p-1 pb-3"
						>
							<ToggleGroupItem
								value={NONE}
								data-value={NONE}
								variant="outline"
								className={cn(
									"h-auto flex-col self-stretch whitespace-normal p-1.5 text-xs text-muted-foreground",
									wide ? "w-36" : "w-24",
								)}
							>
								<Sparkles />
								{noneLabel}
							</ToggleGroupItem>
							{choices.map((h) => {
								const picked = value === h.assetId;
								const auto = value === null && aiPick === h.assetId;
								return (
									<ToggleGroupItem
										key={h.assetId}
										value={h.assetId}
										data-value={h.assetId}
										variant="outline"
										title={heroName(h.subject)}
										className={cn(
											"h-auto flex-col justify-start gap-1 p-1.5 text-xs",
											wide ? "w-36" : "w-24",
										)}
									>
										<Thumb choice={h} wide={wide} className="w-full" />
										<span className="w-full truncate">
											{heroName(h.subject)}
										</span>
										<span className="flex min-h-4 items-center gap-1 text-[10px] text-muted-foreground">
											{picked && (
												<>
													<CheckCircle2 />
													Picked
												</>
											)}
											{auto && autoLabel}
										</span>
									</ToggleGroupItem>
								);
							})}
						</ToggleGroup>
						<ScrollBar orientation="horizontal" />
					</ScrollArea>
					{hint && <p className="text-xs text-muted-foreground">{hint}</p>}
				</div>
			)}
		</div>
	);
}

function Thumb({
	choice,
	wide,
	className,
}: {
	choice: HeroChoice;
	wide: boolean;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"flex shrink-0 items-center justify-center overflow-hidden rounded bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]",
				wide ? "aspect-video" : "aspect-square",
				className,
			)}
		>
			<img
				src={choice.previewUrl}
				alt=""
				loading="lazy"
				className="size-full object-contain"
			/>
		</span>
	);
}
