import { Pencil, Plus, Trash2 } from "lucide-react";
import { type CSSProperties, type FormEvent, useState } from "react";
import { Badge } from "#/components/ui/badge";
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
import { ConfirmAction, FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { imageFontCss, textOf } from "#/render/image-text";
import {
	createTextStyleFn,
	deleteTextStyleFn,
	updateTextStyleFn,
} from "./brand-kit.functions";
import { fontFamilyFor, useImageFonts } from "./font-face";
import {
	LETTER_CASES,
	type LetterCase,
	TEXT_ROLE_LABELS,
	TEXT_ROLES,
	type TextRole,
} from "./schemas";
import { type TextStyleLike, textStyleCss } from "./text-style-css";
import type { BrandFileView, TextStyleView } from "./types";

const SAMPLE: Record<TextRole, string> = {
	headline: "Find the lost tomb",
	subline: "Spin the reels tonight",
	offer: "100% op til 1.000 kr",
	win_counter: "900 kr",
	cta: "Spil her",
	disclaimer: "18+. Spil ansvarligt. Stopspillet.dk. Udeluk dig via ROFUS.",
};

const CASE_LABELS: Record<LetterCase, string> = {
	none: "As typed",
	upper: "UPPERCASE",
	lower: "lowercase",
	title: "Title Case",
};

/** CSS approximation of a text style; the renderer's output is the final look. */
export function styleToCss(s: TextStyleLike, scale = 1): CSSProperties {
	return imageFontCss(
		s,
		textStyleCss(s, fontFamilyFor, scale),
		fontFamilyFor,
		scale,
	);
}

/** A plain image for an image font's pictures outside a player. */
function PlainImg(props: { src: string; style?: CSSProperties }) {
	return <img alt="" {...props} />;
}

/** The sample text in a style, an image font's pictures included. */
const sample = (s: TextStyleLike, text: string) => textOf(s, text, PlainImg);

export function TextStyles({
	brandId,
	styles,
	fonts,
}: {
	brandId: string;
	styles: TextStyleView[];
	fonts: BrandFileView[];
}) {
	useImageFonts(fonts);
	const [editing, setEditing] = useState<TextStyleView | "new" | null>(null);
	const remove = useAction(deleteTextStyleFn, { success: "Style deleted" });
	return (
		<div className="flex flex-col gap-4">
			<div className="flex flex-wrap items-end gap-3">
				<p className="min-w-0 flex-1 text-sm text-muted-foreground">
					Named styles per text role. Sizes are pixels on a 1080 px wide canvas;
					stroke, glow and shadow are pixels at the style's size and grow and
					shrink with the text. The preview is close to, not exactly, the
					rendered look.
				</p>
				<Button onClick={() => setEditing("new")}>
					<Plus data-icon="inline-start" />
					New style
				</Button>
			</div>
			<FormError error={remove.error} />
			{styles.length === 0 ? (
				<p className="rounded-xl border p-4 text-sm text-muted-foreground">
					No text styles yet. Upload the brand's fonts first, then add a style
					for each role the ads use.
				</p>
			) : (
				<ul className="flex flex-col divide-y rounded-xl border">
					{styles.map((s) => (
						<li key={s.id} className="flex flex-wrap items-center gap-3 p-3">
							<div className="flex w-44 flex-col gap-1">
								<p className="text-sm font-medium">{s.name}</p>
								<Badge variant="secondary">{TEXT_ROLE_LABELS[s.role]}</Badge>
							</div>
							<div className="min-w-0 flex-1 overflow-hidden rounded-lg bg-neutral-800 px-4 py-3">
								<p className="truncate" style={styleToCss(s, 0.5)}>
									{sample(s, SAMPLE[s.role])}
								</p>
							</div>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={`Edit ${s.name}`}
								onClick={() => setEditing(s)}
							>
								<Pencil />
							</Button>
							<ConfirmAction
								trigger={
									<Button
										variant="ghost"
										size="icon-sm"
										aria-label={`Delete ${s.name}`}
									>
										<Trash2 />
									</Button>
								}
								title={`Delete ${s.name}?`}
								description="Campaigns that haven't rendered yet will need another style for this role."
								onConfirm={() => remove.run({ id: s.id })}
							/>
						</li>
					))}
				</ul>
			)}
			{editing && (
				<StyleDialog
					brandId={brandId}
					style={editing === "new" ? null : editing}
					fonts={fonts}
					onClose={() => setEditing(null)}
				/>
			)}
		</div>
	);
}

const num = (value: string, fallback: number) => {
	const n = Number(value);
	return Number.isFinite(n) ? n : fallback;
};

function StyleDialog({
	brandId,
	style,
	fonts,
	onClose,
}: {
	brandId: string;
	style: TextStyleView | null;
	fonts: BrandFileView[];
	onClose: () => void;
}) {
	const [form, setForm] = useState({
		role: style?.role ?? ("headline" as TextRole),
		name: style?.name ?? "",
		fontFileId: (style ? style.fontFileId : (fonts[0]?.id ?? null)) as
			| string
			| null,
		fontWeight: String(style?.fontWeight ?? 700),
		fontSize: String(style?.fontSize ?? 96),
		color: style?.color ?? "#FFFFFF",
		gradient: style?.gradient?.join(", ") ?? "",
		letterCase: style?.letterCase ?? ("upper" as LetterCase),
		letterSpacing: String(style?.letterSpacing ?? 0),
		lineHeight: String(style?.lineHeight ?? 1.1),
		strokeColor: style?.strokeColor ?? "",
		strokeWidth: String(style?.strokeWidth ?? 0),
		glowColor: style?.glowColor ?? "",
		glowBlur: String(style?.glowBlur ?? 0),
		shadowColor: style?.shadowColor ?? "",
		shadowY: String(style?.shadowY ?? 0),
		shadowBlur: String(style?.shadowBlur ?? 0),
	});
	const set =
		<K extends keyof typeof form>(key: K) =>
		(value: (typeof form)[K]) =>
			setForm((f) => ({ ...f, [key]: value }));
	const create = useAction(createTextStyleFn, { success: "Style created" });
	const update = useAction(updateTextStyleFn, { success: "Style saved" });
	const error = create.error ?? update.error;

	const gradient = form.gradient
		.split(/[\s,]+/)
		.map((c) => c.trim())
		.filter(Boolean);
	const values = {
		brandId,
		role: form.role,
		name: form.name,
		fontFileId: form.fontFileId,
		fontWeight: Math.round(num(form.fontWeight, 700)),
		fontSize: Math.round(num(form.fontSize, 96)),
		color: form.color,
		gradient: gradient.length >= 2 ? gradient : null,
		letterCase: form.letterCase,
		letterSpacing: num(form.letterSpacing, 0),
		lineHeight: num(form.lineHeight, 1.1),
		strokeColor: form.strokeColor || null,
		strokeWidth: num(form.strokeWidth, 0),
		glowColor: form.glowColor || null,
		glowBlur: num(form.glowBlur, 0),
		shadowColor: form.shadowColor || null,
		shadowY: num(form.shadowY, 0),
		shadowBlur: num(form.shadowBlur, 0),
	};

	async function submit(event: FormEvent) {
		event.preventDefault();
		const result = style
			? await update.run({ ...values, id: style.id, revision: style.revision })
			: await create.run(values);
		if (result?.ok) onClose();
	}

	const text = (
		key:
			| "name"
			| "color"
			| "strokeColor"
			| "glowColor"
			| "shadowColor"
			| "gradient",
		label: string,
		placeholder?: string,
	) => (
		<Field>
			<FieldLabel htmlFor={`style-${key}`}>{label}</FieldLabel>
			<Input
				id={`style-${key}`}
				value={form[key]}
				placeholder={placeholder}
				onChange={(e) => set(key)(e.target.value)}
			/>
		</Field>
	);
	const number = (
		key:
			| "fontWeight"
			| "fontSize"
			| "letterSpacing"
			| "lineHeight"
			| "strokeWidth"
			| "glowBlur"
			| "shadowY"
			| "shadowBlur",
		label: string,
		step: number,
	) => (
		<Field>
			<FieldLabel htmlFor={`style-${key}`}>{label}</FieldLabel>
			<Input
				id={`style-${key}`}
				type="number"
				inputMode="decimal"
				step={step}
				value={form[key]}
				onChange={(e) => set(key)(e.target.value)}
			/>
		</Field>
	);

	return (
		<Dialog open onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>
							{style ? "Edit text style" : "New text style"}
						</DialogTitle>
						<DialogDescription>
							Colours are hex values such as #FFD400.
						</DialogDescription>
					</DialogHeader>
					<div className="overflow-hidden rounded-lg bg-neutral-800 px-4 py-6 text-center">
						<p style={styleToCss(values, 0.5)}>
							{sample(values, SAMPLE[form.role])}
						</p>
					</div>
					<FormError error={error} />
					<FieldGroup className="grid gap-4 sm:grid-cols-2">
						{text("name", "Name", "Headline large")}
						<Field>
							<FieldLabel htmlFor="style-role">Role</FieldLabel>
							<Select
								value={form.role}
								onValueChange={(v) => set("role")(v as TextRole)}
							>
								<SelectTrigger id="style-role" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{TEXT_ROLES.map((r) => (
											<SelectItem key={r} value={r}>
												{TEXT_ROLE_LABELS[r]}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						<Field>
							<FieldLabel htmlFor="style-font">Font</FieldLabel>
							<Select
								value={form.fontFileId ?? "none"}
								onValueChange={(v) =>
									set("fontFileId")(v === "none" ? null : v)
								}
							>
								<SelectTrigger id="style-font" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										<SelectItem value="none">No font file</SelectItem>
										{fonts.map((f) => (
											<SelectItem key={f.id} value={f.id}>
												{f.label}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
							{fonts.length === 0 && (
								<FieldDescription>
									Upload fonts under Files first.
								</FieldDescription>
							)}
						</Field>
						<Field>
							<FieldLabel htmlFor="style-case">Letter case</FieldLabel>
							<Select
								value={form.letterCase}
								onValueChange={(v) => set("letterCase")(v as LetterCase)}
							>
								<SelectTrigger id="style-case" className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{LETTER_CASES.map((c) => (
											<SelectItem key={c} value={c}>
												{CASE_LABELS[c]}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						{number("fontSize", "Size (px)", 1)}
						{number("fontWeight", "Weight (100–900)", 100)}
						{number("letterSpacing", "Letter spacing (em)", 0.01)}
						{number("lineHeight", "Line height", 0.05)}
						{text("color", "Colour", "#FFFFFF")}
						{text("gradient", "Gradient (optional)", "#FFF6B0, #F5B300")}
						{text("strokeColor", "Stroke colour", "#000000")}
						{number("strokeWidth", "Stroke width (px)", 0.5)}
						{text("glowColor", "Glow colour", "#FFB000")}
						{number("glowBlur", "Glow blur (px)", 1)}
						{text("shadowColor", "Shadow colour", "#12191B")}
						{number("shadowY", "Shadow drop (px, down)", 0.5)}
						{number("shadowBlur", "Shadow blur (px)", 1)}
					</FieldGroup>
					<DialogFooter>
						<Button type="button" variant="outline" onClick={onClose}>
							Cancel
						</Button>
						<Button type="submit" disabled={create.pending || update.pending}>
							Save
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
