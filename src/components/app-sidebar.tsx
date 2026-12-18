import {
	getRouteApi,
	Link,
	useLocation,
	useParams,
} from "@tanstack/react-router";
import {
	Cherry,
	ChevronRight,
	Joystick,
	Landmark,
	LibraryBig,
	LogOut,
	Megaphone,
	Scaling,
	ScanEye,
	Settings2,
} from "lucide-react";
import { GameThumb } from "#/components/game-thumb";
import { MarketFlag } from "#/components/market-flag";
import { ThemeToggle } from "#/components/theme";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
import { Label } from "#/components/ui/label";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarRail,
	useSidebar,
} from "#/components/ui/sidebar";
import { useBrowse } from "#/features/games/use-browse";
import { SearchButton } from "#/features/search/search-command";

const ALL = "__all__";
const rootApi = getRouteApi("/_app");

/** Admin-only pages, pinned at the bottom of the sidebar. */
const ADMIN_LINKS = [
	{ to: "/admin/dashboard", label: "Dashboard" },
	{ to: "/admin", label: "Games" },
	{ to: "/admin/compliance", label: "Compliance" },
	{ to: "/admin/brands", label: "Brands" },
	{ to: "/admin/markets", label: "Markets & rankings" },
	{ to: "/admin/providers", label: "Providers" },
	{ to: "/admin/models", label: "AI models & formats" },
] as const;

export type AppSection =
	| "campaigns"
	| "resizer"
	| "slot-builder"
	| "disclaimers"
	| "safe-zones"
	| "library"
	| "admin";

export function sectionFor(pathname: string): AppSection {
	if (pathname === "/campaigns" || pathname.startsWith("/campaigns/"))
		return "campaigns";
	if (pathname === "/resizer" || pathname.startsWith("/resizer/"))
		return "resizer";
	if (pathname === "/slot-builder" || pathname.startsWith("/slot-builder/"))
		return "slot-builder";
	if (pathname === "/disclaimers") return "disclaimers";
	if (pathname === "/safe-zones") return "safe-zones";
	if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin";
	return "library";
}

async function signOut() {
	await fetch("/api/auth/sign-out", {
		method: "POST",
		headers: { "content-type": "application/json" },
		credentials: "same-origin",
		body: "{}",
	}).catch(() => null);
	window.location.assign("/sign-in");
}

/**
 * Adapted from shadcn sidebar-02: Campaigns, Resizer, Slot builder, Disclaimers, Safe zones and Library
 * at the top, the library's market and game list while browsing it, Admin
 * pinned at the bottom for admins.
 */
