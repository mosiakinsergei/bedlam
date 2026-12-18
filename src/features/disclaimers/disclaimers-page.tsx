import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import { Ban, Download, Info, Landmark, Search, Settings2 } from "lucide-react";
import { useMemo, useState } from "react";
import { MarketFlag } from "#/components/market-flag";
import { Alert, AlertDescription, AlertTitle } from "#/components/ui/alert";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "#/components/ui/empty";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "#/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { PageHeader } from "#/features/admin/admin-ui";
import type {
	LibraryBadge,
	LibraryMarket,
} from "#/server/db/disclaimer-library.server";
import {
	type BrandOption,
	brandOptions,
	type Card,
	cardsFor,
	marketHaystack,
	type TextBlock,
	variantLabel,
	winLines,
} from "./compose";
import { CopyButton, useCanCopyImages } from "./copy";
import { BrandTextEditor, OfferEditor } from "./editors";

const api = getRouteApi("/_app/disclaimers");

type Data = ReturnType<typeof api.useLoaderData>;

/**
 * Every market's approved offers, disclaimers and badges, to copy into
 * work made outside Bedlam. One market at a time, picked from a list that
 * filters as you type; the brand matters only where a brand has its own.
 */
export function DisclaimersPage() {
	const data = api.useLoaderData();
	const search = api.useSearch();
	const navigate = useNavigate({ from: "/disclaimers" });
	const [query, setQuery] = useState("");

	const haystacks = useMemo(
		() =>
			new Map(data.markets.map((m) => [m.id, marketHaystack(m, data.brands)])),
		[data],
	);
	const q = query.trim().toLowerCase();
	const visible = q
		? data.markets.filter((m) => haystacks.get(m.id)?.includes(q))
		: data.markets;
	const market =
		data.markets.find((m) => m.code === search.geo) ?? data.markets[0] ?? null;

	if (!market)
		return (
			<div className="p-4 md:p-6">
				<Empty className="border">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<Landmark />
						</EmptyMedia>
						<EmptyTitle>No markets yet</EmptyTitle>
						<EmptyDescription>
							An admin adds markets and their disclaimers under Admin.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			</div>
		);

	return (
		<div className="flex flex-col gap-6 p-4 md:p-6">
			<PageHeader
				title="Disclaimers"
				description="The approved offer, disclaimer and badges for every market, the same ones campaigns use. Copy them into anything you make outside Bedlam."
				actions={
					data.isAdmin && (
						<Button asChild variant="outline" size="sm">
							<Link to="/admin/compliance">
								<Settings2 data-icon="inline-start" />
								Compliance
							</Link>
						</Button>
					)
				}
			/>
			<div className="grid gap-6 md:grid-cols-[14rem_minmax(0,1fr)] md:items-start">
				<nav
					aria-label="Markets"
					className="flex min-w-0 flex-col gap-2 md:sticky md:top-20"
				>
					<InputGroup>
						<InputGroupAddon>
							<Search />
						</InputGroupAddon>
						<InputGroupInput
							type="search"
							value={query}
							placeholder="Market, brand or words"
							aria-label="Find a market"
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter" && visible[0])
									void navigate({
										search: { geo: visible[0].code },
										replace: true,
									});
							}}
						/>
					</InputGroup>
					{visible.length === 0 ? (
						<p className="px-2 py-1 text-sm text-muted-foreground">
							No market matches “{query.trim()}”.
						</p>
					) : (
						<ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:overflow-visible md:px-0 md:pb-0">
							{visible.map((m) => (
								<li key={m.id} className="shrink-0">
									<MarketLink market={m} active={m.id === market.id} />
								</li>
							))}
						</ul>
					)}
				</nav>
				<MarketPanel key={market.id} data={data} market={market} />
			</div>
		</div>
	);
}

/** Whether a market has anything to copy yet. */
const isEmpty = (m: LibraryMarket) =>
	m.texts.length === 0 && m.offers.length === 0 && m.badges.length === 0;

