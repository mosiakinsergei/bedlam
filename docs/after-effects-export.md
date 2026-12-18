# Export to After Effects

The campaign page's **Preview and adjust** card has an **Export to After Effects** button next to **Open the preview** (and below the preview once it is open). It saves one ZIP that a motion designer unzips and opens in After Effects with `File > Scripts > Run Script File… > Import to After Effects.jsx`. The script builds a project with the same footage, timing, positions and text as Bedlam's Remotion renders, as editable layers.

The export uses the **saved** render settings (what the next render uses), like the renders. Unsaved changes in the preview are not included.

## How it works

- `getAeExportFn` (`src/features/campaigns/campaigns.functions.ts`, `requireUser`, a read) returns the five formats' render props exactly as the live preview gets them (`previewSpecs`: the same `buildRenderSpecs` the renderer uses, with file references turned into authenticated `/media/render-preview/…` URLs), the brand, market, game and channel, Bedlam's latest finished render of each format, and the brand fonts' uploaded file names (`src/server/db/campaign-export.server.ts`). No prompts, models or job details.
- The browser measures the props (`measureProps`, as the preview does), loads the brand fonts (`loadRenderFonts`, shared with the template), and builds the description with `describeAePackage` (`src/features/campaigns/ae-export/describe.ts`): a pure function from render props to a JSON description of files, comps and layers. It reuses the template's own geometry (`layoutOf`, `slotStage`, `heroPlacement`, `adjustPlacement`, `twoToneLines`, `disclaimerMetrics`) and timing (`hookSeconds`, `footageSeconds`, `packshotSeconds`, Remotion's `spring`/`interpolate`), so anything a person moves or sizes in the preview, including the slot's placement, arrives in AE the same way.
- `buildJsx` (`jsx.ts`) embeds the description in an ES3 ExtendScript; `buildReadme` (`readme.ts`) writes the designer's README; `package.ts` fetches every file through the same signed-in endpoints and streams them into a ZIP with `fflate` (media stored as is, nothing transcoded), then downloads it.

**Why a ZIP built in the browser:** the files already reach the signed-in browser from Bedlam's private media endpoints (R2 stays private); the copy has to be measured with the brand's fonts exactly as the template measures it, which only the browser can do; and a Worker would have to hold or re-stream gigabytes of footage inside its memory and CPU limits. A single ZIP works in every browser, unlike the Slot Studio's Chrome-only folder picker. The package is capped at 2 GB.

## Package layout and naming

All names come from `src/features/campaigns/ae-export/naming.ts`.

```
Brand_MARKET_Game_CHANNEL_YYYY-MM-DD_HH-MM/      (also the ZIP's name)
  Import to After Effects.jsx
  README.txt
  Sources/Footage/     Hook_Clip.mp4, Hook_Clip_Landscape.mp4, Slot_Take_Cutout.mov (ProRes 4444 with alpha, made from Bedlam's WebM) or Slot_Take.mp4, Gameplay_Recording.mp4 (a WebM recording comes as an H.264 .mov)
  Sources/Images/      Brand_Logo, Game_Logo, Game_Logo_Wide, Game_Background, Hook_Still, Packshot_Tall/Wide, Badge_1…, AI_Label, Offer_Box, Offer_Ribbon, Free_Spins_Icon
  Sources/Shades/      Shade_<Format>_<Part>.png: gradients Bedlam draws in CSS, rendered to PNG
  Sources/Reference/   Reference_<Format>.mp4: Bedlam's own render, when there is one
  Fonts/               the brand's font files, as uploaded
```

- Fields are joined with `_`; words inside a field with `-` (ASCII letters and digits only).
- A file is named by its role; a second file wanting the same name gets `_2`.
- Project: `<package>/Sources` (with the folders above), `Elements`, `Sections`, `Resizes`.
- Comps: a resize is `<Format> <W>x<H>` (`Reels 1080x1920`); its sections `<Format> - 1 Hook`, `- 2 Gameplay`, `- 3 Packshot`, placed back to back in the resize as Remotion's `<Sequence>`s are; its elements `<Format> - Copy Opening`, `- Copy Closing`, `- Disclaimer`, `- Offer`, `- Hook Character`, `- Packshot Image`.
- Layers start with an upper-case group: `BG`, `HOOK`, `SLOT`, `WIN`, `PACK`, `COPY`, `OFFER`, `LOGO`, `DISCLAIMER`, `FX`, `GUIDE`, `REF`, `SECTION` (`COPY Line 1`, `DISCLAIMER Badge 2`, `FX Win Flood`). Each layer's comment says what Bedlam does with it.

## What becomes what

