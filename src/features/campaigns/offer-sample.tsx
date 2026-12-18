import { Thumbnail } from "@remotion/player";
import { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import { FieldDescription, FieldLegend, FieldSet } from "#/components/ui/field";
import { cn } from "#/lib/utils";
import { useBrandFonts } from "#/render/fonts";
import { Offer, type OfferText } from "#/render/offer";
import type { RenderProps } from "#/render/types";
import { OFFER_LAYOUT_LABELS, type OfferLayoutId } from "./static";

const WIDTH = 1080;
const HEIGHT = 640;

type SampleProps = {
	brand: RenderProps["brand"];
	offer: OfferText;
	layout: OfferLayoutId;
};

/** The offer alone on a dark ground, drawn by the renderer's own component. */
function SampleFrame({ brand, offer, layout }: SampleProps) {
	const ready = useBrandFonts(brand.fonts);
	return (
		<AbsoluteFill
			style={{
				background: "radial-gradient(circle at 50% 45%, #2b303b, #0b0d12)",
			}}
		>
			{ready && (
				<Offer
					props={{ brand }}
					offer={offer}
					layout={layout}
					rect={[60, 50, WIDTH - 120, HEIGHT - 100]}
					shade={0}
				/>
			)}
		</AbsoluteFill>
	);
}

/** A picture of one of the brand's offer layouts, in its fonts and styles. */
export function OfferSample({
	brand,
	offer,
	layout,
	className,
}: SampleProps & { className?: string }) {
	const inputProps = useMemo(
		() => ({ brand, offer, layout }),
		[brand, offer, layout],
	);
	return (
		<Thumbnail
			component={SampleFrame}
			inputProps={inputProps}
			compositionWidth={WIDTH}
			compositionHeight={HEIGHT}
			frameToDisplay={0}
			durationInFrames={1}
			fps={30}
			className={className}
			style={{ width: "100%", aspectRatio: `${WIDTH} / ${HEIGHT}` }}
		/>
	);
}

/** An offer to draw when the campaign has none yet. */
export const SAMPLE_OFFER: OfferText = {
	intro: "Welcome offer",
	top: "100%",
	word: "",
	middle: "up to",
	bottom: "1000 kr",
	spins: "",
};

/**
 * Which of the brand's own offer layouts the campaign uses, as pictures of
 * the campaign's offer in each. Nothing to pick when the brand has one.
 */
export function OfferLayoutPicker({
	value,
	onChange,
	layouts,
	brand,
	offer,
	disabled,
}: {
	value: OfferLayoutId;
	onChange: (layout: OfferLayoutId) => void;
	layouts: readonly OfferLayoutId[];
	/** The brand as the renderer draws it; pictures wait until it loads. */
	brand: RenderProps["brand"] | null;
	offer: OfferText | null;
	disabled?: boolean;
}) {
	if (layouts.length < 2) return null;
	const text = offer?.top.trim() ? offer : SAMPLE_OFFER;
	return (
		<FieldSet>
			<FieldLegend variant="label">Layout</FieldLegend>
			<div className="grid grid-cols-2 gap-2">
				{layouts.map((layout, i) => (
					<button
						key={layout}
						type="button"
						aria-pressed={value === layout}
						aria-label={`${OFFER_LAYOUT_LABELS[layout]}${i === 0 ? " (default)" : ""}`}
						disabled={disabled}
						onClick={() => onChange(layout)}
						className={cn(
							"flex flex-col gap-1 overflow-hidden rounded-md border p-1 text-left text-xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
							value === layout && "ring-2 ring-primary",
						)}
					>
						{brand ? (
							<OfferSample
								brand={brand}
								offer={text}
								layout={layout}
								className="rounded-sm"
							/>
						) : (
							<div className="aspect-[1080/640] rounded-sm bg-muted" />
						)}
						<span className="px-1">
							{value === layout ? "In use" : i === 0 ? "Default" : " "}
						</span>
					</button>
				))}
			</div>
			<FieldDescription>
				This brand's own offer layouts, drawn with this offer.
			</FieldDescription>
		</FieldSet>
	);
}