export function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
	const { library, state, rows, update } = useBrowse();
	const { viewer } = rootApi.useLoaderData();
	const { gameSlug } = useParams({ strict: false });
	const section = sectionFor(useLocation({ select: (l) => l.pathname }));
	const { setOpenMobile } = useSidebar();
	const closeMobile = () => setOpenMobile(false);
	const selectedMarket = library.markets.find((m) => m.code === state.market);

	return (
		<Sidebar {...props}>
			<SidebarHeader>
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton size="lg" asChild>
							<Link to="/" onClick={closeMobile}>
								<span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
									<Joystick className="size-4" aria-hidden="true" />
								</span>
								<span className="font-semibold">Games Library</span>
							</Link>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
				<SearchButton />
			</SidebarHeader>
			<SidebarContent className="gap-0">
				<SidebarGroup>
					<SidebarGroupContent>
						<SidebarMenu>
							<SidebarMenuItem>
								<SidebarMenuButton
									asChild
									isActive={section === "campaigns"}
									tooltip="Campaigns"
								>
									<Link to="/campaigns" onClick={closeMobile}>
										<Megaphone aria-hidden="true" />
										Campaigns
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
							<SidebarMenuItem>
								<SidebarMenuButton
									asChild
									isActive={section === "resizer"}
									tooltip="Resizer"
								>
									<Link to="/resizer" onClick={closeMobile}>
										<Scaling aria-hidden="true" />
										Resizer
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
							<SidebarMenuItem>
								<SidebarMenuButton
									asChild
									isActive={section === "slot-builder"}
									tooltip="Slot builder"
								>
									<Link to="/slot-builder" onClick={closeMobile}>
										<Cherry aria-hidden="true" />
										Slot builder
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
							<SidebarMenuItem>
								<SidebarMenuButton
									asChild
									isActive={section === "disclaimers"}
									tooltip="Disclaimers"
								>
									<Link to="/disclaimers" onClick={closeMobile}>
										<Landmark aria-hidden="true" />
										Disclaimers
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
							<SidebarMenuItem>
								<SidebarMenuButton
									asChild
									isActive={section === "safe-zones"}
									tooltip="Safe zones"
								>
									<Link to="/safe-zones" onClick={closeMobile}>
										<ScanEye aria-hidden="true" />
										Safe zones
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
							<SidebarMenuItem>
								<SidebarMenuButton
									asChild
									isActive={section === "library"}
									tooltip="Library"
								>
									<Link to="/" onClick={closeMobile}>
										<LibraryBig aria-hidden="true" />
										Library
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
						</SidebarMenu>
					</SidebarGroupContent>
				</SidebarGroup>

				{section === "library" && (
					<>
						<SidebarGroup className="pt-0">
							<SidebarGroupContent className="flex flex-col gap-1">
								<Label
									htmlFor="sidebar-market"
									className="text-xs text-sidebar-foreground/70"
								>
									Market
								</Label>
								<Select
									value={state.market ?? ALL}
									onValueChange={(v) =>
										update({ market: v === ALL ? undefined : v })
									}
								>
									<SelectTrigger
										id="sidebar-market"
										size="sm"
										className="w-full bg-background"
									>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectGroup>
											<SelectItem value={ALL}>All markets</SelectItem>
											{library.markets.map((m) => (
												<SelectItem key={m.id} value={m.code}>
													<MarketFlag code={m.code} />
													{m.name} ({m.code.toUpperCase()})
												</SelectItem>
											))}
										</SelectGroup>
									</SelectContent>
								</Select>
							</SidebarGroupContent>
						</SidebarGroup>

						<Collapsible defaultOpen className="group/collapsible">
							<SidebarGroup>
								<SidebarGroupLabel
									asChild
									className="group/label text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
								>
									<CollapsibleTrigger>
										{selectedMarket
											? `${selectedMarket.code.toUpperCase()} top games`
											: "Games"}
										<span className="ml-1 text-xs text-sidebar-foreground/60 tabular-nums">
											{rows.length}
										</span>
										<ChevronRight className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-90" />
									</CollapsibleTrigger>
								</SidebarGroupLabel>
								<CollapsibleContent>
									<SidebarGroupContent>
										<SidebarMenu>
											{rows.length === 0 ? (
												<li className="px-2 py-1.5 text-xs text-sidebar-foreground/70">
													No games match these filters.
												</li>
											) : (
												rows.map(({ game, rank }) => (
													<SidebarMenuItem key={game.id}>
														<SidebarMenuButton
															asChild
															isActive={game.slug === gameSlug}
														>
															<Link
																to="/games/$gameSlug"
																params={{ gameSlug: game.slug }}
																onClick={closeMobile}
															>
																<GameThumb
																	name={game.name}
																	src={game.iconUrl}
																	className="size-5 rounded text-[9px]"
																/>
																<span className="truncate">{game.name}</span>
															</Link>
														</SidebarMenuButton>
														{rank !== null && (
															<SidebarMenuBadge
																aria-label={`Rank ${rank} in ${selectedMarket?.name}`}
															>
																#{rank}
															</SidebarMenuBadge>
														)}
													</SidebarMenuItem>
												))
											)}
										</SidebarMenu>
									</SidebarGroupContent>
								</CollapsibleContent>
							</SidebarGroup>
						</Collapsible>
					</>
				)}

				{viewer.isAdmin && (
					<Collapsible
						key={section === "admin" ? "admin" : "other"}
						defaultOpen={section === "admin"}
						className="group/collapsible mt-auto"
					>
						<SidebarGroup>
							<SidebarGroupLabel
								asChild
								className="group/label text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
							>
								<CollapsibleTrigger>
									<Settings2 className="mr-2" aria-hidden="true" />
									Admin
									<ChevronRight className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-90" />
								</CollapsibleTrigger>
							</SidebarGroupLabel>
							<CollapsibleContent>
								<SidebarGroupContent>
									<SidebarMenu>
										{ADMIN_LINKS.map((link) => (
											<SidebarMenuItem key={link.to}>
												<SidebarMenuButton asChild>
													<Link
														to={link.to}
														onClick={closeMobile}
														activeOptions={{ exact: link.to === "/admin" }}
														activeProps={{ "data-active": true }}
													>
														{link.label}
													</Link>
												</SidebarMenuButton>
											</SidebarMenuItem>
										))}
									</SidebarMenu>
								</SidebarGroupContent>
							</CollapsibleContent>
						</SidebarGroup>
					</Collapsible>
				)}
			</SidebarContent>
			<SidebarFooter>
				<div className="flex items-center gap-2 px-1">
					<div className="min-w-0 flex-1">
						<p className="truncate text-xs font-medium">{viewer.email}</p>
						<p className="text-xs text-sidebar-foreground/70">
							{viewer.isAdmin ? "Admin" : "Member"}
						</p>
					</div>
					<ThemeToggle />
					{viewer.canSignOut && (
						<Button
							variant="ghost"
							size="icon"
							className="size-8"
							aria-label="Sign out"
							title="Sign out"
							onClick={signOut}
						>
							<LogOut />
						</Button>
					)}
				</div>
			</SidebarFooter>
			<SidebarRail />
		</Sidebar>
	);
}
