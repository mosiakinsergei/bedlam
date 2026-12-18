import {
	ExternalLink,
	FolderKanban,
	FolderOpen,
	Maximize2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Card,
	CardContent,
	CardFooter,
	CardHeader,
	CardTitle,
} from "#/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import { Label } from "#/components/ui/label";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import type { ProjectView } from "#/features/games/detail-types";
import { cn } from "#/lib/utils";
import { jiraUrl, parseAirUrl, projectLabel } from "./links";

const ALL = "__all__";

/**
 * Air share link embed. Lazy-loaded, fullscreen allowed, no autoplay. The
 * frame's load event is not treated as proof of playback; the external link
 * stays visible regardless.
 */
export function AirEmbed({
	url,
	title,
	className,
}: {
	url: string;
	title: string;
	className?: string;
}) {
	const src = parseAirUrl(url);
	if (!src) {
		return (
			<div
				className={cn(
					"flex items-center justify-center bg-muted p-4 text-center text-xs text-muted-foreground",
					className,
				)}
			>
				This Air link can't be previewed here. Use Open in Air.
			</div>
		);
	}
	return (
		<iframe
			src={src}
			title={title}
			loading="lazy"
			allow="fullscreen"
			allowFullScreen
			referrerPolicy="strict-origin-when-cross-origin"
			sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms"
			className={cn("border-0 bg-muted", className)}
		/>
	);
}

