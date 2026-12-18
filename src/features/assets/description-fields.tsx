import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "#/components/ui/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "#/components/ui/collapsible";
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
import { Switch } from "#/components/ui/switch";
import { Textarea } from "#/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import {
	type AssetDescription,
	GROUP_LABELS,
	ROLE_OPTIONS,
	toSlug,
} from "#/features/manifest/describe";
import {
	ASSET_ROLE_LABELS,
	FRAMINGS,
	POSES,
	SYMBOL_TIERS,
	USE_IN,
	USE_IN_LABELS,
} from "#/features/manifest/schema";

/**
 * Editable form of one asset's manifest entry. The essentials (what it is,
 * what it shows, where it fits) are always visible; the rest sits under
 * "More details".
 */

export interface DescriptionDraft {
	role: AssetDescription["role"];
	subject: string;
	description: string;
	useIn: AssetDescription["use_in"];
	canDo: string;
	mustNot: string;
	palette: string;
	alpha: boolean;
	tier: string;
	pose: string;
	framing: string;
	value: string;
	notes: string;
}

export function toDraft(d: AssetDescription): DescriptionDraft {
	return {
		role: d.role,
		subject: d.subject,
		description: d.description,
		useIn: d.use_in,
		canDo: d.can_do.join("\n"),
		mustNot: d.must_not.join("\n"),
		palette: d.palette.join(", "),
		alpha: d.alpha,
		tier: d.tier ?? "",
		pose: d.pose ?? "",
		framing: d.framing ?? "",
		value: d.value === undefined ? "" : String(d.value),
		notes: d.notes ?? "",
	};
}

export function emptyDraft(label: string): DescriptionDraft {
	return {
		role: "prop",
		subject: toSlug(label),
		description: "",
		useIn: [],
		canDo: "",
		mustNot: "",
		palette: "",
		alpha: true,
		tier: "",
		pose: "",
		framing: "",
		value: "",
		notes: "",
	};
}

const lines = (v: string) =>
	v
		.split("\n")
		.map((s) => s.trim())
		.filter(Boolean);

/** The draft as the server expects it; the server validates it in full. */
export function fromDraft(d: DescriptionDraft): Record<string, unknown> {
	const out: Record<string, unknown> = {
		role: d.role,
		subject: toSlug(d.subject),
		description: d.description.trim(),
		use_in: d.useIn,
		can_do: lines(d.canDo),
		must_not: lines(d.mustNot),
		palette: d.palette
			.split(",")
			.map((s) => toSlug(s.trim()))
			.filter((s) => s && s !== "asset"),
		alpha: d.alpha,
	};
	if (d.role === "symbol" && d.tier) out.tier = d.tier;
	if (d.pose) out.pose = d.pose;
	if (d.framing) out.framing = d.framing;
	if (d.role === "multiplier" && d.value.trim())
		out.value = Number(d.value.replace(/^x/i, ""));
	if (d.notes.trim()) out.notes = d.notes.trim();
	return out;
}

/** Problems worth showing before Save, so people don't wait on the server. */
export function draftProblems(d: DescriptionDraft): string[] {
	const problems: string[] = [];
	if (!d.description.trim()) problems.push("Say what the image shows.");
	if (!fromDraft(d).palette || (fromDraft(d).palette as string[]).length === 0)
		problems.push("Name at least one colour.");
	if (d.role === "multiplier" && !(Number(d.value.replace(/^x/i, "")) > 0))
		problems.push("A multiplier needs its value.");
	return problems;
}

function OptionalSelect({
	id,
	value,
	options,
	onChange,
}: {
	id: string;
	value: string;
	options: readonly string[];
	onChange: (v: string) => void;
}) {
	return (
		<Select
			value={value || "none"}
			onValueChange={(v) => onChange(v === "none" ? "" : v)}
		>
			<SelectTrigger id={id} size="sm" className="w-full">
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					<SelectItem value="none">Not set</SelectItem>
					{options.map((o) => (
						<SelectItem key={o} value={o}>
							{o.replace(/_/g, " ")}
						</SelectItem>
					))}
				</SelectGroup>
			</SelectContent>
		</Select>
	);
}

