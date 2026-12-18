import { useBlocker } from "@tanstack/react-router";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "#/components/ui/alert-dialog";

/**
 * Asks before leaving while `when` holds: another page, another tab of this
 * page, or closing the browser tab (where the browser shows its own words).
 */
export function LeaveGuard({
	when,
	title,
	description,
	stayLabel = "Stay",
	leaveLabel = "Leave anyway",
}: {
	when: boolean;
	title: string;
	description: string;
	stayLabel?: string;
	leaveLabel?: string;
}) {
	const blocker = useBlocker({
		shouldBlockFn: () => when,
		enableBeforeUnload: when,
		withResolver: true,
	});
	return (
		<AlertDialog
			open={blocker.status === "blocked"}
			onOpenChange={(open) => open || blocker.reset?.()}
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>{stayLabel}</AlertDialogCancel>
					<AlertDialogAction onClick={() => blocker.proceed?.()}>
						{leaveLabel}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