export function ProjectGrid({
	projects,
	jiraBaseUrl,
	focusId,
	brandFilter,
	marketFilter,
	onFilter,
}: {
	projects: ProjectView[];
	jiraBaseUrl: string | null;
	focusId?: string;
	brandFilter?: string;
	marketFilter?: string;
	onFilter: (patch: { brand?: string; pmarket?: string }) => void;
}) {
	const [enlarged, setEnlarged] = useState<ProjectView | null>(null);
	const focused = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (focusId) focused.current?.scrollIntoView({ block: "start" });
	}, [focusId]);

	const brands = useMemo(
		() =>
			[
				...new Map(projects.map((p) => [p.brandId, p.brandName])).entries(),
			].sort((a, b) => a[1].localeCompare(b[1])),
		[projects],
	);
	const markets = useMemo(
		() =>
			[
				...new Map(
					projects.flatMap((p) =>
						p.markets.map((m) => [m.code, m.name] as const),
					),
				).entries(),
			].sort((a, b) => a[1].localeCompare(b[1])),
		[projects],
	);
	const visible = projects.filter(
		(p) =>
			((!brandFilter || p.brandId === brandFilter) &&
				(!marketFilter || p.markets.some((m) => m.code === marketFilter))) ||
			p.id === focusId,
	);

	if (projects.length === 0) {
		return (
			<Empty className="border">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						<FolderKanban />
					</EmptyMedia>
					<EmptyTitle>No projects yet</EmptyTitle>
					<EmptyDescription>
						Previous brand work with Air previews and source files will appear
						here.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}

	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-end gap-3">
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="project-brand">Brand</Label>
					<Select
						value={brandFilter ?? ALL}
						onValueChange={(v) =>
							onFilter({ brand: v === ALL ? undefined : v })
						}
					>
						<SelectTrigger id="project-brand" className="w-48">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								<SelectItem value={ALL}>All brands</SelectItem>
								{brands.map(([id, name]) => (
									<SelectItem key={id} value={id}>
										{name}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</div>
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="project-market">Market</Label>
					<Select
						value={marketFilter ?? ALL}
						onValueChange={(v) =>
							onFilter({ pmarket: v === ALL ? undefined : v })
						}
					>
						<SelectTrigger id="project-market" className="w-48">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								<SelectItem value={ALL}>All markets</SelectItem>
								{markets.map(([code, name]) => (
									<SelectItem key={code} value={code}>
										{name} ({code.toUpperCase()})
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</div>
				<p className="text-sm text-muted-foreground">
					{visible.length} of {projects.length}
				</p>
			</div>
			<p className="text-xs text-muted-foreground">
				Previews use Air's own sharing permissions. If a preview asks you to
				sign in or stays blank, use Open in Air.
			</p>
			{visible.length === 0 ? (
				<p className="text-sm text-muted-foreground">
					No projects match these filters.
				</p>
			) : (
				<ul className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
					{visible.map((project) => {
						const label = projectLabel({
							brandName: project.brandName,
							marketCodes: project.markets.map((m) => m.code),
							jiraKeys: project.jiraKeys,
						});
						return (
							<li key={project.id}>
								<Card
									ref={project.id === focusId ? focused : undefined}
									id={`project-${project.id}`}
									className={cn(
										"scroll-mt-20 gap-3 overflow-hidden pt-0",
										project.id === focusId && "ring-2 ring-ring",
									)}
								>
									<AirEmbed
										url={project.airUrl}
										title={`Air preview: ${label}`}
										className="aspect-square w-full"
									/>
									<CardHeader>
										<CardTitle className="flex flex-wrap items-center gap-2 text-base">
											<Badge variant="secondary">{project.brandName}</Badge>
											{project.markets.map((m) => (
												<Badge key={m.id} variant="outline" title={m.name}>
													{m.code.toUpperCase()}
												</Badge>
											))}
										</CardTitle>
									</CardHeader>
									<CardContent className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
										{project.jiraKeys.map((key) => {
											const href = jiraUrl(jiraBaseUrl, key);
											return href ? (
												<a
													key={key}
													href={href}
													target="_blank"
													rel="noopener noreferrer"
													className="font-mono underline-offset-4 hover:underline"
												>
													{key}
													<span className="sr-only">
														{" "}
														(opens Jira in a new tab)
													</span>
												</a>
											) : (
												<span key={key} className="font-mono">
													{key}
												</span>
											);
										})}
									</CardContent>
									<CardFooter className="flex flex-wrap gap-2">
										<Button asChild size="sm">
											<a
												href={project.airUrl}
												target="_blank"
												rel="noopener noreferrer"
											>
												<ExternalLink data-icon="inline-start" />
												Open in Air
											</a>
										</Button>
										<Button asChild size="sm" variant="outline">
											<a
												href={project.driveUrl}
												target="_blank"
												rel="noopener noreferrer"
											>
												<FolderOpen data-icon="inline-start" />
												Source files
											</a>
										</Button>
										<Button
											size="sm"
											variant="ghost"
											onClick={() => setEnlarged(project)}
											className="ml-auto"
										>
											<Maximize2 data-icon="inline-start" />
											Larger preview
										</Button>
									</CardFooter>
								</Card>
							</li>
						);
					})}
				</ul>
			)}

			<Dialog
				open={enlarged !== null}
				onOpenChange={(v) => !v && setEnlarged(null)}
			>
				<DialogContent className="sm:max-w-5xl">
					{enlarged && (
						<>
							<DialogHeader>
								<DialogTitle>
									{projectLabel({
										brandName: enlarged.brandName,
										marketCodes: enlarged.markets.map((m) => m.code),
										jiraKeys: enlarged.jiraKeys,
									})}
								</DialogTitle>
								<DialogDescription>
									Air preview. Use fullscreen in Air's player where available.
								</DialogDescription>
							</DialogHeader>
							<AirEmbed
								url={enlarged.airUrl}
								title="Air preview (large)"
								className="aspect-video w-full rounded-lg"
							/>
							<div className="flex flex-wrap gap-2">
								<Button asChild size="sm">
									<a
										href={enlarged.airUrl}
										target="_blank"
										rel="noopener noreferrer"
									>
										<ExternalLink data-icon="inline-start" />
										Open in Air
									</a>
								</Button>
								<Button asChild size="sm" variant="outline">
									<a
										href={enlarged.driveUrl}
										target="_blank"
										rel="noopener noreferrer"
									>
										<FolderOpen data-icon="inline-start" />
										Source files
									</a>
								</Button>
							</div>
						</>
					)}
				</DialogContent>
			</Dialog>
		</div>
	);
}
