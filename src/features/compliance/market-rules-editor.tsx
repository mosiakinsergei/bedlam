import { Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import { FormError } from "#/features/admin/admin-ui";
import { saveMarketRulesFn } from "#/features/automation/compliance.functions";
import { useAction } from "#/lib/use-action";
import { MARKET_RULES, type MarketRuleId, type MarketRules } from "./rules";

/**
 * Admin: which of the fixed rules apply in a market, and a note. The AI
 * writing scripts, copy and image and video prompts follows them; the
 * checks before rendering enforce the ones a machine can check.
 */
export function MarketRulesEditor({
	marketId,
	saved,
	revision,
}: {
	marketId: string;
	saved: MarketRules;
	/** 0 when the market has no rules saved yet. */
	revision: number;
}) {
	const [rules, setRules] = useState<MarketRuleId[]>(saved.rules);
	const [notes, setNotes] = useState(saved.notes);
	const save = useAction(saveMarketRulesFn, { success: "Rules saved" });
	const savedJson = JSON.stringify(saved);
	useEffect(() => {
		const s = JSON.parse(savedJson) as MarketRules;
		setRules(s.rules);
		setNotes(s.notes);
	}, [savedJson]);
	const dirty =
		JSON.stringify({ rules: [...rules].sort(), notes }) !==
		JSON.stringify({ rules: [...saved.rules].sort(), notes: saved.notes });
	const toggle = (id: MarketRuleId, on: boolean) =>
		setRules((list) => (on ? [...list, id] : list.filter((r) => r !== id)));
	return (
		<FieldSet>
			<FieldLegend variant="label">Rules</FieldLegend>
			<FieldDescription>
				Given to the AI that writes the scripts, copy and image and video
				prompts. People creating campaigns see them as a tooltip only.
			</FieldDescription>
			<FieldGroup className="grid gap-2 sm:grid-cols-2">
				{MARKET_RULES.map((r) => {
					const id = `rule-${marketId}-${r.id}`;
					return (
						<Field key={r.id} orientation="horizontal">
							<Checkbox
								id={id}
								checked={rules.includes(r.id)}
								onCheckedChange={(on) => toggle(r.id, on === true)}
							/>
							<FieldLabel htmlFor={id} className="font-normal" title={r.ai}>
								{r.label}
							</FieldLabel>
						</Field>
					);
				})}
			</FieldGroup>
			<Field>
				<FieldLabel htmlFor={`rules-notes-${marketId}`}>
					Note for the AI
				</FieldLabel>
				<Textarea
					id={`rules-notes-${marketId}`}
					rows={3}
					maxLength={2000}
					value={notes}
					onChange={(e) => setNotes(e.target.value)}
				/>
				<FieldDescription>
					Anything the switches don't cover, in plain words.
				</FieldDescription>
			</Field>
			<FormError error={save.error} />
			<div>
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={!dirty || save.pending}
					onClick={() => void save.run({ marketId, revision, rules, notes })}
				>
					{save.pending ? (
						<Spinner data-icon="inline-start" />
					) : (
						<Save data-icon="inline-start" />
					)}
					Save rules
				</Button>
			</div>
		</FieldSet>
	);
}
