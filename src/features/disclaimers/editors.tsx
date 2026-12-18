import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "#/components/ui/dialog";
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from "#/components/ui/field";
import { Spinner } from "#/components/ui/spinner";
import { Textarea } from "#/components/ui/textarea";
import { ConfirmAction, FormError } from "#/features/admin/admin-ui";
import { useAction } from "#/lib/use-action";
import type {
	LibraryBrandText,
	LibraryOffer,
} from "#/server/db/disclaimer-library.server";
import {
	deleteBrandDisclaimerFn,
	deleteOfferFn,
	saveBrandDisclaimerFn,
	saveOfferFn,
} from "./disclaimers.functions";
import type { Product } from "./schemas";

/** Admin edits on the Disclaimers page: welcome offers and brands' own texts. */

const PRODUCT_LABEL: Record<Product, string> = {
	casino: "casino",
	sport: "sport",
};

function EditDialog({
	trigger,
	title,
	description,
	children,
	open,
	onOpenChange,
}: {
	trigger: ReactNode;
	title: string;
	description: string;
	children: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				{children}
			</DialogContent>
		</Dialog>
	);
}

/**
 * Adds or changes a market's welcome offer, every brand's or one brand's.
 * A sport offer may carry its own terms; a casino offer's are the PSMM
 * disclaimer.
 */
export function OfferEditor({
	marketId,
	marketName,
	brand,
	product,
	offer,
}: {
	marketId: string;
	marketName: string;
	/** The brand the offer is for; null for every brand. */
	brand: { id: string; name: string } | null;
	product: Product;
	/** The offer to change; adds one when it belongs to another brand or none. */
	offer: LibraryOffer | null;
}) {
	const [open, setOpen] = useState(false);
	const editing = offer && offer.brandId === (brand?.id ?? null) ? offer : null;
	const [text, setText] = useState("");
	const [terms, setTerms] = useState("");
	const [note, setNote] = useState("");
	const save = useAction(saveOfferFn, { success: "Offer saved" });
	const remove = useAction(deleteOfferFn, { success: "Offer removed" });
	const who = brand ? `${brand.name} in ${marketName}` : marketName;
	const onOpenChange = (next: boolean) => {
		if (next) {
			setText(editing?.offer ?? offer?.offer ?? "");
			setTerms(editing?.terms ?? "");
			setNote(editing?.note ?? "");
		}
		setOpen(next);
	};
	const submit = async () => {
		const result = await save.run({
			id: editing?.id,
			revision: editing?.revision,
			marketId,
			brandId: brand?.id ?? null,
			product,
			offer: text,
			terms: product === "sport" ? terms : null,
			note,
		});
		if (result?.ok) setOpen(false);
	};
	return (
		<div className="flex items-center gap-1">
			<EditDialog
				open={open}
				onOpenChange={onOpenChange}
				title={`${editing ? "Edit" : "Add"} the ${PRODUCT_LABEL[product]} offer`}
				description={`For ${who}. Line breaks are kept where you type them.`}
				trigger={
					<Button type="button" variant="ghost" size="sm">
						{editing ? (
							<Pencil data-icon="inline-start" />
						) : (
							<Plus data-icon="inline-start" />
						)}
						{editing
							? "Edit offer"
							: brand
								? `Own offer for ${brand.name}`
								: "Add offer"}
					</Button>
				}
			>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="offer-text">Offer</FieldLabel>
						<Textarea
							id="offer-text"
							value={text}
							rows={3}
							onChange={(e) => setText(e.target.value)}
						/>
					</Field>
					{product === "sport" && (
						<Field>
							<FieldLabel htmlFor="offer-terms">Terms</FieldLabel>
							<Textarea
								id="offer-terms"
								value={terms}
								rows={6}
								onChange={(e) => setTerms(e.target.value)}
							/>
							<FieldDescription>
								Empty: the market's PSMM disclaimer applies.
							</FieldDescription>
						</Field>
					)}
					<Field>
						<FieldLabel htmlFor="offer-note">Note</FieldLabel>
						<Textarea
							id="offer-note"
							value={note}
							rows={2}
							placeholder="Such as an update coming, and by when"
							onChange={(e) => setNote(e.target.value)}
						/>
					</Field>
				</FieldGroup>
				<FormError error={save.error} />
				<DialogFooter>
					<Button
						type="button"
						disabled={!text.trim() || save.pending}
						onClick={() => void submit()}
					>
						{save.pending && <Spinner data-icon="inline-start" />}
						Save
					</Button>
				</DialogFooter>
			</EditDialog>
			{editing && (
				<ConfirmAction
					title={`Remove the ${PRODUCT_LABEL[product]} offer?`}
					description={
						brand
							? `${brand.name} then shows ${marketName}'s offer for every brand, if there is one.`
							: `${marketName} then shows no ${PRODUCT_LABEL[product]} offer.`
					}
					confirmLabel="Remove"
					onConfirm={() => remove.run({ id: editing.id })}
					trigger={
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							aria-label="Remove the offer"
						>
							<Trash2 />
						</Button>
					}
				/>
			)}
		</div>
	);
}

