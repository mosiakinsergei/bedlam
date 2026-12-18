import { Link, useLocation, useMatches } from "@tanstack/react-router";
import { Fragment } from "react";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "#/components/ui/breadcrumb";
import { Separator } from "#/components/ui/separator";
import { SidebarTrigger } from "#/components/ui/sidebar";
import { sectionFor } from "./app-sidebar";

const SECTION_ROOTS = {
	campaigns: { label: "Campaigns", to: "/campaigns" },
	resizer: { label: "Resizer", to: "/resizer" },
	"slot-builder": { label: "Slot builder", to: "/slot-builder" },
	disclaimers: { label: "Disclaimers", to: "/disclaimers" },
	"safe-zones": { label: "Safe zones", to: "/safe-zones" },
	library: { label: "Library", to: "/" },
	admin: { label: "Admin", to: "/admin" },
} as const;

declare module "@tanstack/react-router" {
	interface StaticDataRouteOption {
		/** Breadcrumb label, or a function of the route's loader data. */
		crumb?: string | ((loaderData: never) => string);
	}
}

export function AppHeader() {
	const matches = useMatches();
	const root =
		SECTION_ROOTS[sectionFor(useLocation({ select: (l) => l.pathname }))];
	const crumbs = matches.flatMap((match) => {
		const crumb = match.staticData?.crumb;
		if (!crumb) return [];
		const label =
			typeof crumb === "function"
				? (crumb as (d: unknown) => string)(match.loaderData)
				: crumb;
		return label ? [{ id: match.id, label, pathname: match.pathname }] : [];
	});

	return (
		<header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
			<SidebarTrigger className="-ml-1" />
			<Separator
				orientation="vertical"
				className="mr-2 data-[orientation=vertical]:h-4"
			/>
			<Breadcrumb>
				<BreadcrumbList>
					<BreadcrumbItem
						className={crumbs.length > 0 ? "hidden md:block" : undefined}
					>
						{crumbs.length > 0 ? (
							<BreadcrumbLink asChild>
								<Link to={root.to}>{root.label}</Link>
							</BreadcrumbLink>
						) : (
							<BreadcrumbPage>{root.label}</BreadcrumbPage>
						)}
					</BreadcrumbItem>
					{crumbs.map((crumb, i) => (
						<Fragment key={crumb.id}>
							<BreadcrumbSeparator className="hidden md:block" />
							<BreadcrumbItem
								className={
									i < crumbs.length - 1 ? "hidden md:block" : undefined
								}
							>
								{i < crumbs.length - 1 ? (
									<BreadcrumbLink asChild>
										<Link to={crumb.pathname}>{crumb.label}</Link>
									</BreadcrumbLink>
								) : (
									<BreadcrumbPage className="truncate">
										{crumb.label}
									</BreadcrumbPage>
								)}
							</BreadcrumbItem>
						</Fragment>
					))}
				</BreadcrumbList>
			</Breadcrumb>
		</header>
	);
}
