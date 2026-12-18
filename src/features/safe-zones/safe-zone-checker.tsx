import { Button } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
	createFileInputController,
	FileInput,
	FileInputDropzone,
	FileInputTrigger,
	type FileRejection,
} from "@ui-sdk/react/file-input";
import {
	SegmentedControl,
	SegmentedControlIndicator,
	SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { TriangleAlert, Upload, X } from "lucide-react";
import { useEffect, useState } from "react";
import { PageHeader } from "#/features/admin/admin-ui";
import {
	CHECK_FORMAT_IDS,
	CHECK_FORMATS,
	type CheckFormatId,
	detectFormat,
	sizeProblems,
} from "./formats";
import { InstagramPhone } from "./instagram-phone";

const ACCEPT = [
	"image/*",
	"video/mp4",
	"video/webm",
	"video/quicktime",
	".mov",
];
const SCALES = { s: 0.5, m: 0.68, l: 0.9 } as const;
type ScaleKey = keyof typeof SCALES;

const formatItems = CHECK_FORMAT_IDS.map((id) => ({
	value: id,
	label: CHECK_FORMATS[id].label,
}));

const fileIds = new WeakMap<File, string>();
let nextId = 0;
const idOf = (file: File) => {
	let id = fileIds.get(file);
	if (!id) {
		id = `f${nextId++}`;
		fileIds.set(file, id);
	}
	return id;
};

export function SafeZoneChecker() {
	const [controller] = useState(createFileInputController);
	const [files, setFiles] = useState<File[]>([]);
	const [rejected, setRejected] = useState<FileRejection[]>([]);
	const [showZones, setShowZones] = useState(true);
	const [showUi, setShowUi] = useState(true);
	const [scale, setScale] = useState<ScaleKey>("m");

	return (
		<FileInput
			multiple
			accept={ACCEPT}
			controller={controller}
			value={files}
			onValueChange={(value) => {
				setFiles(value);
				setRejected([]);
			}}
			onReject={setRejected}
			className="flex max-w-none flex-col gap-6 p-4 md:p-6"
		>
			<PageHeader
				title="Safe zones"
				description="Add a pack of finished ads. Each file's format comes from its name (PSMM or OSMM, Stories, Reels or Post, and the size), and it's shown in an iPhone with Instagram on top and the safe zones over it. Files stay in your browser."
				actions={
					<FileInputTrigger>
						<Upload aria-hidden="true" className="size-4" />
						Add files
					</FileInputTrigger>
				}
			/>

			<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
				<Field className="flex-row items-center gap-2">
					<Switch checked={showZones} onCheckedChange={setShowZones}>
						<SwitchThumb />
					</Switch>
					<FieldLabel className="text-sm">Safe zones</FieldLabel>
				</Field>
				<Field className="flex-row items-center gap-2">
					<Switch checked={showUi} onCheckedChange={setShowUi}>
						<SwitchThumb />
					</Switch>
					<FieldLabel className="text-sm">Instagram UI</FieldLabel>
				</Field>
				<SegmentedControl
					aria-label="Phone size"
					value={scale}
					onValueChange={(v) => v && setScale(v as ScaleKey)}
				>
					<SegmentedControlIndicator />
					<SegmentedControlItem value="s">Small</SegmentedControlItem>
					<SegmentedControlItem value="m">Medium</SegmentedControlItem>
					<SegmentedControlItem value="l">Large</SegmentedControlItem>
				</SegmentedControl>
				<Legend />
				{files.length > 0 && (
					<Button className="ml-auto" onClick={() => controller.clear()}>
						Clear all
					</Button>
				)}
			</div>

			{rejected.length > 0 && (
				<p className="text-sm text-destructive" role="status">
					Left out (not an image or video):{" "}
					{rejected.map((r) => r.file.name).join(", ")}
				</p>
			)}

			{files.length === 0 ? (
				<FileInputDropzone className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-8 text-center data-[drag-accept]:border-primary data-[drag-accept]:bg-muted">
					<Upload aria-hidden="true" className="size-6 text-muted-foreground" />
					<p className="font-medium">Drop a pack of ads here</p>
					<p className="max-w-md text-sm text-muted-foreground">
						Name files like <code>Game_PSMM_Stories_1080x1920.png</code> or{" "}
						<code>Game_OSMM_Reels.mp4</code>. Images and MP4, WebM or MOV
						videos.
					</p>
					<FileInputTrigger>Browse files</FileInputTrigger>
				</FileInputDropzone>
			) : (
				<FileInputDropzone
					target="document"
					className="pointer-events-none fixed inset-0 z-50 hidden items-center justify-center bg-background/80 text-lg font-medium data-[dragging]:flex"
				>
					Drop to add
				</FileInputDropzone>
			)}

			{files.length > 0 && (
				<ul className="flex flex-wrap gap-6" aria-label="Ads">
					{files.map((file) => (
						<AdCard
							key={idOf(file)}
							file={file}
							onRemove={() => controller.removeFile(file)}
							showZones={showZones}
							showUi={showUi}
							scale={SCALES[scale]}
						/>
					))}
				</ul>
			)}
		</FileInput>
	);
}

function Legend() {
	return (
		<span className="flex items-center gap-3 text-xs text-muted-foreground">
			<span className="flex items-center gap-1.5">
				<span className="size-3 rounded-sm bg-[rgb(68_147_89/0.6)]" /> Unsafe
			</span>
			<span className="flex items-center gap-1.5">
				<span className="size-3 rounded-sm bg-[rgb(160_40_45/0.7)]" />{" "}
				Disclaimer
			</span>
		</span>
	);
}

type Meta = {
	url: string;
	kind: "image" | "video";
	size: [number, number] | null;
};

function useMedia(file: File): Meta | null {
	const [meta, setMeta] = useState<Meta | null>(null);
	useEffect(() => {
		const url = URL.createObjectURL(file);
		const kind =
			file.type.startsWith("video/") || /\.mov$/i.test(file.name)
				? "video"
				: "image";
		let live = true;
		const done = (size: [number, number] | null) =>
			live && setMeta({ url, kind, size });
		if (kind === "video") {
			const v = document.createElement("video");
			v.preload = "metadata";
			v.onloadedmetadata = () => done([v.videoWidth, v.videoHeight]);
			v.onerror = () => done(null);
			v.src = url;
		} else {
			const img = new Image();
			img.onload = () => done([img.naturalWidth, img.naturalHeight]);
			img.onerror = () => done(null);
			img.src = url;
		}
		return () => {
			live = false;
			URL.revokeObjectURL(url);
		};
	}, [file]);
	return meta;
}

function AdCard({
	file,
	onRemove,
	showZones,
	showUi,
	scale,
}: {
	file: File;
	onRemove: () => void;
	showZones: boolean;
	showUi: boolean;
	scale: number;
}) {
	const meta = useMedia(file);
	const [picked, setPicked] = useState<CheckFormatId | null>(null);
	const detection = detectFormat(file.name, meta?.kind ?? "image", meta?.size);
	const formatId = picked ?? detection.format;
	const format = formatId ? CHECK_FORMATS[formatId] : null;
	const problems =
		format && meta ? sizeProblems(format, meta.size, detection.namedSize) : [];

	return (
		<li
			className="flex flex-col gap-3"
			style={{ width: Math.max(414 * scale, 240) }}
		>
			<div className="flex items-start gap-2">
				<div className="flex min-w-0 flex-1 flex-col">
					<span className="truncate text-sm font-medium" title={file.name}>
						{file.name}
					</span>
					<span className="text-xs text-muted-foreground">
						{meta?.size ? `${meta.size[0]}×${meta.size[1]}` : "Reading size…"}
						{meta && ` · ${meta.kind === "video" ? "Video" : "Image"}`}
					</span>
				</div>
				<Button aria-label={`Remove ${file.name}`} onClick={onRemove}>
					<X aria-hidden="true" />
				</Button>
			</div>

			<Select
				aria-label={`Format of ${file.name}`}
				items={formatItems}
				value={formatId}
				onValueChange={(v) => setPicked(v as CheckFormatId | null)}
				placeholder="Pick a format"
			>
				<SelectTrigger className="w-full justify-between">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{formatItems.map((item) => (
						<SelectItem key={item.value} value={item.value}>
							{item.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>

			{!formatId && (
				<p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
					<TriangleAlert
						aria-hidden="true"
						className="mt-px size-3.5 shrink-0"
					/>
					{detection.reason} Pick its format.
				</p>
			)}
			{problems.map((p) => (
				<p
					key={p}
					className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400"
				>
					<TriangleAlert
						aria-hidden="true"
						className="mt-px size-3.5 shrink-0"
					/>
					{p}
				</p>
			))}
			{format && <p className="text-xs text-muted-foreground">{format.note}</p>}

			{format && meta ? (
				<InstagramPhone
					format={format}
					media={meta}
					showZones={showZones}
					showUi={showUi}
					scale={scale}
				/>
			) : (
				<div
					className="flex items-center justify-center rounded-[40px] border border-dashed text-sm text-muted-foreground"
					style={{ width: 414 * scale, height: 868 * scale }}
				>
					{meta ? "Pick a format to preview" : "Loading…"}
				</div>
			)}
		</li>
	);
}
