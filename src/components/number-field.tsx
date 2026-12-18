import {
	NumberInput,
	NumberInputControl,
	NumberInputGroup,
} from "@ui-sdk/react/number-input";
import { useEffect, useRef, useState } from "react";
import { cn } from "#/lib/utils";

const FORMAT: Intl.NumberFormatOptions = {
	maximumFractionDigits: 3,
	useGrouping: false,
};

/**
 * A number typed freely: `onValueChange` hears each valid number in range,
 * `onValueCommit` the settled one on Enter or blur, clamped and snapped to
 * the step then, never while typing. An emptied field goes back to the last
 * number instead of becoming 0.
 */
export function NumberField({
	id,
	value,
	onValueChange,
	onValueCommit,
	min,
	max,
	step,
	disabled,
	className,
	wrapperClassName = "w-full",
	"aria-label": ariaLabel,
	"aria-describedby": describedBy,
}: {
	id?: string;
	value: number;
	onValueChange?: (value: number) => void;
	onValueCommit?: (value: number) => void;
	min?: number;
	max?: number;
	step?: number;
	disabled?: boolean;
	className?: string;
	wrapperClassName?: string;
	"aria-label"?: string;
	"aria-describedby"?: string;
}) {
	const [draft, setDraft] = useState<number | null>(value);
	useEffect(() => setDraft(value), [value]);
	// What the field held when typing began, so a commit is told apart from
	// the live changes that led to it.
	const settled = useRef(value);
	return (
		<NumberInput
			value={draft}
			onValueChange={(next) => {
				setDraft(next);
				if (next !== null && next !== value) onValueChange?.(next);
			}}
			onValueCommit={(next) => {
				if (next === null) setDraft(value);
				else if (next !== settled.current) {
					settled.current = next;
					onValueCommit?.(next);
				}
			}}
			min={min}
			max={max}
			step={step}
			format={FORMAT}
			locale="en"
			disabled={disabled}
			className={wrapperClassName}
		>
			<NumberInputGroup className="flex w-full">
				<NumberInputControl
					id={id}
					onFocus={() => {
						settled.current = value;
					}}
					aria-label={ariaLabel}
					aria-describedby={describedBy}
					className={cn(
						"m-0 h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-start text-base shadow-xs transition-[color,box-shadow] outline-none md:text-sm dark:bg-input/30",
						"focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
						"data-disabled:cursor-not-allowed data-disabled:opacity-50",
						className,
					)}
				/>
			</NumberInputGroup>
		</NumberInput>
	);
}
