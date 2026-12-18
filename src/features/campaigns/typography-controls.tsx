import {
	AlignCenter,
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignLeft,
	AlignRight,
	Trash2,
} from "lucide-react";
import { type CSSProperties, type ReactNode, useId } from "react";
import { NumberField } from "#/components/number-field";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Field, FieldLabel } from "#/components/ui/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Slider } from "#/components/ui/slider";
import { Textarea } from "#/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { ConfirmAction } from "#/features/admin/admin-ui";
import { css, DEFAULT_COPY_ROLES, styleFor, textOf } from "#/render/parts";
import {
	type CaseChoice,
	COPY_ROLES,
	type CopyLook,
	type CopyRole,
	type LineLook,
	LOOK_LIMITS,
	type RenderProps,
	type TextAlign,
	VIDEO_SECTIONS,
	type VideoSection,
} from "#/render/types";
import {
	type AddedText,
	MAX_TEXT_LENGTH,
	MAX_TEXT_LINES,
	type TextPlace,
} from "./render-settings";

type Brand = RenderProps["brand"];

export const ROLE_LABELS: Record<CopyRole, string> = {
	headline: "Headline",
	subline: "Subline",
	offer: "Offer",
	win_counter: "Win counter",
	cta: "Call to action",
};
export const SECTION_LABELS: Record<VideoSection, string> = {
	hook: "Opening",
	slot: "Slot",
	closing: "Closing",
};

/** A plain image for an image font's pictures outside a player. */
function PlainImg(props: { src: string; style?: CSSProperties }) {
	return <img alt="" {...props} />;
}

/** "Aa" in one of the brand's styles, small enough for a menu row. */
function StyleSample({ brand, role }: { brand: Brand; role: CopyRole }) {
	const style = styleFor({ brand }, role);
	const scale = 18 / (style.fontSize || 18);
	return (
		<span
			aria-hidden
			className="inline-flex h-6 w-9 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-neutral-800"
		>
			<span
				style={{
					...css({ ...style, strokeWidth: 0, glowBlur: 0 }, scale),
					filter: "none",
					textShadow: "none",
					lineHeight: 1,
					whiteSpace: "nowrap",
				}}
			>
				{textOf(style, "Aa", PlainImg)}
			</span>
		</span>
	);
}

