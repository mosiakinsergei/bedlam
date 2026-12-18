"""Renders a game's changed default and lays it beside the real game.

    python3 scripts/slot-defaults/2026-11-27-batch-2/compare.py <slug> [times] [format]

Run the batch script for the slug first (it writes after/<slug>.json). Renders
that spec and game UI list from production art (read only; needs the repo
.env at ENV_FILE or ../../../.env) at `times` (default 1,3,5,7,9,12; seconds,
past the end repeats the last frame) and writes
tmp/slot-defaults-renders/<slug>/sheet_<format>.jpg: the reference stills of
the real game on the top row (from AUDIT_DIR/games/<slug>/ref-*.jpg when that
folder is on disk), the new render below, and the old render under it.
"""
import glob
import os
import subprocess
import sys

from PIL import Image

slug = sys.argv[1]
times = sys.argv[2] if len(sys.argv) > 2 else "1,3,5,7,9,12"
fmt = sys.argv[3] if len(sys.argv) > 3 else "9:16"
here = os.path.dirname(os.path.abspath(__file__))
env = os.environ.get("ENV_FILE") or next(
    (p for p in (".env", "../../../.env") if os.path.exists(p)), ".env"
)
audit = os.environ.get("AUDIT_DIR", "../../../tmp/slot-audit")
out = f"tmp/slot-defaults-renders/{slug}"
os.makedirs(out, exist_ok=True)
run = subprocess.run(
    ["node", f"--env-file={env}", "scripts/render-built-slot.mjs", slug, out, "--prod",
     "--spec", f"{here}/after/{slug}.json", "--formats", fmt, "--times", times],
    capture_output=True, text=True,
)
tail = [l for l in (run.stdout + run.stderr).splitlines() if "PixiJS" not in l and l.strip()]
if run.returncode != 0:
    print("\n".join(tail[-12:]))
    sys.exit(1)
tag = fmt.replace(":", "x")
H = 560
def fit(path):
    im = Image.open(path).convert("RGB")
    return im.resize((round(im.width * H / im.height), H))
rows = []
refs = sorted(glob.glob(f"{audit}/games/{slug}/ref-*.jpg"))
if refs:
    rows.append([fit(p) for p in refs])
rows.append([fit(f"{out}/{slug}_{tag}_{t}s.png") for t in times.split(",")])
old = [p for p in (f"{audit}/games/{slug}/{slug}_{tag}_{t}s.png" for t in times.split(",")) if os.path.exists(p)]
if old:
    rows.append([fit(p) for p in old])
for f in glob.glob(f"{out}/*_again.png"):
    os.remove(f)
W = max(sum(i.width + 8 for i in r) for r in rows)
sheet = Image.new("RGB", (W, (H + 8) * len(rows)), (255, 255, 255))
for y, r in enumerate(rows):
    x = 0
    for im in r:
        sheet.paste(im, (x, y * (H + 8)))
        x += im.width + 8
path = f"{out}/sheet_{tag}.jpg"
sheet.save(path, quality=84)
print(f"{path}: rows = {'real game, ' if refs else ''}new{', old' if old else ''}")
