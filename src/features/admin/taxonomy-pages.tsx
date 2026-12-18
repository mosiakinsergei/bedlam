import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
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
import { Spinner } from "#/components/ui/spinner";
import { useAction } from "#/lib/use-action";
import { ConfirmAction, FormError, PageHeader, splitList } from "./admin-ui";
import {
	createBrandFn,
	createMarketFn,
	createProviderFn,
	deleteBrandFn,
	deleteMarketFn,
	deleteProviderFn,
	updateBrandFn,
	updateMarketFn,
	updateProviderFn,
} from "./catalog.functions";

const providersApi = getRouteApi("/_app/admin/providers");
const brandsApi = getRouteApi("/_app/admin/brands/");

function SaveButton({
	pending,
	children = "Save",
}: {
	pending: boolean;
	children?: React.ReactNode;
}) {
	return (
		<Button type="submit" disabled={pending}>
			{pending && <Spinner data-icon="inline-start" />}
			{children}
		</Button>
	);
}

// Providers -----------------------------------------------------------------

export function ProvidersPage() {
	const { providers } = providersApi.useLoaderData();
	const [editing, setEditing] = useState<
		(typeof providers)[number] | "new" | null
	>(null);
	const remove = useAction(deleteProviderFn, { success: "Provider deleted" });
	return (
		<>
			<PageHeader
				title="Providers"
				description="Game studios. A provider can't be deleted while games use it."
				actions={
					<Button onClick={() => setEditing("new")}>
						<Plus data-icon="inline-start" />
						New provider
					</Button>
				}
			/>
			<FormError error={remove.error} />
			<ul className="flex flex-col divide-y rounded-xl border">
				{providers.length === 0 && (
					<li className="p-3 text-sm text-muted-foreground">
						No providers yet.
					</li>
				)}
				{providers.map((p) => (
					<li key={p.id} className="flex flex-wrap items-center gap-3 p-3">
						<div className="min-w-40 flex-1">
							<p className="font-medium">{p.name}</p>
							<p className="text-xs text-muted-foreground">
								{p.gameCount} {p.gameCount === 1 ? "game" : "games"}
								{p.aliases.length > 0 && ` · aliases: ${p.aliases.join(", ")}`}
							</p>
						</div>
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={`Edit ${p.name}`}
							onClick={() => setEditing(p)}
						>
							<Pencil />
						</Button>
						<ConfirmAction
							trigger={
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Delete ${p.name}`}
								>
									<Trash2 />
								</Button>
							}
							title={`Delete ${p.name}?`}
							description="This only works when no games use this provider."
							onConfirm={() => remove.run({ id: p.id })}
						/>
					</li>
				))}
			</ul>
			{editing && (
				<ProviderDialog
					provider={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
				/>
			)}
		</>
	);
}

function ProviderDialog({
	provider,
	onClose,
}: {
	provider: {
		id: string;
		name: string;
		aliases: string[];
		revision: number;
	} | null;
	onClose: () => void;
}) {
	const create = useAction(createProviderFn, { success: "Provider created" });
	const update = useAction(updateProviderFn, { success: "Provider saved" });
	const action = provider ? update : create;
	const [name, setName] = useState(provider?.name ?? "");
	const [aliases, setAliases] = useState(provider?.aliases.join(", ") ?? "");

	async function submit(e: FormEvent) {
		e.preventDefault();
		const data = { name, aliases: splitList(aliases) };
		const result = provider
			? await update.run({
					...data,
					id: provider.id,
					revision: provider.revision,
				})
			: await create.run(data);
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>
							{provider ? "Edit provider" : "New provider"}
						</DialogTitle>
						<DialogDescription>
							Aliases help search find alternative spellings.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="provider-name">Name</FieldLabel>
							<Input
								id="provider-name"
								value={name}
								onChange={(e) => setName(e.target.value)}
								required
								maxLength={120}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="provider-aliases">Aliases</FieldLabel>
							<Input
								id="provider-aliases"
								value={aliases}
								onChange={(e) => setAliases(e.target.value)}
							/>
							<FieldDescription>
								Comma-separated, e.g. PP, Pragmatic.
							</FieldDescription>
						</Field>
					</FieldGroup>
					<FormError error={action.error} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<SaveButton pending={action.pending} />
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

// Brands --------------------------------------------------------------------

export function BrandsPage() {
	const { brands, markets } = brandsApi.useLoaderData();
	const [editing, setEditing] = useState<
		(typeof brands)[number] | "new" | null
	>(null);
	const remove = useAction(deleteBrandFn, { success: "Brand deleted" });
	return (
		<>
			<PageHeader
				title="Brands"
				description="Each brand's logos, fonts, text styles and copy examples. Archive brands that are no longer active instead of deleting them."
				actions={
					<Button onClick={() => setEditing("new")}>
						<Plus data-icon="inline-start" />
						New brand
					</Button>
				}
			/>
			<FormError error={remove.error} />
			<ul className="flex flex-col divide-y rounded-xl border">
				{brands.length === 0 && (
					<li className="p-3 text-sm text-muted-foreground">No brands yet.</li>
				)}
				{brands.map((b) => (
					<li key={b.id} className="flex flex-wrap items-center gap-3 p-3">
						<Link
							to="/admin/brands/$brandId"
							params={{ brandId: b.id }}
							className="group flex min-w-40 flex-1 items-center gap-2 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
						>
							<span className="min-w-0 flex-1">
								<span className="block font-medium group-hover:underline">
									{b.name}{" "}
									{b.archived && <Badge variant="secondary">Archived</Badge>}
								</span>
								<span className="block text-xs text-muted-foreground">
									{b.projectCount} projects · {b.files} kit files · {b.styles}{" "}
									text styles
								</span>
							</span>
							<ChevronRight
								className="size-4 text-muted-foreground"
								aria-hidden="true"
							/>
						</Link>
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={`Edit ${b.name}`}
							onClick={() => setEditing(b)}
						>
							<Pencil />
						</Button>
						<ConfirmAction
							trigger={
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Delete ${b.name}`}
								>
									<Trash2 />
								</Button>
							}
							title={`Delete ${b.name}?`}
							description="This only works when no projects use this brand."
							onConfirm={() => remove.run({ id: b.id })}
						/>
					</li>
				))}
			</ul>
			{editing && (
				<BrandDialog
					brand={editing === "new" ? null : editing}
					markets={markets}
					onClose={() => setEditing(null)}
				/>
			)}
		</>
	);
}

