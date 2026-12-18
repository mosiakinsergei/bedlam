import { useEffect, useState } from "react";
import { Button } from "#/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import { PANEL } from "#/render/static";
import { setBrandPanelColorFn } from "./brand-kit.functions";

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * The brand's panel colour: the side panel of its 1920x1080 YouTube ads in
 * the Resizer, under the logo, the copy and the disclaimer.
 */
export function PanelColor({
	brandId,
	color,
}: {
	brandId: string;
	/** As stored; null: a neutral near-black. */
	color: string | null;
}) {
	const [value, setValue] = useState(color ?? "");
	useEffect(() => setValue(color ?? ""), [color]);
	const save = useAction(setBrandPanelColorFn, {
		success: "Panel colour saved",
	});
	const typed = value.trim();
	const valid = typed === "" || HEX.test(typed);
	const changed = (typed || null) !== color;
	return (
		<Field className="max-w-md">
			<FieldLabel htmlFor="panel-color">Panel colour</FieldLabel>
			<div className="flex items-center gap-2">
				<input
					type="color"
					aria-label="Pick the panel colour"
					value={HEX.test(typed) ? typed : PANEL.color}
					onChange={(e) => setValue(e.target.value)}
					className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-1"
				/>
				<Input
					id="panel-color"
					value={value}
					placeholder={PANEL.color}
					maxLength={7}
					aria-invalid={!valid}
					onChange={(e) => setValue(e.target.value)}
					className="w-32 font-mono"
				/>
				<Button
					size="sm"
					disabled={!valid || !changed || save.pending}
					onClick={() => void save.run({ id: brandId, color: typed || null })}
				>
					Save
				</Button>
			</div>
			<FieldDescription>
				The side panel behind the logo, copy and disclaimer in this brand's
				YouTube 16:9 ads from the Resizer. Dark colours work best: it sits under
				white text. Empty uses a neutral near-black.
			</FieldDescription>
			<FormError error={save.error} />
		</Field>
	);
}
