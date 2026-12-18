import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Spinner } from "#/components/ui/spinner";
import { useCanModifyCheck } from "#/features/auth/use-can-modify";
import type { ProjectView } from "#/features/games/detail-types";
import { projectLabel } from "#/features/projects/links";
import { useAction } from "#/lib/use-action";
import { ConfirmAction, FormError, splitList } from "../admin-ui";
import {
	createProjectFn,
	deleteProjectFn,
	updateProjectFn,
} from "../content.functions";

type Brand = { id: string; name: string; archived: boolean };
type Market = { id: string; code: string; name: string };

export function ProjectManager({
	gameId,
	projects,
	brands,
	markets,
}: {
	gameId: string;
	projects: ProjectView[];
	brands: Brand[];
	markets: Market[];
}) {
	const [editing, setEditing] = useState<ProjectView | "new" | null>(null);
	const remove = useAction(deleteProjectFn, { success: "Project deleted" });
	const canModify = useCanModifyCheck();
	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-center gap-2">
				<p className="flex-1 text-sm text-muted-foreground">
					Each project needs a brand, at least one market and Jira ID, an Air
					link, and a Drive source link.
				</p>
				<Button onClick={() => setEditing("new")}>
					<Plus data-icon="inline-start" />
					New project
				</Button>
			</div>
			<FormError error={remove.error} />
			{projects.length === 0 ? (
				<p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
					No projects yet.
				</p>
			) : (
				<ul className="flex flex-col divide-y rounded-xl border">
					{projects.map((p) => {
						const label = projectLabel({
							brandName: p.brandName,
							marketCodes: p.markets.map((m) => m.code),
							jiraKeys: p.jiraKeys,
						});
						return (
							<li key={p.id} className="flex flex-wrap items-center gap-2 p-3">
								<div className="min-w-48 flex-1">
									<p className="text-sm font-medium">{label}</p>
									<p className="flex flex-wrap gap-3 text-xs text-muted-foreground">
										<a
											href={p.airUrl}
											target="_blank"
											rel="noopener noreferrer"
											className="inline-flex items-center gap-1 hover:underline"
										>
											Air <ExternalLink className="size-3" aria-hidden="true" />
										</a>
										<a
											href={p.driveUrl}
											target="_blank"
											rel="noopener noreferrer"
											className="inline-flex items-center gap-1 hover:underline"
										>
											Source files{" "}
											<ExternalLink className="size-3" aria-hidden="true" />
										</a>
									</p>
								</div>
								{canModify(p.createdBy) && (
									<>
										<Button
											size="icon-sm"
											variant="ghost"
											aria-label={`Edit ${label}`}
											onClick={() => setEditing(p)}
										>
											<Pencil />
										</Button>
										<ConfirmAction
											trigger={
												<Button
													size="icon-sm"
													variant="ghost"
													aria-label={`Delete ${label}`}
												>
													<Trash2 />
												</Button>
											}
											title="Delete this project?"
											description={`${label}. The Air and Drive files themselves are not affected.`}
											onConfirm={() => remove.run({ id: p.id })}
										/>
									</>
								)}
							</li>
						);
					})}
				</ul>
			)}
			{editing && (
				<ProjectDialog
					gameId={gameId}
					project={editing === "new" ? null : editing}
					brands={brands}
					markets={markets}
					onClose={() => setEditing(null)}
				/>
			)}
		</div>
	);
}

function ProjectDialog({
	gameId,
	project,
	brands,
	markets,
	onClose,
}: {
	gameId: string;
	project: ProjectView | null;
	brands: Brand[];
	markets: Market[];
	onClose: () => void;
}) {
	const create = useAction(createProjectFn, { success: "Project created" });
	const update = useAction(updateProjectFn, { success: "Project saved" });
	const current = project ? update : create;
	const [brandId, setBrandId] = useState(project?.brandId ?? "");
	const [marketIds, setMarketIds] = useState<string[]>(
		project?.markets.map((m) => m.id) ?? [],
	);
	const [jira, setJira] = useState(project?.jiraKeys.join(", ") ?? "");
	const [airUrl, setAirUrl] = useState(project?.airUrl ?? "");
	const [driveUrl, setDriveUrl] = useState(project?.driveUrl ?? "");
	const choices = brands.filter(
		(b) => !b.archived || b.id === project?.brandId,
	);

	async function submit(e: FormEvent) {
		e.preventDefault();
		const data = {
			brandId,
			marketIds,
			jiraKeys: splitList(jira),
			airUrl,
			driveUrl,
		};
		const result = project
			? await update.run({
					...data,
					id: project.id,
					revision: project.revision,
				})
			: await create.run({ ...data, gameId });
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-2xl">
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>
							{project ? "Edit project" : "New project"}
						</DialogTitle>
						<DialogDescription>
							No title needed — the label is built from brand, markets, and Jira
							IDs.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="project-brand-select">Brand</FieldLabel>
							<Select value={brandId} onValueChange={setBrandId} required>
								<SelectTrigger id="project-brand-select" className="w-full">
									<SelectValue
										placeholder={
											choices.length ? "Choose a brand" : "Add a brand first"
										}
									/>
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{choices.map((b) => (
											<SelectItem key={b.id} value={b.id}>
												{b.name}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						<FieldSet>
							<FieldLegend variant="label">Markets</FieldLegend>
							<FieldDescription>
								Independent of the market top-games lists.
							</FieldDescription>
							<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
								{markets.map((m) => (
									<Field key={m.id} orientation="horizontal">
										<Checkbox
											id={`pm-${m.id}`}
											checked={marketIds.includes(m.id)}
											onCheckedChange={(checked) =>
												setMarketIds((ids) =>
													checked === true
														? [...ids, m.id]
														: ids.filter((x) => x !== m.id),
												)
											}
										/>
										<FieldLabel htmlFor={`pm-${m.id}`} className="font-normal">
											{m.name}{" "}
											<Badge variant="outline">{m.code.toUpperCase()}</Badge>
										</FieldLabel>
									</Field>
								))}
							</div>
						</FieldSet>
						<Field>
							<FieldLabel htmlFor="project-jira">Jira task IDs</FieldLabel>
							<Input
								id="project-jira"
								value={jira}
								onChange={(e) => setJira(e.target.value)}
								required
								placeholder="ADD-14590, ADD-14591"
							/>
							<FieldDescription>
								Comma-separated. add14590 and ADD 14590 are normalized to
								ADD-14590.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor="project-air">Air share link</FieldLabel>
							<Input
								id="project-air"
								type="url"
								value={airUrl}
								onChange={(e) => setAirUrl(e.target.value)}
								required
								placeholder="https://app.air.inc/…"
							/>
							<FieldDescription>
								Prefer an individual asset share link for a single video.
								Sharing must be enabled in Air; Bedlam never changes Air
								permissions.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor="project-drive">
								Source files (Google Drive)
							</FieldLabel>
							<Input
								id="project-drive"
								type="url"
								value={driveUrl}
								onChange={(e) => setDriveUrl(e.target.value)}
								required
								placeholder="https://drive.google.com/…"
							/>
						</Field>
					</FieldGroup>
					<FormError error={current.error} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button
							type="submit"
							disabled={current.pending || !brandId || marketIds.length === 0}
						>
							{current.pending && <Spinner data-icon="inline-start" />}
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
