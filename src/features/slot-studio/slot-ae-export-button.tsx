import { FileDown } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { briefError } from "#/lib/friendly-error";
import { describeError } from "#/lib/use-action";
import type { SlotFormat } from "#/render/built-slot/formats";
import { type SlotSource, useBuiltSlot } from "./built-slot-store";

/**
 * Saves the slot alone (as the builder shows it, in the format shown) as
 * an After Effects package; the campaign page's export has the whole video.
 * The exporter loads only when pressed.
 */
export function SlotAeExportButton({
	source,
	gameName,
	format,
}: {
	source: SlotSource;
	gameName: string;
	format: SlotFormat;
}) {
	const store = useBuiltSlot();
	const [status, setStatus] = useState<string | null>(null);
	const abort = useRef<AbortController | null>(null);
	const built = store?.state?.built;
	if (!store || !built) return null;

	const run = async () => {
		const controller = new AbortController();
		abort.current = controller;
		setStatus("Preparing…");
		try {
			const { exportSlotAePackage } = await import("./slot-ae-export");
			const done = await exportSlotAePackage({
				source,
				gameName,
				format,
				game: built.game,
				spec: built.spec,
				progress: (message) => setStatus(message),
				signal: controller.signal,
			});
			const left = done.missing.length + done.skipped.length;
			toast.success("Slot saved for After Effects", {
				description: `${done.name}.zip${
					left ? `; ${left} layers are missing (listed in the package)` : ""
				}.`,
			});
		} catch (cause) {
			if ((cause as Error)?.name !== "AbortError")
				toast.error("The slot's After Effects export failed", {
					description: briefError(describeError(cause)),
				});
		} finally {
			abort.current = null;
			setStatus(null);
		}
	};

	return (
		<div className="flex min-w-0 items-center gap-2">
			{status && (
				<p
					className="max-w-40 truncate text-sm text-muted-foreground sm:max-w-64"
					aria-live="polite"
				>
					{status}
				</p>
			)}
			{status && (
				<Button
					size="sm"
					variant="ghost"
					onClick={() => abort.current?.abort()}
				>
					Cancel
				</Button>
			)}
			<Button
				size="sm"
				variant="outline"
				disabled={status !== null || store.saving}
				title={
					store.saving ? "Saving the slot first…" : `The slot alone, ${format}`
				}
				onClick={() => void run()}
			>
				{status ? (
					<Spinner data-icon="inline-start" />
				) : (
					<FileDown data-icon="inline-start" />
				)}
				{source.buildId
					? "Export to After Effects"
					: "Export slot to After Effects"}
			</Button>
		</div>
	);
}
