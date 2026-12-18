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
import type { RenderProps } from "#/render/types";
import { OfferLayoutPicker } from "./offer-sample";
import { type OfferInput, type OfferLayoutId, offerExtrasFor } from "./static";

/** The offer's parts the brand's layouts carry, in reading order. */
export function offerFieldsFor(layouts: readonly OfferLayoutId[] | null) {
	const extras = offerExtrasFor(layouts);
	return OFFER_FIELDS.filter(
		([key]) => (key !== "word" && key !== "spins") || extras.has(key),
	);
}

/** The offer's parts in reading order, with what each one is. */
export const OFFER_FIELDS = [
	["intro", "Intro line (optional)"],
	["top", "First amount"],
	["word", "Word beside it (optional)"],
	["middle", "Connector"],
	["bottom", "Second amount"],
	["spins", "Free spins line (optional)"],
] as const;

/**
 * PSMM: the campaign's one welcome offer, shown the same on the static ads
 * and over the whole video. Controlled: the working area saves it as it is
 * typed. `reading` shows while the AI reads the first offer from the
 * market's PSMM disclaimer.
 */
export function OfferEditor({
	value,
	layout,
	layouts,
	brand,
	onChange,
	reading,
	disabled,
}: {
	value: OfferInput;
	layout: OfferLayoutId;
	/** The brand's own offer layouts. */
	layouts: readonly OfferLayoutId[];
	/** The brand as the renderer draws it, for the layouts' pictures. */
	brand: RenderProps["brand"] | null;
	onChange: (offer: OfferInput, layout: OfferLayoutId) => void;
	reading?: boolean;
	disabled?: boolean;
}) {
	return (
		<FieldSet disabled={disabled}>
			<FieldLegend variant="label">Welcome offer</FieldLegend>
			<FieldDescription>
				Shown over the whole video instead of copy, and on the static ads.
			</FieldDescription>
			{reading && (
				<p className="flex items-center gap-2 text-sm text-muted-foreground">
					<Spinner /> Reading the offer from the market's terms…
				</p>
			)}
			<FieldGroup className="grid gap-3 sm:grid-cols-2">
				{offerFieldsFor(layouts).map(([key, label]) => (
					<Field
						key={key}
						className={
							key === "intro" || key === "spins" ? "sm:col-span-2" : ""
						}
					>
						<FieldLabel htmlFor={`offer-${key}`}>{label}</FieldLabel>
						<Input
							id={`offer-${key}`}
							value={value[key]}
							maxLength={60}
							onChange={(e) =>
								onChange({ ...value, [key]: e.target.value }, layout)
							}
						/>
					</Field>
				))}
			</FieldGroup>
			<OfferLayoutPicker
				value={layout}
				onChange={(v) => onChange(value, v)}
				layouts={layouts}
				brand={brand}
				offer={value}
				disabled={disabled}
			/>
		</FieldSet>
	);
}
