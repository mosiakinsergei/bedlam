import { getRouteApi } from "@tanstack/react-router";
import { Pencil } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "#/components/ui/button";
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
import { Textarea } from "#/components/ui/textarea";
import { FormError, PageHeader } from "#/features/admin/admin-ui";
import {
	IMAGE_MODELS,
	type ImageModelId,
	VIDEO_MODELS,
	type VideoModelId,
} from "#/features/campaigns/ai-models";
import { updateModelsFn } from "#/features/campaigns/campaigns.functions";
import { ManifestBackfill } from "#/features/manifest/backfill-panel";
import { useAction } from "#/lib/use-action";
import { saveMarketLocaleFn, updateAdFormatFn } from "./brand-kit.functions";
import {
	type ChannelZones,
	formatAmount,
	type Rect,
	ZONE_CHANNEL_LABELS,
	ZONE_CHANNELS,
	type ZoneChannel,
	type Zones,
	zonesSchema,
} from "./formats";
import type { AdFormatView, MarketLocaleView } from "./types";

const settingsApi = getRouteApi("/_app/admin/models");

/** A stored id still in the list, else the list's first model. */
function listed<T extends string>(list: readonly { id: T }[], id: string): T {
	return list.find((m) => m.id === id)?.id ?? list[0].id;
}

