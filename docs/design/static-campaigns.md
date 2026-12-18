# Static campaigns — design

Status: step 1 in production (2026-10-14, PR #26), with follow-ups through 2026-10-15: model choice, game-logo pick, one PSMM offer per campaign, and compliance (disclaimer languages, every badge, the shared AI label, market rules). Steps 2 and 3 are not started; the per-game slot work in videos (`DEVELOPMENT_PLAN.md`, phase 6) comes first and informs step 3. Phase 5 of `DEVELOPMENT_PLAN.md`. Where this doc and the code disagree, the code and the owner decisions at the end win.

## What a person does

1. **Campaigns → New campaign** opens a short questionnaire (shadcn Questionnaire, Radix version; one question per screen, Back always available):
   1. What are you making? **Static ads** · **Video** (either can be added to the other later).
   2. Which game? Search with thumbnails.
   3. What leads the ad? **The character** · **The slot**. Each answer shows one line on what it produces.
   4. Which brand? Logo tiles, so the brand is recognised at a glance.
   5. Which market? Then **OSMM** · **PSMM** with a one-line explanation each.
   6. Anything the AI should know? Optional free text ("Halloween", "push the free spins"). Skippable.
2. **Create** opens the campaign right away. The AI starts at once and results fill in while the person watches:
   - three art options, all text-free (no logo, copy, numbers or disclaimer baked into the pixels);
   - three copy options written in the brand's voice (its copy examples and text styles) and the market's language;
   - PSMM: the welcome offer instead (see Welcome offer).
3. The person picks an art option and a copy option (or types their own). All five formats update together.
4. They adjust only what matters, on the image itself or in a short side panel (see Editor).
5. **Download** gives each format as PNG or JPEG, or all five as one ZIP.

Nothing about models, prompts, which asset the AI used, or job status is shown to members. Admins get a collapsed **Details** section with that information for debugging.

## Editor

```
┌──────────────────────────────────────────────┬──────────────────────┐
│  [Square][Portrait][Landscape][Reels][Stories]│  Art                 │
│                                              │   (3 options, pick)  │
│         ┌───────────────────────┐            │   Ask for a change…  │
│         │  logo                 │            │   Assets it may use ▸│
│         │                       │            │   Position · Scale   │
│         │       art             │            │  Copy                │
│         │                       │            │   (3 options, pick)  │
│         │  HEADLINE (editable)  │            │   Size               │
│         │  subline              │            │  Logo                │
│         │  disclaimer + badge   │            │   Light/dark · Shadow│
│         └───────────────────────┘            │  Disclaimer          │
│  ☐ Safe zones     Apply to: all · this format │   (approved variants)│
└──────────────────────────────────────────────┴──────────────────────┘
```

- **Logo**: drag it, or nudge with arrow keys / buttons; size; shadow on or off; light or dark version of the brand's logo.
- **Game logo and copy**: the game's logo from its manifest sits directly above the copy and moves with it, with its own size. Double-click the copy on the image to type; drag or nudge the block; one size control.
- **Art**: drag to reposition; Art size scales it from covering the canvas down to showing the whole picture over a blurred copy of itself.
- Drags snap back to the element's centred (default) position when close, with a guide line.
- **Disclaimer**: choose the language among the market's approved disclaimer variants (shared with the video); editing the text itself stays in Admin → Compliance. Every badge of the market shows, in order. The **AI label** is one image shared by all European markets; a person switches it on or off per campaign, and it shows before the badges.
- **Game logo**: pick one of the game's manifest logos for every format (static and video), or leave it automatic.
- **Image model**: pick from a short list (Admin sets the default); it applies to the next art made.
- **Safe zones** on or off (preview only, as in the video preview).
- Changes apply to all formats by default, or to one format on top ("Apply to: this format"), as the video settings already do.
- Dragging is never the only way: every move has buttons and arrow keys, and the selected element has a visible focus ring.

The editor shows the ad as the actual template component (the same React code that produces the final file) scaled to fit, not a picture of it, so copy edits and drags are instant.

## Art

### Character-led

- The script model writes three clearly different still prompts from the game's manifest (profile, described assets) and the brief, the way motion concepts already do, but without needing a video script first.
- The image model draws each in **tall** (2:3). Every format uses the picked art itself, resized by the template (owner decision: no redrawn versions, since a recomposition came back as a different picture).
- **1200×628** uses the picked art expanded with fal.ai **Bria Expand**: the original pixels stay at full height near the left and the scene is painted out to an exact 2400×1256 canvas. It is made once per pick, in the background.
- The prompt asks for calm space where the logo and copy go and forbids text, numbers, currency and logos in the image.

### Slot-led

Owner decision (2026-10-14): the art is **based on the real slot**, and little of it is redrawn.

- The slot image usually comes from the game's static assets (a slot screenshot is often among them); a frame from a gameplay recording, grabbed at the manifest's "reels stopped" moment or a moment the person scrubs to, is the second source.
- The prompt tells the image model to keep the slot itself as it is (reels, symbols, layout, any numbers) and to beautify it in described ways: frame, glow, light, effects, the scene and the character around it.
- "Feature a 1000x multiplier" becomes a template element in the game's win style (the same style the video's win counter uses), so it can be edited and checked against the market's rules rather than baked into the pixels.