export function DescriptionFields({
	value,
	onChange,
	disabled,
}: {
	value: DescriptionDraft;
	onChange: (next: DescriptionDraft) => void;
	disabled?: boolean;
}) {
	const id = useId();
	const [more, setMore] = useState(false);
	const set = <K extends keyof DescriptionDraft>(
		key: K,
		v: DescriptionDraft[K],
	) => onChange({ ...value, [key]: v });
	return (
		<FieldGroup className="gap-3">
			<div className="grid gap-3 sm:grid-cols-2">
				<Field>
					<FieldLabel htmlFor={`${id}-role`}>What it is</FieldLabel>
					<Select
						value={value.role}
						onValueChange={(v) => set("role", v as DescriptionDraft["role"])}
						disabled={disabled}
					>
						<SelectTrigger id={`${id}-role`} size="sm" className="w-full">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{ROLE_OPTIONS.map(({ role, group }) => (
									<SelectItem key={role} value={role}>
										{ASSET_ROLE_LABELS[role]}
										<span className="text-muted-foreground">
											{" "}
											· {GROUP_LABELS[group]}
										</span>
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</Field>
				{value.role === "multiplier" ? (
					<Field>
						<FieldLabel htmlFor={`${id}-value`}>Multiplier value</FieldLabel>
						<Input
							id={`${id}-value`}
							inputMode="decimal"
							placeholder="100"
							value={value.value}
							disabled={disabled}
							onChange={(e) => set("value", e.target.value)}
						/>
					</Field>
				) : value.role === "symbol" ? (
					<Field>
						<FieldLabel htmlFor={`${id}-tier`}>Symbol tier</FieldLabel>
						<OptionalSelect
							id={`${id}-tier`}
							value={value.tier}
							options={SYMBOL_TIERS}
							onChange={(v) => set("tier", v)}
						/>
					</Field>
				) : null}
			</div>
			<Field>
				<FieldLabel htmlFor={`${id}-description`}>What it shows</FieldLabel>
				<Textarea
					id={`${id}-description`}
					rows={2}
					maxLength={1000}
					value={value.description}
					disabled={disabled}
					onChange={(e) => set("description", e.target.value)}
				/>
			</Field>
			<Field>
				<FieldLabel id={`${id}-use-label`}>Use in</FieldLabel>
				<ToggleGroup
					type="multiple"
					variant="outline"
					size="sm"
					aria-labelledby={`${id}-use-label`}
					value={value.useIn}
					disabled={disabled}
					onValueChange={(v) =>
						set(
							"useIn",
							USE_IN.filter((u) => v.includes(u)),
						)
					}
					className="flex-wrap"
				>
					{USE_IN.map((u) => (
						<ToggleGroupItem key={u} value={u}>
							{USE_IN_LABELS[u]}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			</Field>
			<Collapsible open={more} onOpenChange={setMore}>
				<CollapsibleTrigger asChild>
					<Button type="button" variant="ghost" size="xs" className="-ml-2">
						<ChevronDown
							data-icon="inline-start"
							className={more ? "rotate-180" : ""}
						/>
						More details
					</Button>
				</CollapsibleTrigger>
				<CollapsibleContent className="flex flex-col gap-3 pt-2">
					<div className="grid gap-3 sm:grid-cols-2">
						<Field>
							<FieldLabel htmlFor={`${id}-subject`}>Subject</FieldLabel>
							<Input
								id={`${id}-subject`}
								value={value.subject}
								disabled={disabled}
								spellCheck={false}
								onChange={(e) => set("subject", e.target.value)}
							/>
							<FieldDescription>
								Short name, the same for every version of one thing.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-palette`}>Colours</FieldLabel>
							<Input
								id={`${id}-palette`}
								value={value.palette}
								disabled={disabled}
								placeholder="gold, royal-blue"
								onChange={(e) => set("palette", e.target.value)}
							/>
							<FieldDescription>
								Up to four, separated by commas.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-pose`}>Pose</FieldLabel>
							<OptionalSelect
								id={`${id}-pose`}
								value={value.pose}
								options={POSES}
								onChange={(v) => set("pose", v)}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-framing`}>Framing</FieldLabel>
							<OptionalSelect
								id={`${id}-framing`}
								value={value.framing}
								options={FRAMINGS}
								onChange={(v) => set("framing", v)}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-can`}>Works well with</FieldLabel>
							<Textarea
								id={`${id}-can`}
								rows={3}
								value={value.canDo}
								disabled={disabled}
								onChange={(e) => set("canDo", e.target.value)}
							/>
							<FieldDescription>
								One animation or treatment per line.
							</FieldDescription>
						</Field>
						<Field>
							<FieldLabel htmlFor={`${id}-must`}>Never</FieldLabel>
							<Textarea
								id={`${id}-must`}
								rows={3}
								value={value.mustNot}
								disabled={disabled}
								onChange={(e) => set("mustNot", e.target.value)}
							/>
							<FieldDescription>One rule per line.</FieldDescription>
						</Field>
					</div>
					<Field orientation="horizontal">
						<Switch
							id={`${id}-alpha`}
							checked={value.alpha}
							disabled={disabled}
							onCheckedChange={(v) => set("alpha", v)}
						/>
						<FieldLabel htmlFor={`${id}-alpha`}>
							Cut-out on a transparent background
						</FieldLabel>
					</Field>
					<Field>
						<FieldLabel htmlFor={`${id}-notes`}>Notes</FieldLabel>
						<Textarea
							id={`${id}-notes`}
							rows={2}
							maxLength={500}
							value={value.notes}
							disabled={disabled}
							onChange={(e) => set("notes", e.target.value)}
						/>
					</Field>
				</CollapsibleContent>
			</Collapsible>
		</FieldGroup>
	);
}
