import { useNavigate } from "@tanstack/react-router";
import { Building2, FolderKanban, Search } from "lucide-react";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import { GameThumb } from "#/components/game-thumb";
import { Button } from "#/components/ui/button";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "#/components/ui/command";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "#/components/ui/dialog";
import { Kbd } from "#/components/ui/kbd";
import { Spinner } from "#/components/ui/spinner";
import { GAME_CATEGORY_LABELS } from "#/features/games/categories";
import { projectLabel } from "#/features/projects/links";
import { loadSearchIndex } from "./search-cache";
import type { SearchGroup, SearchHit, SearchIndex } from "./types";

type Ranker = (index: SearchIndex, query: string) => SearchGroup[];

const SearchContext = createContext<{ open: () => void }>({ open: () => {} });
export const useSearchDialog = () => useContext(SearchContext);

/**
 * Global Cmd/Ctrl+K search across the whole library, independent of the
 * current market filter. The projection and ranking code load lazily on
 * first open. No open/close animation: this is used many times a day.
 */
export function SearchProvider({ children }: { children: ReactNode }) {
	const [open, setOpen] = useState(false);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				setOpen((value) => !value);
			}
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);

	const value = useMemo(() => ({ open: () => setOpen(true) }), []);
	return (
		<SearchContext.Provider value={value}>
			{children}
			<SearchDialog open={open} onOpenChange={setOpen} />
		</SearchContext.Provider>
	);
}

function SearchDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const navigate = useNavigate();
	const [query, setQuery] = useState("");
	const [index, setIndex] = useState<SearchIndex | null>(null);
	const [rank, setRank] = useState<Ranker | null>(null);
	const [error, setError] = useState(false);
	const [attempt, setAttempt] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a retry loads again.
	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		setError(false);
		Promise.all([loadSearchIndex(), import("./rank")])
			.then(([data, mod]) => {
				if (cancelled) return;
				setIndex(data);
				setRank(() => mod.searchLibrary);
			})
			.catch(() => !cancelled && setError(true));
		return () => {
			cancelled = true;
		};
	}, [open, attempt]);

	const groups = useMemo(
		() => (index && rank ? rank(index, query) : []),
		[index, rank, query],
	);

	const select = useCallback(
		(hit: SearchHit) => {
			onOpenChange(false);
			setQuery("");
			switch (hit.kind) {
				case "games":
					void navigate({
						to: "/games/$gameSlug",
						params: { gameSlug: hit.item.slug },
					});
					break;
				case "providers":
					// Applies the provider filter to the library index.
					void navigate({
						to: "/",
						search: (prev) => ({
							...prev,
							provider: hit.item.slug,
							q: undefined,
						}),
					});
					break;
				case "projects":
					void navigate({
						to: "/games/$gameSlug",
						params: { gameSlug: hit.item.gameSlug },
						search: (prev) => ({
							...prev,
							tab: "projects",
							project: hit.item.id,
							brand: undefined,
							pmarket: undefined,
						}),
					});
					break;
			}
		},
		[navigate, onOpenChange],
	);

	/** The library index filtered by the name, for a family of games too big to list here. */
	const seeAll = useCallback(
		(q: string) => {
			onOpenChange(false);
			setQuery("");
			void navigate({
				to: "/",
				search: (prev) => ({ ...prev, q: q.trim() || undefined }),
			});
		},
		[navigate, onOpenChange],
	);

	const loading = open && !error && (!index || !rank);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="top-[15%] translate-y-0 overflow-hidden p-0 data-[state=closed]:animate-none data-[state=open]:animate-none sm:max-w-xl"
				showCloseButton={false}
			>
				<DialogTitle className="sr-only">Search the library</DialogTitle>
				<DialogDescription className="sr-only">
					Search games, providers, and projects by Jira ID or brand.
				</DialogDescription>
				<Command shouldFilter={false} loop>
					<CommandInput
						value={query}
						onValueChange={setQuery}
						placeholder="Search games, providers, Jira IDs…"
						aria-label="Search the library"
					/>
					<CommandList className="max-h-[min(60vh,28rem)]">
						{loading ? (
							<div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
								<Spinner /> Loading library…
							</div>
						) : error ? (
							<div
								role="alert"
								className="flex flex-col items-center gap-3 py-6 text-sm"
							>
								<p>Search couldn't load.</p>
								<Button
									size="sm"
									variant="outline"
									onClick={() => setAttempt((n) => n + 1)}
								>
									Try again
								</Button>
							</div>
						) : query.trim() === "" ? (
							<div className="py-6 text-center text-sm text-muted-foreground">
								Type a game, provider, brand, or Jira ID.
							</div>
						) : (
							<CommandEmpty>No matches for “{query.trim()}”.</CommandEmpty>
						)}
						{groups.map((group) => (
							<CommandGroup key={group.key} heading={group.label}>
								{group.hits.map((hit) => (
									<SearchItem
										key={`${hit.kind}:${hit.item.id}`}
										hit={hit}
										onSelect={select}
									/>
								))}
								{group.key === "games" && group.total > group.hits.length && (
									<CommandItem
										value={`games:all:${query}`}
										onSelect={() => seeAll(query)}
										className="text-muted-foreground"
									>
										<Search aria-hidden />
										See all {group.total} games matching “{query.trim()}”
									</CommandItem>
								)}
							</CommandGroup>
						))}
					</CommandList>
				</Command>
			</DialogContent>
		</Dialog>
	);
}

function SearchItem({
	hit,
	onSelect,
}: {
	hit: SearchHit;
	onSelect: (hit: SearchHit) => void;
}) {
	const value = `${hit.kind}:${hit.item.id}`;
	switch (hit.kind) {
		case "games":
			return (
				<CommandItem value={value} onSelect={() => onSelect(hit)}>
					<GameThumb
						name={hit.item.name}
						src={hit.item.iconUrl}
						className="size-7"
					/>
					<span className="truncate">{hit.item.name}</span>
					<span className="ml-auto truncate text-xs text-muted-foreground">
						{hit.item.providerName} · {GAME_CATEGORY_LABELS[hit.item.category]}
					</span>
				</CommandItem>
			);
		case "providers":
			return (
				<CommandItem value={value} onSelect={() => onSelect(hit)}>
					<Building2 aria-hidden="true" />
					<span className="truncate">{hit.item.name}</span>
					<span className="ml-auto text-xs text-muted-foreground">
						Filter library
					</span>
				</CommandItem>
			);
		case "projects":
			return (
				<CommandItem value={value} onSelect={() => onSelect(hit)}>
					<FolderKanban aria-hidden="true" />
					<span className="flex min-w-0 flex-col">
						<span className="truncate">{hit.item.gameName}</span>
						<span className="truncate text-xs text-muted-foreground">
							{projectLabel({
								brandName: hit.item.brandName,
								marketCodes: hit.item.marketCodes,
								jiraKeys: hit.item.jiraKeys,
							})}
						</span>
					</span>
				</CommandItem>
			);
	}
}

export function SearchButton() {
	const { open } = useSearchDialog();
	// The server can't know the keyboard, so the hint settles after mount.
	const [shortcut, setShortcut] = useState("⌘K");
	useEffect(() => {
		if (!/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("Ctrl K");
	}, []);
	return (
		<button
			type="button"
			onClick={open}
			className="flex h-8 w-full items-center gap-2 rounded-md border bg-background px-2 text-sm text-muted-foreground shadow-xs outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
		>
			<Search className="size-4" aria-hidden="true" />
			<span className="flex-1 text-left">Search library…</span>
			<Kbd className="hidden sm:inline-flex">{shortcut}</Kbd>
		</button>
	);
}