### Iterating

- Select the art, type a change ("make the character realistic", "night instead of day"), and get a new version; earlier versions stay in a small history strip and any of them can be picked again.
- **Assets it may use** (collapsed by default) shows the game's described assets with the AI's choice preselected; the person can add or remove some before asking for a change.
- Each change is an image edit of the selected art with the chosen assets as references. The wide expansion follows the newly picked art automatically.

## Reuse

Built 2026-10-15 as the owner decided: **Reuse** on a campaign asks brand, market and channel (preselected to the current ones) and makes a new campaign linked to the original, reused as it is (no change request):

- the picked stills, clips, packshots and art are copied, not checked again against the new market's rules (whoever reuses it has judged them);
- logo, fonts, disclaimer, badges and AI label come from the new brand and market;
- when the brand or market changes, every copy slot starts as lorem ipsum, and no file is made until it is written;
- every editor setting (positions, sizes, shadow) carries over; the disclaimer variant only within the same market;
- the reels: the picked take where the win reads the same; otherwise new takes from every slot model and edits of the picked take to the new amount; a new gameplay moment (another win rule) starts slot production afresh.

The person lands on the new campaign, and the original stays untouched.

## Static ↔ video

A campaign is one game for one brand, market and channel, with optional **static** and **video** parts shown as two tabs on the campaign page.

- **Static → video**: **Make a video** writes the script with the campaign's copy and its picked character art as the hook concept (so the concept step is skipped), then continues with the current motion pipeline (clips, wide reframe, packshots, renders).
- **Video → static**: **Make static ads** uses the chosen concept still (and packshots for square and wide) as the art and the script's headline as the copy.

## Welcome offer (PSMM)

PSMM ads carry the brand's welcome offer instead of the copy, as in the brands' reference ads (Betinia and QuickCasino, 2026-10-14): an optional intro line, the first amount set large ("100%"), a connector ("Välkomstbonus upp till"), the second amount set large ("2500 kr").

