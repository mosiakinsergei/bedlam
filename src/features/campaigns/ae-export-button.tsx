import { FileDown } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { briefError } from "#/lib/friendly-error";
import { describeError } from "#/lib/use-action";
import type { AeFootage } from "#/server/db/campaign-export.server";
import { getAeExportFn, getAeFootageFn } from "./campaigns.functions";

/** How long an export waits for the AE copies of WebM footage. */
const COPY_WAIT_MS = 8 * 60 * 1000;
const COPY_POLL_MS = 5000;

const waiting = (footage: AeFootage) =>
	Object.values(footage).some(
		(f) => f.state === "queued" || f.state === "converting",
	);

/**
 * After Effects imports no WebM: the cut-out slot take (and any WebM
 * recording) goes in as a MOV the render Worker makes. Usually made when
 * the cut-out came in; otherwise the export waits for it here. Whatever
 * isn't ready in time is left to a placeholder, and the package says so.
 */
async function waitForAeCopies(
	campaignId: string,
	footage: AeFootage,
	setStatus: (status: string) => void,
	signal: AbortSignal,
) {
	const until = Date.now() + COPY_WAIT_MS;
	let current = footage;
	while (waiting(current) && Date.now() < until) {
		setStatus("Making the slot cut-out's After Effects copy (MOV with alpha)…");
		await new Promise((resolve) => setTimeout(resolve, COPY_POLL_MS));
		if (signal.aborted)
			throw new DOMException("Export cancelled", "AbortError");
		const next = await getAeFootageFn({ data: { id: campaignId } });
		if (next.ok) current = next.value;
	}
	return current;
}

/**
 * Saves the campaign's videos as an After Effects package (a ZIP with the
 * footage, an import script and a README), from the saved settings: what
 * Bedlam renders. `prepare` first saves the working area as it stands; it
 * returns false when that failed. The packer loads only when pressed. No
 * explanatory note beside it (owner, 2026-10-23).
 */
export function AeExportButton({
	campaignId,
	prepare,
}: {
	campaignId: string;
	prepare?: () => Promise<boolean>;
}) {
	const [status, setStatus] = useState<string | null>(null);
	const abort = useRef<AbortController | null>(null);

	const run = async () => {
		const controller = new AbortController();
		abort.current = controller;
		setStatus("Preparing…");
		try {
			if (prepare && !(await prepare())) return;
			const info = await getAeExportFn({ data: { id: campaignId } });
			if (!info.ok) throw new Error(info.message);
			info.value.aeFootage = await waitForAeCopies(
				campaignId,
				info.value.aeFootage,
				setStatus,
				controller.signal,
			);
			const { exportAePackage } = await import("./ae-export/package");
			const done = await exportAePackage(
				info.value,
				(message) => setStatus(message),
				controller.signal,
				campaignId,
			);
			toast.success("After Effects package saved", {
				description: `${done.name}.zip, ${done.formats} formats${
					done.skipped.length
						? `; ${done.skipped.length} files couldn't be downloaded (listed in the package)`
						: ""
				}.`,
			});
		} catch (cause) {
			if ((cause as Error)?.name !== "AbortError")
				toast.error("The After Effects export failed", {
					description: briefError(describeError(cause)),
				});
		} finally {
			abort.current = null;
			setStatus(null);
		}
	};

	return (
		<div className="flex min-w-0 flex-col gap-1">
			<div className="flex flex-wrap items-center gap-2">
				<Button
					variant="outline"
					disabled={status !== null}
					onClick={() => void run()}
				>
					{status ? (
						<Spinner data-icon="inline-start" />
					) : (
						<FileDown data-icon="inline-start" />
					)}
					Export to After Effects
				</Button>
				{status && (
					<Button variant="ghost" onClick={() => abort.current?.abort()}>
						Cancel
					</Button>
				)}
			</div>
			<p className="truncate text-sm text-muted-foreground" aria-live="polite">
				{status}
			</p>
		</div>
	);
}