function MarketLink({
	market,
	active,
}: {
	market: LibraryMarket;
	active: boolean;
}) {
	return (
		<Link
			to="/disclaimers"
			search={{ geo: market.code }}
			replace
			aria-current={active ? "page" : undefined}
			className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:border-transparent aria-[current=page]:bg-accent aria-[current=page]:font-medium md:h-8 md:border-transparent md:px-2"
		>
			<MarketFlag code={market.code} />
			<span className="truncate">{market.name}</span>
			<span className="ml-auto pl-2 text-xs text-muted-foreground uppercase">
				{market.code}
			</span>
			{isEmpty(market) && <span className="sr-only">(nothing yet)</span>}
		</Link>
	);
}

function MarketPanel({ data, market }: { data: Data; market: LibraryMarket }) {
	const search = api.useSearch();
	const options = brandOptions(market, data.brands);
	const brand: BrandOption | null =
		options.find((o) => o.slug === search.brand) ?? options[0] ?? null;
	const cards = cardsFor(market, brand?.id ?? null);
	const nothing = isEmpty(market);

	return (
		<section
			aria-labelledby="market-name"
			className="flex min-w-0 flex-col gap-5"
		>
			<header className="flex flex-wrap items-center gap-x-4 gap-y-3">
				<h2
					id="market-name"
					className="flex items-center gap-2.5 text-lg font-semibold"
				>
					<MarketFlag code={market.code} className="h-4 w-6" />
					{market.name}
					<span className="text-sm font-normal text-muted-foreground uppercase">
						{market.code}
					</span>
				</h2>
				{options.length > 0 && <BrandPicker options={options} brand={brand} />}
			</header>

			{market.noWelcomeOffer && (
				<Alert>
					<Ban />
					<AlertTitle>No welcome offer allowed in {market.name}</AlertTitle>
					<AlertDescription>
						No bonus, free spins or deposit match in any ad. Use the disclaimer
						below on everything.
					</AlertDescription>
				</Alert>
			)}

			{nothing ? (
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>Nothing recorded for {market.name} yet</EmptyTitle>
						<EmptyDescription>
							{data.isAdmin
								? "Add its badges and disclaimers under Compliance."
								: "Ask an admin to add its badges and disclaimers."}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<>
					<Badges
						market={market}
						aiLabel={market.usesAiLabel ? data.aiLabel : null}
					/>
					<WinOnSlot market={market} />
					<div className="grid gap-4 xl:grid-cols-2">
						{cards.map((card) => (
							<OfferCard
								key={card.kind}
								card={card}
								market={market}
								brand={brand}
								brands={data.brands}
								isAdmin={data.isAdmin}
							/>
						))}
					</div>
				</>
			)}
		</section>
	);
}

/** The brands with their own texts or offers here, then every other brand. */
function BrandPicker({
	options,
	brand,
}: {
	options: BrandOption[];
	brand: BrandOption | null;
}) {
	const navigate = useNavigate({ from: "/disclaimers" });
	return (
		<ToggleGroup
			type="single"
			variant="outline"
			size="sm"
			value={brand?.slug ?? ""}
			onValueChange={(slug) =>
				slug &&
				void navigate({
					search: (s) => ({ ...s, brand: slug }),
					replace: true,
				})
			}
			aria-label="Brand"
			className="flex-wrap"
		>
			{options.map((o) => (
				<ToggleGroupItem key={o.slug} value={o.slug} className="px-3">
					{o.name}
				</ToggleGroupItem>
			))}
		</ToggleGroup>
	);
}

/** Transparency shows as a checkerboard, as in the library. */
const CHECKER =
	"bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]";

