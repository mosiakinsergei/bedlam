# Ad sizes and safe zones

The owner's set of 2026-10-23. **These are the only valid channel × size pairs.** Anything else (an OSMM 1:1 or 4:5, 1200×628 for any channel) is legacy: it is never offered or rendered again, but files and settings made with it still read.

| Channel | Format (`ad_formats.id`) | Size | Reference PNG |
| --- | --- | --- | --- |
| PSMM | Stories (`stories`) | 1080×1920 | `safe-zones/PSMM_1080x1920_Stories.png` |
| PSMM | Reels (`reels`) | 1080×1920 | `safe-zones/PSMM_1080x1920_Reels.png` |
| PSMM | Post 4:5 (`portrait`) | 1080×1350 | `safe-zones/PSMM_1080x1350_Post.png` |
| PSMM | Post 1:1 (`square`) | 1080×1080 | `safe-zones/PSMM_1080x1080_Post.png` |
| OSMM | Reels (`reels`) | 1080×1920 | `safe-zones/OSMM_1080x1920_Reels.png` |
| OSMM | Stories (`stories`) | 1080×1920 | `safe-zones/OSMM_1080x1920_Stories.png` |
| PGM | YouTube in-stream 16:9 (`youtube`) | 1920×1080 | `safe-zones/PGM_1920x1080_YouTube.png` |

Legacy: `landscape` 1200×628 (every channel), and OSMM in `square` and `portrait`.

In code the list is `VALID_FORMATS` in `src/features/automation/formats.ts`; the app checks it, so it holds whether or not migration 0045 has run. The table `ad_formats` holds the zones below (migration 0045) and mirrors the list in its `channels` column. PGM is never a campaign's channel: a person adds a YouTube PGM version to an existing campaign (owner, 2026-10-23; migration 0046), which renders only `youtube`, with the wide layout scaled to 1920×1080 between the corner chips and the disclaimer (`src/render/layout.ts`, `src/render/static.ts`).

## Measured zones

Pixels on the format's canvas, `[x, y, width, height]` from the top left. Measured from the per-format PNGs (green = unsafe, clear = safe, red = disclaimer) by scanning every row for its runs of colour; a semi-transparent anti-aliased edge counts as unsafe. The annotated guides (`SafeZone Guide Video PSMM.png`, `SafeZone Guide Video OSMM.png`, `Video YouTube and PGM.png`) give the rules and the YouTube numbers, which match the PNG exactly. The guides are in the owner's pack, not in the repository.

| Channel · format | Unsafe top | Unsafe bottom | Side margins | Safe boxes (`safe`) | Disclaimer (`disclaimer`) | Other |
| --- | --- | --- | --- | --- | --- | --- |
| PSMM · Stories | 145 | 343 (1577–1920) | 65 / 65 | `[65,145,950,1432]` | `[65,1741,950,141]` (red band y 1741–1882, inside the side margins) | — |
| PSMM · Reels | 119 | 440 (1480–1920) | 60 / 60 above y 1007 (the right side to y 1019 in the PNG of 2026-11-19), 170 / 170 below | `[60,119,960,888]`, `[170,1007,740,355]` | `[170,1362,740,118]` | — |
| PSMM · Post 4:5 | 33 | 33 | 33 / 33 | `[33,33,1014,1284]` | none: anywhere inside the safe zone (templates use the bottom: `[73,1182,934,135]`) | — |
| PSMM · Post 1:1 | 33 | 33 | 33 / 33 | `[33,33,1014,1014]` | none: anywhere inside the safe zone (templates use `[73,912,934,135]`) | — |
| OSMM · Reels | 222 | 250 (1670–1920) | 60 / 60 above y 1028, 170 / 170 below | `[60,222,960,806]`, `[170,1028,740,507]` | `[170,1535,740,135]` | `cover: [0,285,1080,1350]` |
| OSMM · Stories | 145 | 50 (1870–1920) | 65 / 65 | `[65,145,950,1725]` | none (templates use `[105,1735,870,135]`) | `brandLogo: false` |
| PGM · YouTube | 133–183 (corners) | 222 (corners) | none outside the corners | `[644,0,1073,133]`, `[644,133,1276,50]`, `[0,183,1920,675]` | `[705,858,871,222]` (the gap between the bottom chips) | — |

No format has an `offer` box any more: the offer stays inside the safe boxes.

### UI overlays (why the zones are where they are)

- **Stories (Instagram):** status bar, progress bar and account row on top; the reply field and buttons at the bottom.
- **Reels:** account and caption bottom-left, the like/comment/share column on the right of the lower part, hence the narrower lower column (x 170–910).
- **Posts (Instagram feed 4:5, Facebook feed 1:1):** 33 px all round; the platform's header and buttons sit outside the media.
- **YouTube in-stream:** top-left advertiser chip and channel name 644×183, top-right info and menu 203×133, bottom-left advertiser card with "Visit site" 705×222, bottom-right Skip button and player controls 344×222. Clear area 871×675 between the bottom blocks and 1073 wide between the top blocks. Google's own guidance is stricter (162 px right edge full height, 387 px bottom full width); the owner's zone covers the UI's footprint, not the controls bar that shows on hover.

