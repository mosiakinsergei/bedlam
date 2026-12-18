import { Check, ChevronDown, CircleAlert, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";
import { useFreeMoveKey } from "#/components/snap";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
import { Spinner } from "#/components/ui/spinner";
import type { SaveStatus } from "./autosave";

/**
 * The pieces the video working area and the static editor share, so both
 * read and behave the same (owner, 2026-10-28).
 */

/** Saved, saving, or why not (with Retry). */
export function SaveState({
	status,
	error,
	onRetry,
}: {
	status: SaveStatus;
	error: string | null;
	onRetry: () => void;
}) {
	if (status === "failed")
		return (
			<div
				role="alert"
				className="flex items-center gap-2 text-sm text-destructive"
			>
				<CircleAlert aria-hidden className="size-4 shrink-0" />
				<span className="min-w-0 flex-1">Not saved: {error}</span>
				<Button size="sm" variant="outline" onClick={onRetry}>
					Retry
				</Button>
			</div>
		);
	return (
		<p
			role="status"
			className="flex items-center gap-1.5 text-xs text-muted-foreground"
		>
			{status === "saving" ? (
				<>
					<Spinner className="size-3" /> Saving…
				</>
			) : (
				<>
					<Check aria-hidden className="size-3" /> Changes save automatically
				</>
			)}
		</p>
	);
}

/** The selected element's own settings, or how to select one. */
export function SelectionCard({
	label,
	hint,
	onClose,
	onReset,
	children,
}: {
	/** The selected element's name; null: nothing selected. */
	label: string | null;
	/** What to say while nothing is selected. */
	hint: string;
	onClose: () => void;
	onReset: () => void;
	children: ReactNode;
}) {
	if (!label)
		return (
			<p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
				{hint}
			</p>
		);
	return (
		<section
			aria-label={`${label} settings`}
			className="flex flex-col gap-4 rounded-lg border p-3"
		>
			<div className="-my-1 flex items-center justify-between gap-2">
				<h3 className="text-sm font-medium">{label}</h3>
				<div className="flex items-center">
					<Button size="sm" variant="ghost" onClick={onReset}>
						<RotateCcw data-icon="inline-start" />
						Reset
					</Button>
					<Button
						size="icon-sm"
						variant="ghost"
						aria-label="Deselect"
						onClick={onClose}
					>
						<X />
					</Button>
				</div>
			</div>
			{children}
		</section>
	);
}

export function DragHint() {
	const key = useFreeMoveKey();
	return (
		<p className="text-center text-sm text-muted-foreground">
			Click to select, drag to move, pull a corner or press + and − to size,
			arrows to nudge. Everything snaps; hold {key} to move freely.
		</p>
	);
}

/**
 * One group of the editor's settings column: a heading that folds its
 * content away, so the column reads as a short list instead of one long
 * form (owner, 2026-11-10). A panel's own legend inside is hidden: the
 * heading names it.
 */
export function SettingsSection({
	title,
	summary,
	open,
	onOpenChange,
	children,
}: {
	title: string;
	/** A few words shown beside the title while folded. */
	summary?: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	children: ReactNode;
}) {
	return (
		<Collapsible
			open={open}
			onOpenChange={onOpenChange}
			className="border-t first:border-t-0"
		>
			<CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-sm py-2.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
				<span className="shrink-0">{title}</span>
				<span className="min-w-0 flex-1 truncate text-right font-normal text-muted-foreground group-data-[state=open]:invisible">
					{summary}
				</span>
				<ChevronDown
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
				/>
			</CollapsibleTrigger>
			<CollapsibleContent className="flex flex-col gap-4 pb-4 [&>fieldset>legend]:sr-only">
				{children}
			</CollapsibleContent>
		</Collapsible>
	);
}