/**
 * A brand's own disclaimer in a market, replacing the market's for its
 * campaigns and Resizer exports. Removing it goes back to the market's.
 */
export function BrandTextEditor({
	marketId,
	marketName,
	brand,
	channel,
	variant,
	current,
	own,
}: {
	marketId: string;
	marketName: string;
	brand: { id: string; name: string };
	channel: "osmm" | "psmm";
	variant: string;
	/** The text shown now, the starting point for a new one. */
	current: string;
	own: LibraryBrandText | null;
}) {
	const [open, setOpen] = useState(false);
	const [body, setBody] = useState("");
	const save = useAction(saveBrandDisclaimerFn, {
		success: "Disclaimer saved",
	});
	const remove = useAction(deleteBrandDisclaimerFn, {
		success: `${brand.name} uses ${marketName}'s text again`,
	});
	const submit = async () => {
		const result = await save.run({
			id: own?.id,
			revision: own?.revision,
			marketId,
			brandId: brand.id,
			channel,
			variant,
			body,
		});
		if (result?.ok) setOpen(false);
	};
	return (
		<div className="flex items-center gap-1">
			<EditDialog
				open={open}
				onOpenChange={(next) => {
					if (next) setBody(own?.body ?? current);
					setOpen(next);
				}}
				title={`${brand.name}'s ${channel.toUpperCase()} disclaimer`}
				description={`Replaces ${marketName}'s text in ${brand.name}'s campaigns and Resizer exports, for a licence or wording only this brand has.`}
				trigger={
					<Button type="button" variant="ghost" size="sm">
						<Pencil data-icon="inline-start" />
						{own ? "Edit brand's text" : `Own text for ${brand.name}`}
					</Button>
				}
			>
				<Field>
					<FieldLabel htmlFor="brand-text">Disclaimer</FieldLabel>
					<Textarea
						id="brand-text"
						value={body}
						rows={6}
						onChange={(e) => setBody(e.target.value)}
					/>
				</Field>
				<FormError error={save.error} />
				<DialogFooter>
					<Button
						type="button"
						disabled={!body.trim() || save.pending}
						onClick={() => void submit()}
					>
						{save.pending && <Spinner data-icon="inline-start" />}
						Save
					</Button>
				</DialogFooter>
			</EditDialog>
			{own && (
				<ConfirmAction
					title={`Use ${marketName}'s text for ${brand.name}?`}
					description={`${brand.name}'s own ${channel.toUpperCase()} text is removed; its ads show the market's again.`}
					confirmLabel="Remove"
					onConfirm={() => remove.run({ id: own.id })}
					trigger={
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							aria-label={`Remove ${brand.name}'s own text`}
						>
							<Trash2 />
						</Button>
					}
				/>
			)}
		</div>
	);
}