function Badges({
	market,
	aiLabel,
}: {
	market: LibraryMarket;
	aiLabel: Data["aiLabel"];
}) {
	const canCopy = useCanCopyImages();
	if (market.badges.length === 0 && !aiLabel)
		return (
			<p className="text-sm text-muted-foreground">
				{market.name} has no badges; the disclaimer text is enough.
			</p>
		);
	return (
		<div className="flex flex-col gap-2">
			<h3 className="text-sm font-medium">
				Badges{" "}
				<span className="font-normal text-muted-foreground">
					· all of them, in this order, next to the disclaimer
				</span>
			</h3>
			<ul className="flex flex-wrap gap-3">
				{market.badges.map((b) => (
					<BadgeTile key={b.id} badge={b} canCopy={canCopy} />
				))}
				{aiLabel && (
					<BadgeTile
						canCopy={canCopy}
						badge={{
							id: "ai-label",
							label: "AI label",
							filename: aiLabel.filename,
							width: null,
							height: null,
							previewUrl: aiLabel.previewUrl,
							downloadUrl: aiLabel.downloadUrl,
						}}
						hint="Only when the art shows a face that could pass for a real person. It goes before the badges."
					/>
				)}
			</ul>
		</div>
	);
}

/** The win amount a slot in an ad may show here, per channel. */
function WinOnSlot({ market }: { market: LibraryMarket }) {
	const lines = winLines(market);
	return (
		<div className="flex flex-col gap-2">
			<h3 className="text-sm font-medium">
				Win on the slot{" "}
				<span className="font-normal text-muted-foreground">
					· the amount a slot in an ad may show
				</span>
			</h3>
			<ul className="flex flex-wrap gap-3">
				{lines.map((l) => (
					<li
						key={l.channels.join()}
						className="flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2"
					>
						<div className="flex gap-1">
							{l.channels.map((c) => (
								<Badge key={c} variant="secondary">
									{c}
								</Badge>
							))}
						</div>
						<span
							className={
								l.showsWin
									? "text-sm font-semibold"
									: "flex items-center gap-1.5 text-sm font-semibold"
							}
						>
							{!l.showsWin && (
								<Ban className="size-4 text-muted-foreground" aria-hidden />
							)}
							{l.text}
						</span>
					</li>
				))}
			</ul>
			{market.winWithinOffer && !market.noWelcomeOffer && (
				<p className="text-xs text-muted-foreground">
					A win never shows more than the welcome offer.
				</p>
			)}
		</div>
	);
}

function BadgeTile({
	badge,
	canCopy,
	hint,
}: {
	badge: LibraryBadge;
	canCopy: boolean;
	hint?: string;
}) {
	return (
		<li className="flex w-36 flex-col gap-1.5">
			<div
				className={`flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border ${CHECKER}`}
			>
				{badge.previewUrl ? (
					<img
						src={badge.previewUrl}
						alt={badge.label}
						loading="lazy"
						className="size-full object-contain p-3"
					/>
				) : (
					<span className="px-2 text-center text-xs text-muted-foreground">
						{badge.filename}
					</span>
				)}
			</div>
			<div className="flex items-center gap-1">
				<span className="min-w-0 flex-1 truncate text-xs" title={badge.label}>
					{badge.label}
				</span>
				{hint && (
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								type="button"
								variant="ghost"
								size="icon-sm"
								aria-label={`When to use the ${badge.label}`}
							>
								<Info />
							</Button>
						</TooltipTrigger>
						<TooltipContent className="max-w-60">{hint}</TooltipContent>
					</Tooltip>
				)}
				{canCopy && badge.previewUrl && (
					<CopyButton
						what={badge.label}
						imageUrl={badge.previewUrl}
						iconOnly
						variant="ghost"
					/>
				)}
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							asChild
							variant="ghost"
							size="icon-sm"
							aria-label={`Download ${badge.label}`}
						>
							<a href={badge.downloadUrl} download={badge.filename}>
								<Download />
							</a>
						</Button>
					</TooltipTrigger>
					<TooltipContent>Download</TooltipContent>
				</Tooltip>
			</div>
		</li>
	);
}

