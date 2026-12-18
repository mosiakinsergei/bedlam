import { cn } from "cn";
import type { ReactNode } from "react";
import { explainError, type FriendlyError } from "#/lib/friendly-error";

const BOX = "rounded-lg border bg-card px-4 py-3";

/**
 * A failure in plain words: an emoji, what happened, what to do. Raw provider
 * output stays folded under "Technical details" for whoever asks for it.
 */
export function ErrorNote({
	message,
	boxed = false,
	className,
}: {
	message: string | null | undefined;
	/** A bordered card, for form-level failures; inline otherwise. */
	boxed?: boolean;
	className?: string;
}) {
	if (!message) return null;
	return (
		<FriendlyNote
			friendly={explainError(message) ?? { emoji: "👀", title: message }}
			className={cn(boxed && BOX, className)}
		/>
	);
}

/**
 * What still stands in the way of a step, as a calm list rather than a red
 * error: these are things to do, not things that broke.
 */
export function ChecksNote({
	items,
	title = "A few things first",
	boxed = true,
	className,
	children,
}: {
	items: string[];
	title?: string;
	boxed?: boolean;
	className?: string;
	children?: ReactNode;
}) {
	if (items.length === 0) return null;
	const single = items.length === 1;
	return (
		<FriendlyNote
			friendly={{ emoji: "👀", title: single ? items[0] : title }}
			className={cn(boxed && BOX, className)}
		>
			{!single && (
				<ul className="mt-1 flex list-inside list-disc flex-col gap-1">
					{items.map((item) => (
						<li key={item}>{item}</li>
					))}
				</ul>
			)}
			{children}
		</FriendlyNote>
	);
}

export function FriendlyNote({
	friendly,
	className,
	children,
}: {
	friendly: Pick<FriendlyError, "emoji" | "title"> &
		Partial<Pick<FriendlyError, "hint" | "raw">>;
	className?: string;
	children?: ReactNode;
}) {
	return (
		<div
			role="alert"
			className={cn("flex items-start gap-3 text-sm", className)}
		>
			<span aria-hidden className="text-xl leading-6">
				{friendly.emoji}
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<p className="font-medium">{friendly.title}</p>
				{friendly.hint && (
					<p className="text-muted-foreground">{friendly.hint}</p>
				)}
				{children}
				{friendly.raw && (
					<details className="mt-1 text-xs text-muted-foreground">
						<summary className="w-fit cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
							Technical details
						</summary>
						<p className="mt-1 font-mono break-all whitespace-pre-wrap">
							{friendly.raw}
						</p>
					</details>
				)}
			</div>
		</div>
	);
}
