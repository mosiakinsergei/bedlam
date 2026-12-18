import {
	FileInput,
	FileInputDropzone,
	FileInputTrigger,
} from "@ui-sdk/react/file-input";
import { Upload } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "#/lib/utils";

const NONE: File[] = [];

/**
 * Where files come in: dropped, pasted or picked with the button. It keeps
 * none itself and hands each batch to `onFiles`, files of another type
 * included, so whoever takes them can say what is wrong with each.
 */
export function FileDrop({
	accept,
	multiple,
	disabled,
	title,
	hint,
	browseLabel,
	onFiles,
	className,
}: {
	accept: string | readonly string[];
	multiple?: boolean;
	disabled?: boolean;
	title: ReactNode;
	hint?: ReactNode;
	browseLabel: string;
	onFiles: (files: File[]) => void;
	className?: string;
}) {
	return (
		<FileInput
			accept={accept}
			multiple={multiple}
			disabled={disabled}
			value={NONE}
			onValueChange={(files) => files.length && onFiles(files)}
			onReject={(rejected) => onFiles(rejected.map((r) => r.file))}
			className="max-w-none"
		>
			<FileInputDropzone
				className={cn(
					"flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-input p-6 text-center text-sm text-muted-foreground transition-colors data-[dragging]:border-solid data-[dragging]:border-primary data-[dragging]:bg-accent",
					className,
				)}
			>
				<Upload aria-hidden="true" className="size-5" />
				<p className="font-medium text-foreground">{title}</p>
				{hint && <p className="max-w-prose text-xs">{hint}</p>}
				<FileInputTrigger className="mt-1">{browseLabel}</FileInputTrigger>
			</FileInputDropzone>
		</FileInput>
	);
}