function OfferCard({
	card,
	market,
	brand,
	brands,
	isAdmin,
}: {
	card: Card;
	market: LibraryMarket;
	brand: BrandOption | null;
	brands: { id: string; name: string }[];
	isAdmin: boolean;
}) {
	const [variant, setVariant] = useState(card.texts[0]?.variant ?? "default");
	const text: TextBlock | undefined =
		card.texts.find((t) => t.variant === variant) ?? card.texts[0];
	const offer = card.offer;
	const brandName = (id: string | null) =>
		brands.find((b) => b.id === id)?.name ?? null;
	const namedBrand = brand?.id ? { id: brand.id, name: brand.name } : null;
	// Which channel's text a brand's own replaces; sport's own terms are the offer's.
	const channel =
		card.kind === "none" ? "osmm" : card.kind === "pgm" ? null : "psmm";

	return (
		<article
			aria-labelledby={`card-${card.kind}`}
			className="flex flex-col gap-4 rounded-xl border bg-card p-4"
		>
			<header className="flex flex-wrap items-start gap-2">
				<div className="min-w-0 flex-1">
					<h3 id={`card-${card.kind}`} className="font-semibold">
						{card.title}
					</h3>
					<p className="text-xs text-muted-foreground">{card.usage}</p>
				</div>
				<div className="flex gap-1">
					{card.channels.map((c) => (
						<Badge key={c} variant="secondary">
							{c}
						</Badge>
					))}
				</div>
			</header>

			{card.product && (
				<div className="flex flex-col gap-2">
					<div className="flex min-h-8 items-center gap-2">
						<h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
							Offer
						</h4>
						{offer?.brandId && (
							<Badge variant="outline">{brandName(offer.brandId)}</Badge>
						)}
						<div className="ml-auto flex items-center gap-1">
							{isAdmin && (
								<OfferEditor
									marketId={market.id}
									marketName={market.name}
									brand={namedBrand}
									product={card.product}
									offer={offer}
								/>
							)}
							{offer && <CopyButton what="Offer" text={offer.offer} />}
						</div>
					</div>
					{offer ? (
						<p className="rounded-lg bg-muted/50 px-3 py-2.5 text-base font-semibold whitespace-pre-line">
							{offer.offer}
						</p>
					) : (
						<p className="rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground">
							No offer text recorded for{" "}
							{namedBrand ? `${namedBrand.name} in ` : ""}
							{market.name}.
						</p>
					)}
					{offer?.note && (
						<Alert>
							<Info />
							<AlertDescription>{offer.note}</AlertDescription>
						</Alert>
					)}
				</div>
			)}

			<div className="flex flex-col gap-2">
				<div className="flex min-h-8 flex-wrap items-center gap-2">
					<h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
						Disclaimer
					</h4>
					{text?.own && namedBrand && (
						<Badge variant="outline">{namedBrand.name}'s own</Badge>
					)}
					{card.ownTerms && <Badge variant="outline">Sport terms</Badge>}
					<div className="ml-auto flex items-center gap-1">
						{isAdmin && namedBrand && channel && text && !card.ownTerms && (
							<BrandTextEditor
								marketId={market.id}
								marketName={market.name}
								brand={namedBrand}
								channel={channel}
								variant={text.variant}
								current={text.body}
								own={text.own}
							/>
						)}
						{text && <CopyButton what="Disclaimer" text={text.body} />}
					</div>
				</div>
				{card.texts.length > 1 && (
					<ToggleGroup
						type="single"
						variant="outline"
						size="sm"
						value={text?.variant}
						onValueChange={(v) => v && setVariant(v)}
						aria-label="Language"
						className="self-start"
					>
						{card.texts.map((t) => (
							<ToggleGroupItem
								key={t.variant}
								value={t.variant}
								className="px-3"
							>
								{variantLabel(t.variant)}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
				)}
				{text ? (
					<p className="rounded-lg bg-muted/50 px-3 py-2.5 text-sm leading-relaxed whitespace-pre-line">
						{text.body}
					</p>
				) : (
					<p className="rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground">
						No approved disclaimer yet.
						{isAdmin && " Add it under Compliance."}
					</p>
				)}
			</div>

			{offer && text && (
				<div className="mt-auto flex justify-end border-t pt-3">
					<CopyButton
						what="Offer and disclaimer"
						label="Copy offer + disclaimer"
						text={`${offer.offer}\n\n${text.body}`}
						variant="secondary"
					/>
				</div>
			)}
		</article>
	);
}
