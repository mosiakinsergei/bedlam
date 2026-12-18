import { useRouter } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ChecksNote, FriendlyNote } from "#/components/error-note";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "#/components/ui/alert-dialog";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { explainError } from "#/lib/friendly-error";
import type { ActionFailure } from "#/lib/use-action";

/** Inline failure with dependency details and a reload path for conflicts. */
export function FormError({ error }: { error: ActionFailure | null }) {
	const router = useRouter();
	if (!error) return null;
	if (error.code !== "conflict" && error.code !== "in_use") {
		// Provider and renderer noise reads as plain words instead.
		const details = error.details ?? [];
		const upstream = error.code === "upstream" || error.code === "unknown";
		// A listed check is plain already, however long the joined message.
		const friendly =
			details.length && !upstream ? null : explainError(error.message);
		if (friendly || upstream)
			return (
				<FriendlyNote
					friendly={{
						emoji: "🫠",
						title: error.message,
						...friendly,
						// An AI's failures list what we told it; that stays folded.
						raw:
							[friendly?.raw ?? "", ...details].join("\n").trim() || undefined,
					}}
					className="rounded-lg border bg-card px-4 py-3"
				/>
			);
		// Checks that stand in the way are things to do, listed calmly.
		return (
			<ChecksNote
				items={details.length ? details.slice(0, 12) : [error.message]}
				title={
					details.length && error.message !== details.join(" ")
						? error.message
						: undefined
				}
			/>
		);
	}
	return (
		<Alert variant="destructive">
			<TriangleAlert />
			<AlertTitle>
				{error.code === "conflict" ? "Changed by someone else" : "Still in use"}
			</AlertTitle>
			<AlertDescription>
				<p>{error.message}</p>
				{error.details && error.details.length > 0 && (
					<ul className="mt-1 list-inside list-disc">
						{error.details.slice(0, 12).map((d) => (
							<li key={d}>{d}</li>
						))}
						{error.details.length > 12 && (
							<li>…and {error.details.length - 12} more</li>
						)}
					</ul>
				)}
				{error.code === "conflict" && (
					<Button
						size="sm"
						variant="outline"
						className="mt-2"
						onClick={() => router.invalidate()}
					>
						Reload latest
					</Button>
				)}
			</AlertDescription>
		</Alert>
	);
}

/**
 * Explicit confirmation before an action that loses or replaces something.
 * The dialog stays open, with the button busy, until the action settles.
 */
export function ConfirmAction({
	trigger,
	title,
	description,
	confirmLabel = "Delete",
	tone = "destructive",
	onConfirm,
	open: controlledOpen,
	onOpenChange,
}: {
	/** Leave out to open it from state, with `open` and `onOpenChange`. */
	trigger?: ReactNode;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	title: string;
	description: ReactNode;
	confirmLabel?: string;
	tone?: "destructive" | "default";
	onConfirm: () => unknown;
}) {
	const [ownOpen, setOwnOpen] = useState(false);
	const [pending, setPending] = useState(false);
	const open = controlledOpen ?? ownOpen;
	const setOpen = (next: boolean) => {
		setOwnOpen(next);
		onOpenChange?.(next);
	};
	return (
		<AlertDialog open={open} onOpenChange={(next) => pending || setOpen(next)}>
			{trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
					<AlertDialogAction
						className={
							tone === "destructive"
								? "bg-destructive text-white hover:bg-destructive/90"
								: undefined
						}
						disabled={pending}
						onClick={async (event) => {
							event.preventDefault();
							setPending(true);
							try {
								await onConfirm();
							} finally {
								setPending(false);
								setOpen(false);
							}
						}}
					>
						{pending && <Spinner />}
						{confirmLabel}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

export function PageHeader({
	title,
	description,
	actions,
}: {
	title: ReactNode;
	description?: string;
	actions?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-end gap-3">
			<div className="flex min-w-0 flex-1 flex-col gap-1">
				<h1 className="text-xl font-semibold tracking-tight">{title}</h1>
				{description && (
					<p className="text-sm text-muted-foreground">{description}</p>
				)}
			</div>
			{actions}
		</div>
	);
}

export const splitList = (value: string) =>
	value
		.split(/[,\n]/)
		.map((v) => v.trim())
		.filter(Boolean);
