import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import {
	ErrorState,
	NotFoundState,
	PendingState,
} from "./components/route-states";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
	return createTanStackRouter({
		routeTree,
		scrollRestoration: true,
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
		defaultErrorComponent: ErrorState,
		defaultNotFoundComponent: () => <NotFoundState />,
		defaultPendingComponent: PendingState,
		defaultPendingMs: 400,
		defaultPendingMinMs: 300,
	});
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