function ModelSettings() {
	const { models } = settingsApi.useLoaderData();
	const update = useAction(updateModelsFn, { success: "Models saved" });
	const [values, setValues] = useState({
		scriptModel: models.scriptModel,
		imageModel: listed<ImageModelId>(IMAGE_MODELS, models.imageModel),
		videoModel: listed<VideoModelId>(VIDEO_MODELS, models.videoModel),
		upscaleModel: models.upscaleModel ?? "",
		visionModel: models.visionModel,
		slotModel: models.slotModel,
	});
	const choices = [
		[
			"imageModel",
			"Images (default)",
			"Static art, video opening and closing shots, and changes. Each campaign can switch.",
			IMAGE_MODELS,
		],
		[
			"videoModel",
			"Hook clips (default)",
			"Animates the opening shot. Each campaign can switch.",
			VIDEO_MODELS,
		],
	] as const;
	const fields = [
		[
			"scriptModel",
			"Script writing",
			"OpenRouter model id, such as openai/gpt-5.",
		],
		["upscaleModel", "Upscaling", "fal.ai endpoint id; optional."],
		[
			"visionModel",
			"Asset descriptions",
			"OpenRouter vision model id that describes uploads and writes game profiles, such as google/gemini-3.8-flash.",
		],
		[
			"slotModel",
			"Built slot prompts",
			"OpenRouter model id that turns a designer's prompt into the built slot's scene, such as openai/gpt-6-luna.",
		],
	] as const;
	function submit(event: FormEvent) {
		event.preventDefault();
		void update.run({ revision: models.revision, ...values });
	}
	return (
		<section aria-labelledby="models-heading" className="flex flex-col gap-3">
			<h2 id="models-heading" className="text-sm font-semibold">
				AI models
			</h2>
			<form
				onSubmit={submit}
				className="flex flex-col gap-4 rounded-xl border p-4"
			>
				<FormError error={update.error} />
				<FieldGroup className="grid gap-4 sm:grid-cols-2">
					{choices.map(([key, label, hint, list]) => (
						<Field key={key}>
							<FieldLabel htmlFor={`model-${key}`}>{label}</FieldLabel>
							<Select
								value={values[key]}
								onValueChange={(value) =>
									setValues((v) => ({ ...v, [key]: value }))
								}
							>
								<SelectTrigger id={`model-${key}`} className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{list.map((m) => (
											<SelectItem key={m.id} value={m.id}>
												{m.name} · {m.provider}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
							<FieldDescription>{hint}</FieldDescription>
						</Field>
					))}
					{fields.map(([key, label, hint]) => (
						<Field key={key}>
							<FieldLabel htmlFor={`model-${key}`}>{label}</FieldLabel>
							<Input
								id={`model-${key}`}
								value={values[key]}
								spellCheck={false}
								onChange={(e) =>
									setValues((v) => ({ ...v, [key]: e.target.value }))
								}
							/>
							<FieldDescription>{hint}</FieldDescription>
						</Field>
					))}
				</FieldGroup>
				<div>
					<Button type="submit" variant="outline" disabled={update.pending}>
						Save models
					</Button>
				</div>
			</form>
		</section>
	);
}

export function AutomationSettingsPage() {
	const { formats, markets } = settingsApi.useLoaderData();
	const [editingFormat, setEditingFormat] = useState<AdFormatView | null>(null);
	const [editingLocale, setEditingLocale] = useState<MarketLocaleView | null>(
		null,
	);
	return (
		<>
			<PageHeader
				title="AI models & formats"
				description="AI models, canvas sizes, safe zones and money formatting for campaigns."
			/>
			<ModelSettings />
			<ManifestBackfill />
			<section
				aria-labelledby="formats-heading"
				className="flex flex-col gap-3"
			>
				<h2 id="formats-heading" className="text-sm font-semibold">
					Formats
				</h2>
				<p className="text-xs text-muted-foreground">
					The owner's sizes and safe zones of 2026-10-23 are the only valid
					ones: PSMM Stories, Reels, 4:5 and 1:1 posts; OSMM Reels and Stories;
					PGM YouTube. Grey boxes are safe areas for copy, logos and the offer,
					red is the disclaimer, a dashed line is what a cover shows. Legacy
					formats stay for old files and are never made again.
				</p>
				<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
					{formats.map((f) => (
						<li
							key={f.id}
							className="flex flex-col gap-2 rounded-xl border p-3"
						>
							<div className="flex items-center gap-2">
								<p className="min-w-0 flex-1 text-sm font-medium">
									{f.name}{" "}
									<span className="text-muted-foreground">
										{f.width}×{f.height}
										{f.channels.length === 0 && " · legacy"}
									</span>
								</p>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Edit ${f.name} safe zones`}
									onClick={() => setEditingFormat(f)}
								>
									<Pencil />
								</Button>
							</div>
							{f.zones ? (
								f.channels.length > 0 ? (
									<div className="grid grid-cols-2 gap-2">
										{f.channels.map((c) => (
											<figure key={c} className="flex flex-col gap-1">
												<ZonePreview
													width={f.width}
													height={f.height}
													zones={f.zones?.[c] ?? null}
													label={`${f.name} ${ZONE_CHANNEL_LABELS[c]} safe zones`}
												/>
												<figcaption className="text-center text-xs text-muted-foreground">
													{c.toUpperCase()}
												</figcaption>
											</figure>
										))}
									</div>
								) : (
									<p className="text-sm text-muted-foreground">
										No channel uses this format any more.
									</p>
								)
							) : (
								<p className="text-sm text-destructive">
									Safe zones can't be read. Edit them to fix.
								</p>
							)}
						</li>
					))}
				</ul>
			</section>
			<section
				aria-labelledby="locales-heading"
				className="flex flex-col gap-3"
			>
				<h2 id="locales-heading" className="text-sm font-semibold">
					Market locales
				</h2>
				<ul className="flex flex-col divide-y rounded-xl border">
					{markets.map((m) => (
						<li key={m.marketId} className="flex items-center gap-3 p-3">
							<div className="min-w-0 flex-1">
								<p className="text-sm font-medium">
									{m.name}{" "}
									<span className="text-muted-foreground">
										{m.code.toUpperCase()}
									</span>
								</p>
								<p className="text-xs text-muted-foreground">
									{m.locale
										? `${m.locale.language} · ${m.locale.currency} · ${formatAmount(2500, m.locale)}`
										: "Not set"}
								</p>
							</div>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={`Edit ${m.name} locale`}
								onClick={() => setEditingLocale(m)}
							>
								<Pencil />
							</Button>
						</li>
					))}
				</ul>
			</section>
			{editingFormat && (
				<FormatDialog
					format={editingFormat}
					onClose={() => setEditingFormat(null)}
				/>
			)}
			{editingLocale && (
				<LocaleDialog
					market={editingLocale}
					onClose={() => setEditingLocale(null)}
				/>
			)}
		</>
	);
}

function Box({ rect, className }: { rect: Rect; className: string }) {
	const [x, y, w, h] = rect;
	return <rect x={x} y={y} width={w} height={h} className={className} />;
}

export function ZonePreview({
	width,
	height,
	zones,
	label,
}: {
	width: number;
	height: number;
	zones: ChannelZones | null;
	label: string;
}) {
	return (
		<svg
			viewBox={`0 0 ${width} ${height}`}
			role="img"
			aria-label={label}
			className="max-h-48 w-full rounded-md border bg-muted/30"
		>
			{zones?.safe.map((r) => (
				<Box
					key={r.join(",")}
					rect={r}
					className="fill-foreground/10 stroke-foreground/40 [stroke-width:4]"
				/>
			))}
			{zones?.offer && (
				<Box rect={zones.offer} className="fill-purple-500/50" />
			)}
			{zones?.disclaimer && (
				<Box rect={zones.disclaimer} className="fill-red-500/50" />
			)}
			{zones?.cover && (
				<Box
					rect={zones.cover}
					className="fill-none stroke-foreground/60 [stroke-dasharray:24_12] [stroke-width:4]"
				/>
			)}
		</svg>
	);
}

function FormatDialog({
	format,
	onClose,
}: {
	format: AdFormatView;
	onClose: () => void;
}) {
	const [text, setText] = useState(JSON.stringify(format.zones ?? {}, null, 2));
	const [parseError, setParseError] = useState<string | null>(null);
	const update = useAction(updateAdFormatFn, { success: "Safe zones saved" });
	let preview: Zones | null = null;
	// The channels this format is for, or every channel it has zones for.
	const shown: ZoneChannel[] = format.channels.length
		? format.channels
		: ZONE_CHANNELS.filter((c) => format.zones?.[c]);
	try {
		const parsed = zonesSchema.safeParse(JSON.parse(text));
		if (parsed.success) preview = parsed.data;
	} catch {}

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!preview) {
			setParseError(
				"Each channel (osmm, psmm, pgm) needs safe (a list of [x, y, width, height]), offer and disclaimer ([x, y, width, height] or null); cover and brandLogo are optional.",
			);
			return;
		}
		setParseError(null);
		const result = await update.run({
			id: format.id,
			revision: format.revision,
			zones: preview,
		});
		if (result?.ok) onClose();
	}

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>
							{format.name} safe zones ({format.width}×{format.height})
						</DialogTitle>
						<DialogDescription>
							Boxes are [x, y, width, height] in pixels from the top left.
						</DialogDescription>
					</DialogHeader>
					<div className="grid grid-cols-2 gap-2">
						{shown.map((c) => (
							<ZonePreview
								key={c}
								width={format.width}
								height={format.height}
								zones={preview?.[c] ?? null}
								label={`${ZONE_CHANNEL_LABELS[c]} preview`}
							/>
						))}
					</div>
					<FormError error={update.error} />
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="format-zones">Zones (JSON)</FieldLabel>
							<Textarea
								id="format-zones"
								value={text}
								rows={14}
								className="font-mono text-xs"
								onChange={(e) => setText(e.target.value)}
								aria-invalid={preview === null}
							/>
							<FieldDescription>
								{parseError ??
									(preview
										? "Looks valid."
										: "Not valid yet; the preview shows the last valid shape.")}
							</FieldDescription>
						</Field>
					</FieldGroup>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={update.pending}>
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function LocaleDialog({
	market,
	onClose,
}: {
	market: MarketLocaleView;
	onClose: () => void;
}) {
	const [form, setForm] = useState({
		language: market.locale?.language ?? "",
		currency: market.locale?.currency ?? "",
		amountPattern: market.locale?.amountPattern ?? "{amount} kr",
		thousandsSeparator: market.locale?.thousandsSeparator ?? ".",
		decimalSeparator: market.locale?.decimalSeparator ?? ",",
	});
	const save = useAction(saveMarketLocaleFn, { success: "Locale saved" });
	const field = (key: keyof typeof form, label: string, hint?: string) => (
		<Field>
			<FieldLabel htmlFor={`locale-${key}`}>{label}</FieldLabel>
			<Input
				id={`locale-${key}`}
				value={form[key]}
				onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
			/>
			{hint && <FieldDescription>{hint}</FieldDescription>}
		</Field>
	);
	async function submit(event: FormEvent) {
		event.preventDefault();
		const result = await save.run({
			marketId: market.marketId,
			...form,
			revision: market.locale?.revision ?? null,
		});
		if (result?.ok) onClose();
	}
	const example = form.amountPattern.includes("{amount}")
		? formatAmount(2500, form)
		: "—";
	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>{market.name} locale</DialogTitle>
						<DialogDescription>2500 is written as {example}</DialogDescription>
					</DialogHeader>
					<FormError error={save.error} />
					<FieldGroup className="grid gap-4 sm:grid-cols-2">
						{field("language", "Language", "ISO code, e.g. da or sv")}
						{field("currency", "Currency", "ISO code, e.g. DKK")}
						{field(
							"amountPattern",
							"Amount pattern",
							"Use {amount}, e.g. {amount} kr",
						)}
						{field(
							"thousandsSeparator",
							"Thousands separator",
							"e.g. . or a space",
						)}
						{field("decimalSeparator", "Decimal separator")}
					</FieldGroup>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={save.pending}>
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
