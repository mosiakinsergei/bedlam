import { useNavigate } from "@tanstack/react-router";
import { Copy } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import { MarketFlag } from "#/components/market-flag";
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
import { Field, FieldGroup, FieldLabel } from "#/components/ui/field";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { Spinner } from "#/components/ui/spinner";
import { FormError } from "#/features/admin/admin-ui";
import { CHANNELS, type Channel } from "#/features/automation/formats";
import { useAction } from "#/lib/use-action";
import { reuseCampaignFn } from "./campaigns.functions";
import { getNewCampaignDataFn } from "./static.functions";

type Choices = Awaited<ReturnType<typeof getNewCampaignDataFn>>;

const SLOTS_SAID = {
	kept: "The reels are kept.",
	remade:
		"The win reads differently, so new reels are being made; pick one in Video.",
	new: "The gameplay moment changed; new reels start when you open Video.",
	none: "",
} as const;

/**
 * Reuse: the campaign as it is, for another brand, market or channel. The
 * picked pictures, clips and art carry over; copy is written again.
 */
export function ReuseDialog({
	campaign,
}: {
	campaign: {
		id: string;
		brand: { id: string };
		market: { id: string };
		channel: Channel;
	};
}) {
	const navigate = useNavigate();
	const reuse = useAction(reuseCampaignFn);
	const [open, setOpen] = useState(false);
	const [choices, setChoices] = useState<Choices | null>(null);
	const [brandId, setBrandId] = useState(campaign.brand.id);
	const [marketId, setMarketId] = useState(campaign.market.id);
	const [channel, setChannel] = useState<Channel>(campaign.channel);

	const [loadFailed, setLoadFailed] = useState(false);
	useEffect(() => {
		if (!open || choices || loadFailed) return;
		getNewCampaignDataFn()
			.then(setChoices)
			.catch(() => setLoadFailed(true));
	}, [open, choices, loadFailed]);

	const brand = choices?.brands.find((b) => b.id === brandId);
	const own = choices?.markets.filter((m) => brand?.marketIds.includes(m.id));
	const other = choices?.markets.filter(
		(m) => !brand?.marketIds.includes(m.id),
	);
	const same =
		brandId === campaign.brand.id &&
		marketId === campaign.market.id &&
		channel === campaign.channel;
	const newCopy =
		brandId !== campaign.brand.id || marketId !== campaign.market.id;

	async function submit(event: FormEvent) {
		event.preventDefault();
		const result = await reuse.run({
			id: campaign.id,
			brandId,
			marketId,
			channel,
		});
		if (!result?.ok) return;
		setOpen(false);
		toast.success(
			["Campaign reused.", SLOTS_SAID[result.value.slots]]
				.filter(Boolean)
				.join(" "),
		);
		await navigate({
			to: "/campaigns/$campaignId",
			params: { campaignId: result.value.id },
		});
	}

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>
				<Button variant="outline" size="sm">
					<Copy data-icon="inline-start" />
					Reuse
				</Button>
			</DialogTrigger>
			<DialogContent>
				<form onSubmit={submit} className="flex flex-col gap-4">
					<DialogHeader>
						<DialogTitle>Reuse this campaign</DialogTitle>
						<DialogDescription>
							A new campaign with the same picked stills, clips and art. The
							logo, disclaimer and badges follow the brand and market you pick.
							{newCopy &&
								" The copy starts as lorem ipsum for you to write; files can't be made until you do."}
						</DialogDescription>
					</DialogHeader>
					<FormError error={reuse.error} />
					{loadFailed && (
						<div
							role="alert"
							className="flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-sm"
						>
							<span className="min-w-0 flex-1">
								The brands and markets couldn't load.
							</span>
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={() => setLoadFailed(false)}
							>
								Try again
							</Button>
						</div>
					)}
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="reuse-brand">Brand</FieldLabel>
							<Select
								value={brandId}
								onValueChange={setBrandId}
								disabled={!choices}
							>
								<SelectTrigger id="reuse-brand">
									<SelectValue placeholder="Loading…" />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{choices?.brands.map((b) => (
											<SelectItem key={b.id} value={b.id}>
												{b.name}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						<Field>
							<FieldLabel htmlFor="reuse-market">Market</FieldLabel>
							<Select
								value={marketId}
								onValueChange={setMarketId}
								disabled={!choices}
							>
								<SelectTrigger id="reuse-market">
									<SelectValue placeholder="Loading…" />
								</SelectTrigger>
								<SelectContent>
									{own && own.length > 0 && (
										<SelectGroup>
											<SelectLabel>{brand?.name}'s markets</SelectLabel>
											{own.map((m) => (
												<SelectItem key={m.id} value={m.id}>
													<MarketFlag code={m.code} />
													{m.name}
												</SelectItem>
											))}
										</SelectGroup>
									)}
									<SelectGroup>
										{own && own.length > 0 && (
											<SelectLabel>Other markets</SelectLabel>
										)}
										{other?.map((m) => (
											<SelectItem key={m.id} value={m.id}>
												<MarketFlag code={m.code} />
												{m.name}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
						<Field>
							<FieldLabel htmlFor="reuse-channel">Channel</FieldLabel>
							<Select
								value={channel}
								onValueChange={(v) => setChannel(v as Channel)}
							>
								<SelectTrigger id="reuse-channel">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{CHANNELS.map((c) => (
											<SelectItem key={c} value={c}>
												{c.toUpperCase()}
											</SelectItem>
										))}
									</SelectGroup>
								</SelectContent>
							</Select>
						</Field>
					</FieldGroup>
					<DialogFooter className="items-center">
						{choices && same && (
							<p className="text-sm text-muted-foreground sm:mr-auto">
								Change the brand, market or channel to reuse it.
							</p>
						)}
						<Button type="submit" disabled={!choices || same || reuse.pending}>
							{reuse.pending ? (
								<Spinner data-icon="inline-start" />
							) : (
								<Copy data-icon="inline-start" />
							)}
							{reuse.pending ? "Copying…" : "Reuse"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
