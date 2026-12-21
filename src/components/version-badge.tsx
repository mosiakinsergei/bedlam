declare const __BUILD_SHA__: string;
declare const __BUILD_TIME__: string;

const REPO = "https://github.com/mosiakinsergei/bedlam";

/** dd.mm.yy HH:MM UTC */
function formatBuildTime(iso: string) {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "";
	const p = (n: number) => String(n).padStart(2, "0");
	return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${String(d.getUTCFullYear()).slice(2)} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

/** The deployed commit and build time, bottom right; links to the commit. */
export function VersionBadge() {
	const sha = __BUILD_SHA__;
	const time = formatBuildTime(__BUILD_TIME__);
	const short = sha ? sha.slice(0, 7) : "dev";
	const label = time ? `${short} · ${time}` : short;
	const className =
		"fixed right-2 bottom-1 z-10 font-mono text-[10px] text-muted-foreground/70 hover:text-foreground print:hidden";
	return sha ? (
		<a
			href={`${REPO}/commit/${sha}`}
			target="_blank"
			rel="noreferrer"
			className={className}
			title="Deployed version"
		>
			{label}
		</a>
	) : (
		<span className={className}>{label}</span>
	);
}