- The standard arrangement (owner's golden standard, 2026-10-14): an optional intro line; the first amount with one word as large beside it ("100% BONUS"); the connector stacked in two short lines beside the second amount ("OP / TIL 1000 KR"). "Connector on its own line" remains as the alternative ("Connector position"). Markets that allow no welcome offer (Ontario) show copy instead.
- One offer per campaign: the static ads and the whole video show the same offer, edited in the static editor, the script card or the video preview.
- Amounts use the brand's offer text style; the intro and connector its subline style. The block is taller than the copy (in Reels it fills the copy and offer zones), with the game logo above it.
- The AI fills the parts from the market's approved PSMM disclaimer and suggests three intro lines. Every part is the person's text: languages, amounts and "up to" change per market, so nothing is predefined. Files need an offer.

## Compliance

- Disclaimer and badge come from the market's approved records; a market without one can't be downloaded and the page says so.
- Win display follows the market's win limit: where no win may show, the multiplier/win element is unavailable and copy with amounts or currency is flagged.
- The market's rules (Admin → Compliance → Rules) go into the art and copy prompts and every image prompt; the check before download also covers the welcome offer, the win within the offer, and copy wording ("big win", US spelling in Ontario, promised wins).

## Data model (additive)

- `campaigns` gains `focus` (`character` | `slot`), `starts_with` (the tab it opens on), `static_copy` (JSON: the lines, their suggestions, the PSMM offer and intro suggestions), `static_settings` (JSON: `all` plus per-format overrides, the logo version, disclaimer variant and offer layout), `ai_label`, and `parent_id` (the campaign it was reused from). `disclaimers` gains `ai_label_file_id`. `win_amount` stays required, as today; static campaigns default it to the market's suggested amount and only show it when a win is on screen.
- New `campaign_images`: one row per generated or captured image: campaign, `shape` (tall, or wide for the expansion), `source` (concept | recompose | edit | reuse | screenshot | from_video), `parent_id` (iteration history and the expansion's source), the person's change request, the asset ids used as references, model, prompt, R2 key, `selected` (the picked tall art).
- New `static_renders`: one row per format and file type per download batch: spec, status, R2 key, size.
- Files are private R2 objects under `campaigns/<id>/static/…`, served through authenticated media routes like the existing campaign files.

## Rendering the files

- A new `StaticAd` Remotion composition, one frame, built from the parts the video template already has (`Picture`, `TwoTone`, `Disclaimer`, `Scrim`, text styles, brand fonts, safe zones). The editor shows it live; the renderer produces the final PNG or JPEG with Remotion's `renderStill`, so downloads match the preview exactly and use the brand's real fonts.
- The render Worker gets a still job type next to video renders. Stills take seconds, so a download waits for the files rather than queueing for minutes.
- The render container image has to be rebuilt for the new template. Owner decision (2026-10-14): no local Docker; the image is built remotely, and the owner tests through an app preview, which uses the same (shared) render Worker as production. The renderer change is additive, so production videos are unaffected.

## Build order

1. **Static core** (done, PR #26): migration, the questionnaire, character-led art, copy and offer suggestions, the game logo, the wide expansion, the editor, downloads.
2. **Iterate and reuse**: change requests on art with the asset picker and history, Reuse, static ↔ video conversion.
3. **Slot-led**: frame capture from the gameplay recording, scene generation around the real slot, the multiplier/win element.

Each step is its own PR and preview.

## Fixes found while designing

- The video renderer picks the brand logo as `logo_dark ?? logo_light`, but `logo_dark` is labelled "for light backgrounds" while the template expects a logo for dark backgrounds. Static ads default to the logo for dark backgrounds with a switch; the video side is fixed with the motion rework.
- The image call takes one reference image. Edits with several assets need several; OpenRouter's support for that is to be checked, with a single combined reference board as the fallback.

## Owner decisions (2026-10-14)

1. Rendering uses the same renderer as the videos; no Docker on the owner's Mac.
2. Slot-led art keeps the real slot (from the static assets or a gameplay frame) and only beautifies it.
3. Disclaimers are picked from the market's approved variants; the AI label is a per-campaign human switch.
4. One campaign holds a static part and a video part, as two tabs.
5. The AI label is an image per disclaimer, switched on per campaign.
6. Every format uses the picked art; 1200×628 is a resize of it with an expand model, never a redrawn picture.
7. PSMM shows the welcome offer, fully editable, in the brand's arrangement.
8. The game logo sits above the copy.
