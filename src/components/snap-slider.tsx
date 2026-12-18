import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
	Slider,
	SliderControl,
	SliderIndicator,
	SliderThumb,
	SliderTrack,
	SliderValue,
} from "@ui-sdk/react/slider";

/** The nearest of `snaps` within `near` of the value, else the value. */
export function snapTo(value: number, snaps: readonly number[], near: number) {
	let best = value;
	let gap = near;
	for (const s of snaps) {
		const d = Math.abs(s - value);
		if (d <= gap) {
			gap = d;
			best = s;
		}
	}
	return best;
}

/**
 * A slider with its label and value on one line and marks it leans toward:
 * a drag or a press within a few percent of a mark lands on it, so round
 * values and the default are easy to hit; the keys still move step by step.
 */
export function SnapSlider({
	label,
	value,
	onValueChange,
	min,
	max,
	step,
	snaps = [],
	format,
	disabled,
	className,
}: {
	label: string;
	value: number;
	onValueChange: (value: number) => void;
	min: number;
	max: number;
	step: number;
	/** Values the thumb leans toward, each drawn as a mark. */
	snaps?: readonly number[];
	format?: Intl.NumberFormatOptions | ((value: number) => string);
	disabled?: boolean;
	className?: string;
}) {
	const range = max - min || 1;
	const near = range * 0.03;
	return (
		<Field className={className}>
			<Slider
				value={value}
				min={min}
				max={max}
				step={step}
				format={format}
				disabled={disabled}
				onValueChange={(next, details) => {
					const v = Array.isArray(next) ? next[0] : next;
					const pointer =
						details.reason === "drag" || details.reason === "track-press";
					onValueChange(pointer ? snapTo(v, snaps, near) : v);
				}}
			>
				<div className="flex items-baseline justify-between gap-2">
					<FieldLabel className="text-sm">{label}</FieldLabel>
					<SliderValue />
				</div>
				<SliderControl>
					<SliderTrack>
						<SliderIndicator />
						<SliderThumb />
					</SliderTrack>
				</SliderControl>
				{snaps.length > 0 && (
					<div aria-hidden="true" className="relative mx-2 h-1.5">
						{snaps.map((s) => (
							<span
								key={s}
								className="absolute top-0 h-1.5 w-px bg-border"
								style={{ left: `${((s - min) / range) * 100}%` }}
							/>
						))}
					</div>
				)}
			</Slider>
		</Field>
	);
}