### Rules from the guides

- The offer and the disclaimer stay inside the safe zone (every format). PSMM Stories: the disclaimer stays inside the safe zone **and** the red band, which is why its box is the band narrowed to the 65 px side margins.
- **OSMM Stories carry no brand logo** (`brandLogo: false`): the templates, the editors' handles and the After Effects export leave it out.
- **OSMM Reels** are for animation. A static Reels cover shows only its centre 4:5 in the profile grid, `cover: [0,285,1080,1350]` (measured on the guide's "Cover REEL Static"); the static editor draws it dashed.
- PGM YouTube: logo, copy and disclaimer avoid the four corner blocks; the guide places the disclaimer in the bottom gap.
- **Resizer YouTube (owner, 2026-11-10):** a panel in the brand's colour down the left or right (33–50% of the width, fading into the picture over 15%) carries the brand logo, the copy and the disclaimer, all inside the full-width safe box `[0,183,1920,675]`, so the disclaimer sits at the panel's foot above the bottom chips, not in the bottom gap. The game logo is over the picture. `panelGeometry` and `panelLayout` in `src/render/static.ts`. Campaigns' PGM version keeps the wide layout and the bottom gap.

## Spain's warning box

From 13.11.2026 every Spanish ad carries the regulator's warning in a box (the ADD team's list; all materials before 5/12). Measured on the owner's examples of 2026-11-16, one per format, with the zones drawn over them:

| Channel · format | Box (outer, `[x, y, w, h]`) | Text column |
| --- | --- | --- |
| OSMM · Stories | `[0,1582,1080,288]`, foot on the safe area's (1870) | x 65–1015 |
| PSMM · Stories | `[0,1289,1080,288]`, foot on the safe area's (1577), above the "Learn more" button | x 65–1015 |
| OSMM · Reels | `[0,1382,1080,288]`, foot at 1670 (the old disclaimer zone's) | x 170–910 |
| PSMM · Reels | `[0,1192,1080,288]`, foot at 1480 | x 170–910 |
| PSMM · Post 1:1 | `[0,918,1080,162]`, docked to the canvas edge | x 33–1047 |
| PSMM · Post 4:5 | `[0,1147,1080,203]`, docked to the canvas edge | x 33–1047 |
| PGM · YouTube | `[0,696,1920,162]`, foot on the full-width safe box (858); **no example yet**, same rule applied | inside the border |

The rule (`src/render/warning-box.ts`): the full width, 15% of the height, an 18 px black border, white fill; its foot on the last row text may use (the posts, whose 33 px margin is thinner than the border, dock to the canvas edge); the text inside the border and the safe column. Helvetica Bold in black, drawn with Arimo Bold (the open face with Helvetica's metrics; Helvetica can't be bundled): the harm message at up to 5.4% of the width, wrapped and balanced, the line "Solo para mayores de 18 años · www.juegoseguro.es" at 60% of it, split at the dot where the column is too narrow (Reels). The ad's own disclaimer line (the AI label and "Aplican términos y condiciones."; Spain has no badges since 0064) moves to a strip just above the box, and the template's boxes above are squeezed in proportion (`squeezeFor`) so nothing overlaps. A still shows one warning, the formats of a pack taking them in turn; a video shows each for 3 seconds, in turn, the whole way through. A market has the box when it has approved disclaimer texts named `warning-…`.

## Where the zones are used

- `ad_formats.zones` (JSON per channel: `safe`, `offer`, `disclaimer`, optional `cover` and `brandLogo`), edited under Admin → AI models & formats.
- Render specs (`renderFormatOf`), built only for the channel's valid formats (`formatsFor`, `validZones`).
- Template layouts (`src/render/layout.ts`, `src/render/static.ts`): per-format boxes kept between the top of the safe area and the disclaimer by `fitToBand`; unit-tested against these zones (`src/features/automation/safe-zones.test.ts`).
- The editors' safe-zone overlay (`src/render/zone-overlay.tsx`): disclaimer red, offer blue, cover dashed white.
- The After Effects export's `GUIDE Safe Zones` layer: safe boxes green, disclaimer red.

## Storing the PNGs

The overlays are drawn from the measured boxes, so they need no images. The seven per-format PNGs (about 76 KB in all) are kept in `docs/safe-zones/` as the reference to re-measure from; they are not served by the app and not uploaded to R2. Should designers want the exact artwork as an overlay, add them as private brand-independent files behind the same authenticated media endpoint as compliance images, never in `public/`.