export function BrandDialog({
	brand,
	markets,
	onClose,
}: {
	brand: {
		id: string;
		name: string;
		archived: boolean;
		revision: number;
		marketIds?: string[];
	} | null;
	/** Every market, to tick the brand's; without it the markets stay as they are. */
	markets?: { id: string; name: string }[];
	onClose: () => void;
}) {
	const create = useAction(createBrandFn, { success: "Brand created" });
	const update = useAction(updateBrandFn, { success: "Brand saved" });
	const action = brand ? update : create;
	const [name, setName] = useState(brand?.name ?? "");
	const [archived, setArchived] = useState(brand?.archived ?? false);
	const [marketIds, setMarketIds] = useState<string[]>(brand?.marketIds ?? []);
	const toggleMarket = (id: string, on: boolean) =>
		setMarketIds((ids) =>
			on ? [...ids.filter((x) => x !== id), id] : ids.filter((x) => x !== id),
		);

	async function submit(e: FormEvent) {
		e.preventDefault();
		const result = brand
			? await update.run({
					id: brand.id,
					revision: brand.revision,
					name,
					archived,
					...(markets && { marketIds }),
				})
			: await create.run({ name, ...(markets && { marketIds }) });
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>{brand ? "Edit brand" : "New brand"}</DialogTitle>
						<DialogDescription>Brand names must be unique.</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="brand-name">Name</FieldLabel>
							<Input
								id="brand-name"
								value={name}
								onChange={(e) => setName(e.target.value)}
								required
								maxLength={120}
							/>
						</Field>
						{markets && markets.length > 0 && (
							<FieldSet>
								<FieldLegend variant="label">Markets</FieldLegend>
								<FieldDescription>
									Where the brand runs. New campaigns list these first and
									preselect a brand's only market; every market stays
									selectable.
								</FieldDescription>
								<div className="grid grid-cols-2 gap-2">
									{markets.map((m) => (
										<Field key={m.id} orientation="horizontal">
											<Checkbox
												id={`brand-market-${m.id}`}
												checked={marketIds.includes(m.id)}
												onCheckedChange={(v) => toggleMarket(m.id, v === true)}
											/>
											<FieldLabel htmlFor={`brand-market-${m.id}`}>
												{m.name}
											</FieldLabel>
										</Field>
									))}
								</div>
							</FieldSet>
						)}
						{brand && (
							<Field orientation="horizontal">
								<Checkbox
									id="brand-archived"
									checked={archived}
									onCheckedChange={(v) => setArchived(v === true)}
								/>
								<FieldLabel htmlFor="brand-archived">
									Archived (hidden from new projects)
								</FieldLabel>
							</Field>
						)}
					</FieldGroup>
					<FormError error={action.error} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<SaveButton pending={action.pending} />
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

// Markets -------------------------------------------------------------------

export function MarketDialog({
	market,
	onClose,
}: {
	market: { id: string; code: string; name: string; revision: number } | null;
	onClose: () => void;
}) {
	const create = useAction(createMarketFn, { success: "Market created" });
	const update = useAction(updateMarketFn, { success: "Market saved" });
	const action = market ? update : create;
	const [code, setCode] = useState(market?.code ?? "");
	const [name, setName] = useState(market?.name ?? "");

	async function submit(e: FormEvent) {
		e.preventDefault();
		const result = market
			? await update.run({
					id: market.id,
					revision: market.revision,
					code,
					name,
				})
			: await create.run({ code, name });
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>{market ? "Edit market" : "New market"}</DialogTitle>
						<DialogDescription>
							The code appears in URLs and badges, e.g. UK or DE.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="market-code">Code</FieldLabel>
							<Input
								id="market-code"
								value={code}
								onChange={(e) => setCode(e.target.value)}
								required
								maxLength={32}
								pattern="[A-Za-z0-9\-]{1,32}"
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="market-name">Name</FieldLabel>
							<Input
								id="market-name"
								value={name}
								onChange={(e) => setName(e.target.value)}
								required
								maxLength={120}
							/>
						</Field>
					</FieldGroup>
					<FormError error={action.error} />
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<SaveButton pending={action.pending} />
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function useDeleteMarket() {
	return useAction(deleteMarketFn, { success: "Market deleted" });
}