| Bedlam | After Effects |
| --- | --- |
| Hook clip, slot take, gameplay recording | Footage layers of the original files; the hook at Bedlam's 1.2x (stretch 83.3%), the recording cropped by a mask and started at the picked second, the slot's trims as masks |
| Stills, logos, badges, AI label, offer art | Footage layers, contained and trimmed as the template draws them |
| Copy (two-tone lines), win amount, offer, disclaimer | Text layers in the brand's styles: font (PostScript name), size, colour, outline, shadow and glow (Drop Shadow), tracking. Gradient fills use Gradient Ramp + Set Matte with the gradient's first and last colours; a style with a gradient and an outline is two layers |
| Win counter | Text with a Source Text expression counting up over 1.4 s, the pop as scale keys |
| Animations | Keyframes sampled per frame from the template's own springs and easings: the hook's dive (scale, blur, brightness), the slot's zoom in and out, the copy and logo coming in, the packshot push, the win's shake (on the Gameplay section layer) |
| Background push and 70% brightness | Scale keys and a 30% black solid |
| Gradients (shade, vignette, fades, logo, copy and disclaimer shadows, flash, flood, head glow) | PNGs drawn from the same CSS gradients; the flood and head glow are animated with scale and opacity (an approximation of a growing gradient) |
| Brightness and blur filters | Levels (output/input white) and Gaussian Blur |
| Safe zones, disclaimer and offer zones | `GUIDE Safe Zones`, a shape guide layer |
| Bedlam's render | `REF Bedlam Render`, a hidden guide layer |

**Not rebuilt (placeholders):** sparkles, gold rays, the coin and symbol bursts, the reel frame around a recording and the glare sweeps are drawn in code every frame. Named `FX … (not exported)` null layers mark where and when each plays; the REF layer shows them. CSS saturation boosts and the recording's inner shadow are left out.

**Offer as Bedlam sets it (2026-10-28):** the export draws the template's own Offer component offscreen at each format's size and reads where each line lands, so every layout (side, inline, rotated, first-line, plaque…) comes out as in Bedlam: one text layer per line in its brand style and size (`OFFER Amount 1`, `OFFER Words 2`…), the rotated connector turned upright, the free spins icon where it is drawn. The plaque box and ribbon still sit over the whole copy box, and the rotated layout's panel is drawn in code, so match those against the REF layer. If the measurement fails, the parts fall back to a simple stack. Word spacing other than 0 isn't carried into the text.

Images served without a file extension (game logo and background from the library, `/media/<id>`) are redrawn as PNG, and Bedlam's renders go in as MP4, so none arrive as `.bin`.

**Compliance:** the disclaimer text, every badge in the market's order and the AI label (first, at half the badges' height) are laid out by the template's own `disclaimerMetrics`; the README asks designers to keep them as they are.

**Typography set in the editor (2026-11-27):** each copy line comes in the brand style, size, letter spacing, alignment and rotation a person set in the working area. Texts a person added are text layers in the resize itself, `TEXT Added <n> Line <m>`, one set per run of sections they show in, fading in over 8 frames. A rotated copy block's soft shadow layer is not turned.

**The slot alone (2026-11-09):** the slot builder has its own **Export slot to After Effects**: the builder's draft in the format shown, its own framing and background, as one comp of the same layer clips plus `BG Background`. No ad, copy, fonts or reference render; its README says so.

## Tests

`src/features/campaigns/ae-export/ae-export.test.ts`: naming, the description (sections, timing, placement read from the render settings, compliance order, offer, references, no prompts), the script parsed as ES3 and run end to end against a stand-in for AE's scripting objects, a snapshot of the script template, colours and font-name reading.

`test/ae-copy.test.ts`: the ffmpeg command for AE copies (libvpx decoding VP9 alpha, ProRes 4444) and how the app asks for and finds them.

The first real import (2026-10-23) found three problems, now fixed:

- **WebM footage.** AE imports no WebM, and it can't read VP9 alpha. The render Worker's preview container makes a MOV copy beside the original (`<key>.ae.mov`): ProRes 4444 with alpha, or H.264 without. The export packs the copy instead, and waits for it if needed. WebP and AVIF images are redrawn as PNG.
- **Brightness.** Levels' white points can't be keyframed (`canVaryOverTime` is false). Levels is now set at the strongest value and animated through Effect Opacity. Any property that can't vary over time is held at its first value, and the script reports it.
- **Ranges.** A spring-sampled opacity reached 100.46. The description clamps bounded values, and the script also clamps to each property's `minValue`/`maxValue`.

Still to check in AE: SVG brand logos (AE 2025+), the Set Matte effect property names, and paragraph text placement (`boxTextPos`).