/** Which of the brand's styles draws a line: each shown in its own look. */
export function StylePicker({
	label,
	value,
	brand,
	onChange,
}: {
	label: string;
	value: CopyRole;
	brand: Brand;
	onChange: (role: CopyRole) => void;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Select value={value} onValueChange={(v) => onChange(v as CopyRole)}>
				<SelectTrigger id={id} className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{COPY_ROLES.map((role) => (
						<SelectItem key={role} value={role}>
							<span className="flex items-center gap-2">
								<StyleSample brand={brand} role={role} />
								{ROLE_LABELS[role]}
								{!brand.styles[role] && (
									<span className="text-muted-foreground">(house style)</span>
								)}
							</span>
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Field>
	);
}

/**
 * A value with its slider and a field to type it exactly, on one row: the
 * slider for feel, the field for a known number.
 */
export function Amount({
	label,
	value,
	onChange,
	min,
	max,
	step,
	/** What one unit of the value is shown as (100: percent). */
	shown = 1,
	unit,
}: {
	label: string;
	value: number;
	onChange: (value: number) => void;
	min: number;
	max: number;
	step: number;
	shown?: number;
	unit: string;
}) {
	const id = useId();
	const round = (v: number) => Math.round(v * 1000) / 1000;
	return (
		<Field>
			<div className="flex items-center justify-between gap-2">
				<FieldLabel id={id}>{label}</FieldLabel>
				<div className="flex items-center gap-1.5">
					<NumberField
						aria-label={`${label} (${unit})`}
						value={round(value * shown)}
						min={round(min * shown)}
						max={round(max * shown)}
						step={round(step * shown)}
						onValueCommit={(v) => onChange(round(v / shown))}
						wrapperClassName="w-20"
						className="h-7 px-2 text-end tabular-nums"
					/>
					<span className="w-6 text-sm text-muted-foreground">{unit}</span>
				</div>
			</div>
			<Slider
				aria-labelledby={id}
				min={min}
				max={max}
				step={step}
				value={[value]}
				onValueChange={([v]) => onChange(v)}
			/>
		</Field>
	);
}

function AlignPicker({
	value,
	onChange,
}: {
	value: TextAlign;
	onChange: (align: TextAlign) => void;
}) {
	return (
		<Field orientation="horizontal" className="justify-between">
			<FieldLabel>Alignment</FieldLabel>
			<ToggleGroup
				type="single"
				variant="outline"
				size="sm"
				value={value}
				onValueChange={(v) => v && onChange(v as TextAlign)}
				aria-label="Alignment"
			>
				<ToggleGroupItem value="left" aria-label="Left">
					<AlignLeft />
				</ToggleGroupItem>
				<ToggleGroupItem value="center" aria-label="Centre">
					<AlignCenter />
				</ToggleGroupItem>
				<ToggleGroupItem value="right" aria-label="Right">
					<AlignRight />
				</ToggleGroupItem>
			</ToggleGroup>
		</Field>
	);
}

const CASE_VALUES = ["style", "upper", "typed"] as const;
const CASE_LABELS = {
	style: "As the style",
	upper: "CAPITALS",
	typed: "As typed",
} as const;

function CasePicker({
	value,
	onChange,
}: {
	value: CaseChoice | undefined;
	onChange: (value: CaseChoice | undefined) => void;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>Letters</FieldLabel>
			<Select
				value={value ?? "style"}
				onValueChange={(v) =>
					onChange(v === "style" ? undefined : (v as CaseChoice))
				}
			>
				<SelectTrigger id={id} className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{CASE_VALUES.map((v) => (
						<SelectItem key={v} value={v}>
							{CASE_LABELS[v]}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Field>
	);
}

function Group({ title, children }: { title: string; children: ReactNode }) {
	return (
		<fieldset className="flex flex-col gap-3 rounded-md border p-3">
			<legend className="-ml-1 px-1 text-sm font-medium">{title}</legend>
			{children}
		</fieldset>
	);
}

/**
 * The typography of one copy block (owner, 2026-11-27: designers finished
 * videos in After Effects because the two lines were locked to the subline
 * and headline styles at sizes the template chose). Each line takes any of
 * the brand's styles, its own size, letter spacing and case; the block its
 * alignment and line spacing.
 */
export function CopyTypography({
	look,
	brand,
	lines,
	onChange,
}: {
	look: CopyLook | undefined;
	brand: Brand;
	/** The two lines as typed, to name each group. */
	lines: [string, string];
	onChange: (look: CopyLook) => void;
}) {
	const current: [LineLook, LineLook] = look?.lines ?? [{}, {}];
	const setLine = (i: 0 | 1, patch: Partial<LineLook>) => {
		const next: [LineLook, LineLook] = [{ ...current[0] }, { ...current[1] }];
		next[i] = { ...next[i], ...patch };
		onChange({ ...look, lines: next });
	};
	return (
		<>
			{([0, 1] as const).map((i) => (
				<Group
					key={i}
					title={`Line ${i + 1}${lines[i] ? `: ${lines[i].slice(0, 24)}` : ""}`}
				>
					<StylePicker
						label="Brand style"
						brand={brand}
						value={current[i].role ?? DEFAULT_COPY_ROLES[i]}
						onChange={(role) => setLine(i, { role })}
					/>
					<Amount
						label="Size"
						unit="%"
						shown={100}
						value={current[i].size ?? 1}
						{...LOOK_LIMITS.size}
						onChange={(size) => setLine(i, { size })}
					/>
					<Amount
						label="Letter spacing"
						unit="%"
						shown={100}
						value={current[i].tracking ?? 0}
						{...LOOK_LIMITS.tracking}
						onChange={(tracking) => setLine(i, { tracking })}
					/>
					<CasePicker
						value={current[i].letterCase}
						onChange={(letterCase) => setLine(i, { letterCase })}
					/>
				</Group>
			))}
			<AlignPicker
				value={look?.align ?? "center"}
				onChange={(align) => onChange({ ...look, align })}
			/>
			<Amount
				label="Line spacing"
				unit="%"
				shown={100}
				value={look?.lineGap ?? 1}
				{...LOOK_LIMITS.lineGap}
				onChange={(lineGap) => onChange({ ...look, lineGap })}
			/>
		</>
	);
}

/**
 * Where the selected element is, typed exactly: the middle of its frame in
 * canvas pixels, with one press to centre it on the canvas.
 */
export function PlaceFields({
	x,
	y,
	width,
	height,
	onMove,
}: {
	/** The middle of the element's frame, in canvas pixels. */
	x: number;
	y: number;
	/** The canvas. */
	width: number;
	height: number;
	/** Moves the element's middle to this canvas pixel. */
	onMove: (x: number, y: number) => void;
}) {
	const field = "h-7 px-2 text-end tabular-nums";
	return (
		<div className="flex items-end gap-2">
			<Field className="min-w-0 flex-1">
				<FieldLabel className="text-xs text-muted-foreground">X</FieldLabel>
				<NumberField
					aria-label="Horizontal position of the middle, in pixels"
					value={Math.round(x)}
					min={-width}
					max={width * 2}
					step={1}
					onValueCommit={(v) => onMove(v, y)}
					className={field}
				/>
			</Field>
			<Field className="min-w-0 flex-1">
				<FieldLabel className="text-xs text-muted-foreground">Y</FieldLabel>
				<NumberField
					aria-label="Vertical position of the middle, in pixels"
					value={Math.round(y)}
					min={-height}
					max={height * 2}
					step={1}
					onValueCommit={(v) => onMove(x, v)}
					className={field}
				/>
			</Field>
			<Button
				size="icon-sm"
				variant="outline"
				aria-label="Centre left to right"
				title="Centre left to right"
				onClick={() => onMove(width / 2, y)}
			>
				<AlignCenterHorizontal />
			</Button>
			<Button
				size="icon-sm"
				variant="outline"
				aria-label="Centre top to bottom"
				title="Centre top to bottom"
				onClick={() => onMove(x, height / 2)}
			>
				<AlignCenterVertical />
			</Button>
		</div>
	);
}

/** An added text's words, style, look and the sections it shows in. */
export function TextFields({
	text,
	place,
	brand,
	onChange,
	onPlace,
	onRemove,
}: {
	text: AddedText;
	/** Its place in the format on screen. */
	place: TextPlace;
	brand: Brand;
	onChange: (patch: Partial<AddedText>) => void;
	onPlace: (patch: Partial<TextPlace>) => void;
	onRemove: () => void;
}) {
	const id = useId();
	return (
		<>
			<Field>
				<FieldLabel htmlFor={id}>Text</FieldLabel>
				<Textarea
					id={id}
					rows={2}
					value={text.text}
					maxLength={MAX_TEXT_LENGTH}
					placeholder="Type the text"
					onChange={(e) =>
						onChange({
							text: e.target.value
								.split("\n")
								.slice(0, MAX_TEXT_LINES)
								.join("\n"),
						})
					}
				/>
				<p className="text-xs text-muted-foreground">
					Enter starts a new line. It is drawn at the size you set and never
					shrinks or wraps by itself.
				</p>
			</Field>
			<StylePicker
				label="Brand style"
				brand={brand}
				value={text.role}
				onChange={(role) => onChange({ role })}
			/>
			<Amount
				label="Size"
				unit="%"
				shown={100}
				value={place.size}
				{...LOOK_LIMITS.size}
				onChange={(size) => onPlace({ size })}
			/>
			<Amount
				label="Letter spacing"
				unit="%"
				shown={100}
				value={text.tracking ?? 0}
				{...LOOK_LIMITS.tracking}
				onChange={(tracking) => onChange({ tracking })}
			/>
			{text.text.includes("\n") && (
				<>
					<AlignPicker
						value={text.align ?? "center"}
						onChange={(align) => onChange({ align })}
					/>
					<Amount
						label="Line spacing"
						unit="%"
						shown={100}
						value={text.lineGap ?? 1}
						{...LOOK_LIMITS.lineGap}
						onChange={(lineGap) => onChange({ lineGap })}
					/>
				</>
			)}
			<CasePicker
				value={text.letterCase}
				onChange={(letterCase) => onChange({ letterCase })}
			/>
			<Amount
				label="Rotation"
				unit="°"
				value={place.rotate}
				{...LOOK_LIMITS.rotate}
				onChange={(rotate) => onPlace({ rotate })}
			/>
			<Amount
				label="Shadow"
				unit="%"
				shown={100}
				value={text.shade ?? 0}
				min={0}
				max={1}
				step={0.01}
				onChange={(shade) => onChange({ shade })}
			/>
			<fieldset className="flex flex-col gap-2">
				<legend className="mb-2 text-sm font-medium">Shown during</legend>
				<div className="flex flex-wrap gap-x-4 gap-y-2">
					{VIDEO_SECTIONS.map((section) => (
						<Field key={section} orientation="horizontal" className="w-auto">
							<Checkbox
								id={`${id}-${section}`}
								checked={text.show[section]}
								onCheckedChange={(on) =>
									onChange({ show: { ...text.show, [section]: on === true } })
								}
							/>
							<FieldLabel htmlFor={`${id}-${section}`}>
								{SECTION_LABELS[section]}
							</FieldLabel>
						</Field>
					))}
				</div>
			</fieldset>
			<ConfirmAction
				trigger={
					<Button size="sm" variant="outline" className="self-start">
						<Trash2 data-icon="inline-start" />
						Remove this text
					</Button>
				}
				title="Remove this text?"
				description="It is removed from every format of the video. Undo brings it back while this page stays open."
				confirmLabel="Remove"
				onConfirm={onRemove}
			/>
		</>
	);
}
