"""Builds REPORT.md and verdicts.json from the audit's per-game verdicts.

    python3 scripts/slot-defaults/audit-2026-11-27/build-report.py <audit dir>

<audit dir> holds games.json (slug, closeness, mechanic_class, campaigns) and
games/<slug>/verdict.json, as tmp/slot-audit/audit-game.mjs and the auditors
wrote them (BRIEF.md beside this file says how each game was judged).
"""
import collections
import glob
import json
import os
import re
import sys

src = sys.argv[1]
out = os.path.dirname(os.path.abspath(__file__))
games = {g["slug"]: g for g in json.load(open(f"{src}/games.json"))}
verdicts = sorted(
    (json.load(open(f)) for f in glob.glob(f"{src}/games/*/verdict.json")),
    key=lambda v: (-games.get(v["slug"], {}).get("campaigns", 0), v["slug"]),
)
json.dump(verdicts, open(f"{out}/verdicts.json", "w"), indent=1, ensure_ascii=False)

camp = lambda v: games.get(v["slug"], {}).get("campaigns", 0)
fid = collections.Counter(v.get("fidelity") for v in verdicts)
fid_c = collections.Counter(v.get("fidelity") for v in verdicts if camp(v))
ORDER = ["good", "ok", "weak", "broken"]

ENGINE = {
    "Wild, win and collected multipliers": r"multiplier",
    "Win tiers that escalate (BIG to MEGA to …)": r"tier|escalat",
    "A free-spins round (counter, growing multiplier, retrigger)": r"free[- ]spins",
    "A banner or emblem behind the win title": r"banner|emblem",
    "Special hold-and-win coins (collectors, upgrades, growing blocks)": r"special (hold|coin)|collector|upgrade",
    "Held reels with a respin": r"held reel|respin",
    "Wheel and pick bonuses": r"wheel|pick bonus",
    "Mystery symbols": r"mystery",
    "Megaways symbols that span the reel's width": r"megaways",
    "Separate reel strips instead of one panel": r"reel strips|separate(d)? reel",
}
engine = collections.defaultdict(set)
for v in verdicts:
    for d in v.get("differences", []):
        if d.get("fix") != "engine":
            continue
        text = f"{d.get('how', '')} {d.get('real', '')}".lower()
        for name, pattern in ENGINE.items():
            if re.search(pattern, text):
                engine[name].add(v["slug"])

area = collections.Counter()
for v in verdicts:
    for d in v.get("differences", []):
        area[(d.get("area"), d.get("fix"))] += 1

lines = []
w = lines.append
w("# Built slots against the real games: audit of 2026-11-27")
w("")
w(
    f"Every game with a built slot in production ({len(games)}) was rendered from production art "
    "(its default spec and its game UI list, 9:16, six moments) and compared with the package's "
    "reference stills of the real game, its facts and its described gameplay videos. "
    f"{len(verdicts)} verdicts are in; each game's full list of differences, with the exact spec "
    "path to change where the engine can already do it, is in `verdicts.json`. `BRIEF.md` is what "
    "each auditor was asked to check."
)
w("")
w("## How close they are")
w("")
w("| | All games | Games with campaigns |")
w("| --- | --- | --- |")
for k in ORDER:
    w(f"| {k} | {fid.get(k, 0)} | {fid_c.get(k, 0)} |")
w("")
w("## Limits of this audit")
w("")
w("- One format (9:16) and still frames, not motion; 16:9, 4:5 and 1:1 were not rendered.")
w("- The slot was rendered on its own, as the slot builder shows it. In an ad the reels fit the video's slot box, so \"empty lower half\" and \"slot too small\" findings matter in the builder, not in ads.")
w("- Hold-and-win games' win screens fall after the last sampled moment (12 s); they were judged from the spec, and \"TOTAL WIN $0\" there is the round still running.")
w("- Until 11:13 the helper drew no game UI; those games were rendered again and their game UI findings rewritten.")
w("- The verdicts are a model's reading of pictures and data. Each proposed change needs a render beside the reference before it is applied.")
w("")
w("## What differs, by where the fix is")
w("")
w("`data`: the engine can already do it, the game's spec, UI list or look needs changing. `engine`: a feature the engine lacks. `art`: a file the package lacks.")
w("")
w("| Area | data | engine | art |")
w("| --- | --- | --- | --- |")
for a in ["mechanic", "win", "hud", "symbols", "frame", "characters", "logo", "grid", "effects"]:
    w(f"| {a} | {area.get((a, 'data'), 0)} | {area.get((a, 'engine'), 0)} | {area.get((a, 'art'), 0)} |")
w("")
w("## Engine features the games need, by games affected")
w("")
w("| Feature | Games | With campaigns |")
w("| --- | --- | --- |")
for name, slugs in sorted(engine.items(), key=lambda x: -len(x[1])):
    w(f"| {name} | {len(slugs)} | {sum(1 for s in slugs if games.get(s, {}).get('campaigns'))} |")
w("")
w("## Every game")
w("")
w("Games with campaigns first. The numbers are differences by fix: data / engine / art.")
w("")
w("| Game | Campaigns | Fidelity | Fixes | Summary |")
w("| --- | --- | --- | --- | --- |")
for v in verdicts:
    c = collections.Counter(d.get("fix") for d in v.get("differences", []))
    note = " (no reference stills)" if v.get("missing_reference") else ""
    summary = " ".join(str(v.get("summary", "")).split()).replace("|", "/")
    w(f"| {v['slug']} | {camp(v) or ''} | {v.get('fidelity')} | {c.get('data', 0)} / {c.get('engine', 0)} / {c.get('art', 0)} | {summary}{note} |")
missing = sorted(set(games) - {v["slug"] for v in verdicts})
if missing:
    w("")
    w(f"Not audited yet: {', '.join(missing)}.")
open(f"{out}/REPORT.md", "w").write("\n".join(lines) + "\n")
print(len(verdicts), "verdicts;", len(missing), "missing")
