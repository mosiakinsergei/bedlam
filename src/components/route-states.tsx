import {
	type ErrorComponentProps,
	Link,
	useRouter,
} from "@tanstack/react-router";
import { FileQuestion, TriangleAlert } from "lucide-react";
import { Button } from "#/components/ui/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import { Skeleton } from "#/components/ui/skeleton";

export function NotFoundState({
	title = "Not found",
	description = "It may have been archived, renamed, or never existed.",
}: {
	title?: string;
	description?: string;
}) {
	return (
		<Empty className="min-h-[50vh]">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<FileQuestion />
				</EmptyMedia>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{description}</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				<Button asChild variant="outline">
					<Link to="/">Back to the library</Link>
				</Button>
			</EmptyContent>
		</Empty>
	);
}

export function ErrorState({ error }: ErrorComponentProps) {
	const router = useRouter();
	const message = error instanceof Error ? error.message : "";
	const forbidden = /Admin access required/.test(message);
	const unauth = /Sign-in required/.test(message);
	return (
		<Empty className="min-h-[50vh]">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<TriangleAlert />
				</EmptyMedia>
				<EmptyTitle>
					{forbidden
						? "Admins only"
						: unauth
							? "Sign in required"
							: "Something went wrong"}
				</EmptyTitle>
				<EmptyDescription>
					{forbidden
						? "This page changes settings for the whole library, which only admins do. Everything else is open to you."
						: unauth
							? "Your session has ended. Reload to sign in again."
							: "The page could not load. Try again; if it keeps failing, tell a library admin."}
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent>
				{forbidden ? (
					<Button asChild variant="outline">
						<Link to="/">Back to the library</Link>
					</Button>
				) : (
					<Button
						variant="outline"
						onClick={() =>
							unauth ? window.location.reload() : router.invalidate()
						}
					>
						{unauth ? "Reload" : "Try again"}
					</Button>
				)}
			</EmptyContent>
		</Empty>
	);
}

/** Shown when a page's data takes a moment, so a click never looks ignored. */
export function PendingState() {
	return (
		<div
			role="status"
			aria-label="Loading"
			className="flex flex-col gap-6 p-4 md:p-6"
		>
			<div className="flex flex-col gap-2">
				<Skeleton className="h-7 w-56" />
				<Skeleton className="h-4 w-80 max-w-full" />
			</div>
			<div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
				{["a", "b", "c", "d", "e", "f", "g", "h"].map((key) => (
					<Skeleton key={key} className="aspect-square rounded-lg" />
				))}
			</div>
		</div>
	);
}
