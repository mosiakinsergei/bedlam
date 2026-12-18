import { Button as BaseButton } from "@ui-sdk/react/button";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps, ReactNode } from "react";
import { buttonVariants } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { cn } from "#/lib/utils";

/**
 * A button for an action that takes a moment: return the Promise from
 * `onClick` and it shows a spinner, ignores further presses and keeps
 * focus until the action settles.
 */
export function PendingButton({
	variant = "outline",
	size,
	className,
	children,
	...props
}: Omit<ComponentProps<typeof BaseButton>, "children" | "className"> &
	VariantProps<typeof buttonVariants> & {
		children?: ReactNode;
		className?: string;
	}) {
	return (
		<BaseButton
			className={cn(
				variant !== "outline" && "border-transparent",
				buttonVariants({ variant, size }),
				"data-pending:cursor-progress",
				className,
			)}
			{...props}
		>
			<Spinner className="hidden in-data-pending:block" />
			{children}
		</BaseButton>
	);
}
