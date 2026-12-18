import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppHeader } from "#/components/app-header";
import { AppSidebar } from "#/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "#/components/ui/sidebar";
import { Toaster } from "#/components/ui/sonner";
import { TooltipProvider } from "#/components/ui/tooltip";
import { getLibrary } from "#/features/games/games.functions";
import { SearchProvider } from "#/features/search/search-command";

/** Everything behind sign-in: the library snapshot, sidebar and header. */
export const Route = createFileRoute("/_app")({
	loader: () => getLibrary(),
	staleTime: 60_000,
	component: AppLayout,
});

function AppLayout() {
	return (
		<TooltipProvider delayDuration={300}>
			<SearchProvider>
				<SidebarProvider>
					<AppSidebar />
					<SidebarInset className="min-w-0">
						<AppHeader />
						<main className="flex min-w-0 flex-1 flex-col">
							<Outlet />
						</main>
					</SidebarInset>
				</SidebarProvider>
			</SearchProvider>
			<Toaster position="bottom-right" />
		</TooltipProvider>
	);
}
