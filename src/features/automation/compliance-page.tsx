import { getRouteApi } from "@tanstack/react-router";
import { RotateCcw, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "#/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "#/components/ui/field";
import { Slider } from "#/components/ui/slider";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { FormError, PageHeader } from "#/features/admin/admin-ui";
import { MarketRulesEditor } from "#/features/compliance/market-rules-editor";
import { NO_RULES } from "#/features/compliance/rules";
import { useAction } from "#/lib/use-action";
import {
	BADGE_FORMATS,
	BADGE_SIZE,
	type BadgeSizes as Sizes,
} from "./badge-sizes";
import {
	deleteComplianceFileFn,
	moveComplianceFileFn,
	setBadgeSizesFn,
	setMarketAiLabelFn,
	updateComplianceFileFn,
} from "./compliance.functions";
import { Disclaimers } from "./disclaimers";
import { FileSection, UploadButton } from "./kit-files";
import { WinLimits } from "./win-limits-editor";

const api = getRouteApi("/_app/admin/compliance");

/** Badges, win limits and disclaimers per market, and the shared AI label. */
export function CompliancePage() {
	const { markets, maxUploadBytes, winLimits, rules } = api.useLoaderData();
	return (
		<>
			<PageHeader
				title="Compliance"
				description="Each market's badges, on-screen win limits and disclaimers, and the AI label European markets share. Every brand advertising in a market uses the same ones. Add markets under Markets."
			/>
			<AiLabel />
			{markets.length === 0 && (
				<p className="rounded-xl border p-4 text-sm text-muted-foreground">
					No markets yet.
				</p>
			)}
			<div className="flex flex-col gap-8">
				{markets.map((market) => (
					<section
						key={market.id}
						aria-labelledby={`market-${market.id}`}
						className="flex flex-col gap-5 rounded-xl border p-4"
					>
						<h2 id={`market-${market.id}`} className="text-base font-semibold">
							{market.name}{" "}
							<span className="font-normal text-muted-foreground uppercase">
								{market.code}
							</span>
						</h2>
						<MarketAiLabel
							marketId={market.id}
							on={market.usesAiLabel}
							name={market.name}
						/>
						<FileSection
							kind="badge"
							files={market.badges}
							uploadUrl={`/api/markets/${market.id}/compliance-files`}
							maxUploadBytes={maxUploadBytes}
							renameFn={updateComplianceFileFn}
							deleteFn={deleteComplianceFileFn}
							moveFn={moveComplianceFileFn}
							deleteHint="The badge is removed from storage and from every ad in this market."
							headingLevel="h3"
						/>
						{(market.badges.length > 0 || market.usesAiLabel) && (
							<BadgeSizes marketId={market.id} saved={market.badgeSizes} />
						)}
						<WinLimits
							marketId={market.id}
							limits={winLimits.filter((l) => l.marketId === market.id)}
						/>
						<MarketRulesEditor
							marketId={market.id}
							saved={rules.find((r) => r.marketId === market.id) ?? NO_RULES}
							revision={
								rules.find((r) => r.marketId === market.id)?.revision ?? 0
							}
						/>
						<div className="flex flex-col gap-3">
							<h3 className="text-sm font-semibold">Disclaimers</h3>
							<Disclaimers market={market} disclaimers={market.disclaimers} />
						</div>
					</section>
				))}
			</div>
		</>
	);
}

/** The one AI label image every European market shows when switched on. */
function AiLabel() {
	const { aiLabel, maxUploadBytes } = api.useLoaderData();
	return (
		<section
			aria-labelledby="ai-label"
			className="flex flex-wrap items-center gap-4 rounded-xl border p-4"
		>
			<div className="flex size-20 items-center justify-center overflow-hidden rounded-md bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]">
				{aiLabel?.previewUrl ? (
					<img
						src={aiLabel.previewUrl}
						alt="AI label"
						className="size-full object-contain p-2"
					/>
				) : (
					<span className="text-xs text-muted-foreground">None</span>
				)}
			</div>
			<div className="min-w-0 flex-1">
				<h2 id="ai-label" className="text-sm font-semibold">
					AI label
				</h2>
				<p className="text-xs text-muted-foreground">
					One image for every European market. A campaign switches it on when
					its art shows a face that could pass for a real person; it then shows
					before the market's badges on the static ads and the videos.
				</p>
			</div>
			<UploadButton
				url="/api/compliance/ai-label"
				kind="badge"
				single
				replace={Boolean(aiLabel)}
				maxUploadBytes={maxUploadBytes}
			/>
		</section>
	);
}

function MarketAiLabel({
	marketId,
	on,
	name,
}: {
	marketId: string;
	on: boolean;
	name: string;
}) {
	const save = useAction(setMarketAiLabelFn, { success: "Saved" });
	const id = `ai-label-${marketId}`;
	return (
		<div className="flex flex-col gap-1">
			<Field orientation="horizontal">
				<Switch
					id={id}
					checked={on}
					disabled={save.pending}
					onCheckedChange={(checked) =>
						void save.run({ marketId, on: checked })
					}
				/>
				<FieldLabel htmlFor={id}>Uses the AI label</FieldLabel>
			</Field>
			<FieldDescription>
				European markets. Campaigns in {name} can then switch the AI label on.
			</FieldDescription>
			<FormError error={save.error} />
		</div>
	);
}

/**
 * How large the market's badges (and the AI label) show in each ad format,
 * for when the template's size looks wrong in one of them. Static ads and
 * videos both follow it.
 */
function BadgeSizes({ marketId, saved }: { marketId: string; saved: Sizes }) {
	const [sizes, setSizes] = useState<Sizes>(saved);
	const savedJson = JSON.stringify(saved);
	// After a save (or someone else's), start again from what is stored.
	useEffect(() => setSizes(JSON.parse(savedJson)), [savedJson]);
	const save = useAction(setBadgeSizesFn, { success: "Badge sizes saved" });
	const dirty = JSON.stringify(sizes) !== savedJson;
	return (
		<div className="flex flex-col gap-3">
			<div>
				<h3 className="text-sm font-semibold">Badge size</h3>
				<p className="text-xs text-muted-foreground">
					Per format, as a share of the size the template picks. The disclaimer
					text makes room. Static ads and videos both use it.
				</p>
			</div>
			<div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
				{BADGE_FORMATS.map((f) => {
					const value = sizes[f.id] ?? BADGE_SIZE.value;
					const id = `badge-size-${marketId}-${f.id}`;
					return (
						<Field key={f.id}>
							<div className="flex items-center justify-between gap-2">
								<FieldLabel id={id}>{f.label}</FieldLabel>
								<span className="text-sm tabular-nums text-muted-foreground">
									{Math.round(value * 100)}%
								</span>
							</div>
							<Slider
								aria-labelledby={id}
								min={BADGE_SIZE.min}
								max={BADGE_SIZE.max}
								step={BADGE_SIZE.step}
								value={[value]}
								disabled={save.pending}
								onValueChange={([v]) =>
									setSizes((s) => {
										const next = { ...s };
										if (Math.abs(v - BADGE_SIZE.value) < 0.001)
											delete next[f.id];
										else next[f.id] = v;
										return next;
									})
								}
							/>
						</Field>
					);
				})}
			</div>
			<FormError error={save.error} />
			<div className="flex flex-wrap gap-2">
				<Button
					size="sm"
					disabled={!dirty || save.pending}
					onClick={() => void save.run({ marketId, sizes })}
				>
					{save.pending ? (
						<Spinner data-icon="inline-start" />
					) : (
						<Save data-icon="inline-start" />
					)}
					Save
				</Button>
				<Button
					size="sm"
					variant="ghost"
					disabled={Object.keys(sizes).length === 0 || save.pending}
					onClick={() => setSizes({})}
				>
					<RotateCcw data-icon="inline-start" />
					All at 100%
				</Button>
			</div>
		</div>
	);
}
