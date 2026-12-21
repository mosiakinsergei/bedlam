import {
	createRootRoute,
	HeadContent,
	Outlet,
	retainSearchParams,
	Scripts,
} from "@tanstack/react-router";
import { ErrorState, NotFoundState } from "#/components/route-states";
import { THEME_INIT_SCRIPT } from "#/components/theme";
import { VersionBadge } from "#/components/version-badge";
import { BROWSE_KEYS, browseSearchSchema } from "#/features/games/browse";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
	// Browse state lives in the URL and follows the user into game pages.
	validateSearch: browseSearchSchema,
	search: { middlewares: [retainSearchParams([...BROWSE_KEYS])] },
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1" },
			{ name: "robots", content: "noindex, nofollow" },
			{ title: "Games Library · Bedlam" },
		],
		links: [
			{ rel: "stylesheet", href: appCss },
			{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
		],
	}),
	shellComponent: RootDocument,
	component: Outlet,
	errorComponent: ErrorState,
	notFoundComponent: () => <NotFoundState />,
});

function RootDocument({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static theme bootstrap, no user input. */}
				<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
				<HeadContent />
			</head>
			<body className="font-sans antialiased [overflow-wrap:anywhere]">
				{children}
				<VersionBadge />
				<Scripts />
			</body>
		</html>
	);
}
