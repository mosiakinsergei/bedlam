> **Historical.** The original ad-automation proposal (2026-10-02). Much of it was built in the pilot and has since been reshaped by the overhaul: campaigns are core and open to every member, the manifest is assembled from asset descriptions, and static campaigns join motion ones. Its asset preparation guide and motion design notes remain useful background. Current scope lives in `DEVELOPMENT_PLAN.md` and `CLAUDE.md`.

# Slot Ad Automation: Overview, Development Plan & Asset Prep Guide

Oct 2, 2026 · @Eli

## Overview

The goal: a person picks a game, brand, market, channel and offer in the library app, and gets the 5-format video pack back without a motion designer touching it. Designers move from building every pack to building one reusable kit per game.

**Today**, every pack is built by hand:

1. A motion designer picks a hook for the game and generates it with AI.
2. They edit the whole video in After Effects: slot footage, effects on the slot, win sequence, packshot.
3. They resize it into 5 formats (story, reels, 4:5, 1:1, 1.91:1), adjusting for each safe zone.
4. They repeat steps 2 and 3 for every brand, market and channel, even though most of the video is identical.

**Target**: split every video into three layers and only build each layer once.

| Layer | What it contains | Changes per | Built by | How often |
| --- | --- | --- | --- | --- |
| Game | Hook clips per character style, edited spin sequence with effects, win module, transitions, game packshot | Game and character style; same for PSMM and OSMM | Motion designer, AI-assisted hook | Once per game |
| Brand and market | Brand logo, copy style, offer copy, disclaimer, currency format, language, plus per-request win amount and multipliers | Brand × market × channel | Data in D1 and R2 | Edited in the app, never in AE |
| Format | Layout per size: where text, logo, disclaimer and slot sit | Size (5 formats) | Template rules, built once | Once, shared by all games |

A new request (say Betinia DK, PSMM, "100% op til 1000 kr") then needs zero design work if the game kit exists and the requested character style already has an approved hook: the render engine takes the game layer, fills the brand and market layer from the database, and lays it out 5 times.

AI has two jobs in this system, and neither is the volume lever:

- **Building game kits faster**: an LLM reads the game's tagged assets and proposes a hook and script; a video model generates the hook clip; the designer approves.
- **Reading requests**: an LLM checks the typed offer against the market's rules and the disclaimer, and turns free-text requirements ("win no more than 1100 kr, 50x and 100x multipliers fly out") into template parameters before rendering.

The volume lever is the template and database split: one game kit × every brand, market, channel and format.

## What the reference videos show

All three videos follow the same skeleton (character hook → gameplay → win → packshot), but the gameplay treatment, the compliance block and the landscape layout each vary in ways the templates must handle.

|  | Gates of Olympus | Legacy of Dead | Big Bass Splash |
| --- | --- | --- | --- |
| Brand, market, channel | QuickCasino, SE, PSMM | Betinia, DK, OSMM | QuickCasino, SE, PSMM (offer shown) |
| Size, length, fps | 1080×1920, 15.5 s, 30 fps | 1080×1080, 12 s, 25 fps | 1200×628, 10 s, 25 fps |
| Hook (0 to \~2.5 s) | Zeus charges lightning, dives down to Olympus | Pharaoh in a tomb, hieroglyphs light up, a sand vortex swallows the frame | Fisherman reels in a golden bass that swims at the camera |
| Gameplay treatment | Floating slot frame with 3D props breaking out | Slot inside a phone showing the Betinia app, on a stage; the reels pop out in a flaming frame | Plain reels in the left half of the frame |
| Win | "NICE!" screen, counter to 970,00 | Coin burst, 200 | Counter 782.73 to 950.00 |
| Copy | SKA DU MED TILL OLYMPUS? / 100% UPP TILL 2500 KR | FIND DIT NYE FAVORIT-SPIN! (no offer) | SPIL MED VELKOMSTBONUS / 100% UPP TILL 2500KR |
| Packshot | Game logo + copy, \~3 s | Character + game logo + copy, \~5 s | Game logo on canyon background + copy, \~4 s |
| Compliance block | Full Swedish bonus terms paragraph, on from frame 1 | Spillemyndigheden licence badge + "18+. Spil ansvarligt. Stopspillet.dk. Udeluk dig via ROFUS." | Full Swedish bonus terms paragraph |

What this means for the system:

- **The hook is consistently 2.4 to 2.9 s and ends in a full-frame transition made from the character's own action** (lightning, sand vortex, the fish). That becomes a rule for every hook prompt: end on a frame-filling wipe, so the cut into gameplay is hidden.
- **Gameplay treatment is a per-kit choice, not one template.** Three treatments so far: floating frame with props, device mockup, plain reels. Each becomes a reusable AE treatment template.
- **The device mockup pulls in a brand asset.** The Betinia phone shows Betinia's own app UI, so brands need an optional "app screen" asset, and the template must swap it.
- **Landscape is a different composition, not a crop.** At 1200×628 the game sits left and copy sits in a right column; the packshot reflows to centered. Each format needs its own layout, and the hook needs a landscape version composed for it.
- **Compliance blocks differ in structure, not just text.** Sweden: a long terms paragraph. Denmark: a licence badge image plus one short line. A disclaimer record therefore holds text, an optional badge asset and a layout variant.
- **Win amounts are set per request**, because wins are built in AE. The counter can follow the market's number format (970,00 vs 950.00) instead of whatever the footage showed.
- **Frame rates are mixed** (25 and 30 fps). Pick one output standard per channel.
- **QA catch:** the Big Bass SE video's headline "SPIL MED VELKOMSTBONUS" appears to be Danish (Swedish would be "Spela med välkomstbonus"), next to Swedish "UPP TILL" and Swedish terms. This is exactly the kind of error a language check against the market record catches before render.

## System architecture

Keep your existing app, D1 and R2 as the control centre, add Cloudflare Queues for jobs, and add one render node outside Cloudflare that runs After Effects through Nexrender.

&#91;embedded content: system architecture · Cloudflare app and data, one After Effects render node\]

The app never renders anything itself; it writes a job to the queue, and the render node pulls it, fetches files from R2 and uploads the five MP4s back.

**Why After Effects as the render engine, for now.** Your designers already build everything in AE, and their effects, treatments and resizes carry over directly. Nexrender is an open-source tool that opens an AE project, swaps named layers and footage, and renders through `aerender`. A code-based engine like Remotion would run closer to your stack, but it means rebuilding every design in React. Revisit that once templates are stable.

**The render node, practically.** You don't need AE to run or test this; you test through the app by submitting requests and reviewing the MP4s. The render node can be a spare computer signed in with one designer's licence (Creative Cloud licences typically allow sign-in on two computers; confirm with your licence admin), or a designer's own machine while piloting. To check the template file before the render node exists, a designer can run a single Nexrender job locally. A managed AE render service (Plainly is one example) is the fallback if no machine can be spared, since it renders an uploaded project through an API on its own licences.

**What runs where:**

| Part | Runs on | Does |
| --- | --- | --- |
| Library app | TanStack Start on Workers | Game library, kit builder, request form, preview, approval, downloads |
| D1 | Cloudflare | All records, rules, versions, job status |
| R2 | Cloudflare | All files; the render node reads and writes through R2's S3-compatible API |
| Queues | Cloudflare | One message per pack request; retries on failure |
| LLM calls | Worker → LLM API | Hook proposals and scripts at kit-building time; copy checks at request time |
| Video model calls | Worker → Kling, Seedance or similar | Hook clips at kit-building time only, results saved to R2 |
| Render node | Windows or macOS machine with AE licence | Nexrender worker, AE, ffmpeg for final encoding |

**Two flows use this system:**

1. **Kit building** (once per game, designer in the loop): import the manifest → the LLM proposes 2 to 3 hooks from the tagged assets → the video model generates the chosen hook per aspect, in the styles brands use by default → the designer builds the spin sequence and win module in a treatment template → test render → publish the kit.
2. **Pack request** (every request): fill in the form → the LLM checks the copy and turns free-text requirements into parameters → if the requested character style has no approved hook yet, one is generated and waits for designer approval → a job goes to the queue → the render node renders 5 formats → the app shows a preview → the requester approves and downloads.

## Request form

The form has a structured field for everything the template can render, plus one free-text field for anything else; an LLM turns that free text into template parameters and shows them back for confirmation before anything renders.

| Field | Input | Example | Feeds |
| --- | --- | --- | --- |
| Game | Pick from games with a published kit | Gates of Olympus | Game kit |
| Brand | Pick | Betinia | Logo, copy module, compliance |
| Market | Pick | DK | Language, currency format, compliance |
| Channel | PSMM or OSMM | PSMM | Copy and compliance block only; gameplay is the same |
| Headline | Text | SKA DU MED TILL OLYMPUS? | `@headline` |
| Offer (PSMM) | Percent + amount | 100%, 1000 kr | Brand copy module |
| Character style | Brand default, realistic, cartoon, 3D animated | 3D animated | Which hook clip is used or generated |
| Win amount | Number in market currency | 900 | `@win_amount` |
| Multipliers | Multi-pick from the game's multiplier values | 50x, 100x | `@multiplier_*` layers |
| Win style | Pick from the treatment's win presets | Coin burst | Win module preset |
| Requirements | Free text | Win no more than 1100 kr. Multipliers fly out of the slot. | LLM to parameters, or flagged to a designer |
| Formats | Multi-pick, all 5 by default | All | Which format comps render |

**Free-text requirements become parameters, or go to a person.** The LLM maps the text onto the fields above and the template's options, and validates the result: the win is within any cap, the multipliers exist in the game, the amount is formatted for the market. Anything it can't map lands in `unmapped`, and the request goes to a designer instead of rendering something silently wrong.

```json
{
  "win_amount": 900,
  "win_cap": 1100,
  "multipliers": ["50x", "100x"],
  "multiplier_motion": "fly_out",
  "unmapped": []
}
```

**Wins are built in After Effects, not generated by AI.** This is how your designers already work, and it's the right call for automation too: the digits must be exact, and the symbols must match the slot. A game's kit includes a win module, a precomp that counts up to `@win_amount`, flies the chosen multiplier symbols out of the reels, and plays one of the treatment's win presets (coin burst, lightning strike, explosion). A request to show the win vividly maps to a preset and its intensity, not to a prompt.

**Character style changes which hook is used.** Each brand has a default style, and a request can override it. Hook clips are stored per game × style × aspect family. Generating a new style takes two steps: restyle the character still first (image to image), then animate the approved still (image to video). The first request for a style that has no approved hook yet goes to a designer for approval before it renders; every later request reuses it. In prompts, describe the style (a 3D animated feature-film look) rather than naming a studio.

## Data model

D1 holds every record and rule; R2 holds every file. Thirteen tables cover games, character styles, brands, compliance, formats, templates and render jobs.

| Table | Key columns | Notes |
| --- | --- | --- |
| `games` | id, slug, name, provider, status, default\_treatment\_id | status: `assets_in`, `tagged`, `kit_ready`, `retired` |
| `game_assets` | id, game\_id, type, r2\_key, width, height, has\_alpha, description, tags (JSON), approved | type: character, prop, symbol, multiplier, logo, background, frame, win\_screen. `description` is what the LLM reads |
| `game_clips` | id, game\_id, kind, r2\_key, aspect, character\_style\_id, start\_ms, end\_ms, events (JSON), approved | kind: `screencast_raw`, `spin_segment`, `hook`. events: spin\_start, reels\_stop, still\_grid. Only hooks carry a style |
| `game_kits` | id, game\_id, version, treatment\_template\_id, spin\_segment\_ids (JSON), win\_module (JSON), timing (JSON), status | One kit serves PSMM and OSMM. win\_module: multiplier assets, presets, counter style |
| `character_styles` | id, name, prompt\_fragment, reference\_key | realistic, cartoon, 3D animated. prompt\_fragment is the wording used for restyling |
| `brands` | id, slug, name, style\_tokens (JSON), copy\_module\_template\_id, default\_character\_style\_id, logo\_light\_key, logo\_dark\_key, app\_screen\_key | style\_tokens: fonts, colours, gradients, case, spacing |
| `markets` | code, language, currency, number\_format, regulator | SE: sv, SEK, "2 500 kr" · DK: da, DKK, "1.000 kr" |
| `compliance_blocks` | id, brand\_id, market\_code, channel, variant, text, placeholders (JSON), badge\_key, layout\_variant, version, valid\_from, approved\_by | One active row per brand × market × channel × variant. Only compliance edits these |
| `copy_rules` | id, market\_code, channel, offer\_pattern, max\_chars, max\_win\_amount, banned\_terms (JSON) | max\_win\_amount is an optional default cap |
| `formats` | id, width, height, safe\_zones (JSON), layout\_template\_id | 5 rows: story, reels, 4:5, 1:1, 1.91:1 |
| `templates` | id, kind, r2\_key, version, slots (JSON) | kind: `treatment`, `format_layout`, `copy_module`, `win_preset`. slots = the named AE layers the renderer may replace |
| `render_jobs` | id, requested\_by, game\_kit\_id, brand\_id, market\_code, channel, character\_style\_id, copy (JSON), win (JSON), requirements\_text, requirements\_parsed (JSON), versions (JSON), status, created\_at | versions: kit, templates and compliance block used |
| `render_outputs` | id, job\_id, format\_id, r2\_key, status, qa\_status, error | One row per video; 5 per job |

R2 keys mirror the records:

```
games/{game-slug}/...          (see the asset guide below)
brands/{brand-slug}/logo-light.png, logo-dark.png, app-screen.mp4
compliance/{brand}/{market}/{channel}/badge.png
templates/treatments/{name}/v{n}.aep
templates/formats/{format-id}/v{n}.aep
renders/{job-id}/{format-id}.mp4
```

Version everything a render depends on (kit, template, compliance block) and store those versions on `render_jobs`. Then any video can be traced back to the exact disclaimer and template it was built from, which matters when a regulator asks.

## Development plan

Build the template and data layer first and the AI last: phase 1 already removes AE work from every brand, market and format variant, which is most of today's volume.

&#91;embedded content: development roadmap · 4 phases, each closed by a gate\]

Durations are rough estimates assuming 1 to 2 developers and one motion designer part-time; phases 2 and 3 can overlap once phase 1 is stable.

1. **Phase 0, foundation.** Add the tables from the data model to D1 and the R2 key layout. Build manifest import with validation, and a tagging screen where a vision model suggests descriptions and tags and a person confirms them. Prepare one pilot game with the asset guide.
2. **Phase 1, template renders.** Set up the render node on a spare machine with a designer's AE licence, running a Nexrender worker that pulls from Cloudflare Queues. A designer converts the Gates of Olympus template file you already have to the template rules: 5 format comps, the win module, and one copy module per pilot brand. Enter brand style tokens and compliance rows, moved over from Figma, for 2 brands × 2 markets. Build the request form with its structured fields and a job status page. You test everything through the app; no AE needed on your side. The gate is the Danish example from this conversation: Gates of Olympus for a second brand in DK with "100% op til 1000 kr", a 900 kr win and 50x and 100x multipliers, rendered in 5 formats with no one opening AE, and checked by compliance.
3. **Phase 2, kits at scale.** Turn the three treatments seen so far (floating frame, device mockup, plain reels) into templates, each with its win presets. Build the kit builder: pick spin segments on a timeline, attach hooks, test-render, publish. Add LLM request reading (copy check, plus free-text requirements turned into parameters, with anything unmapped sent to a designer), the HTML preview of copy from brand tokens, and the approval step. Produce kits for the top 10 games.
4. **Phase 3, AI hooks and character styles.** The LLM reads a game's tagged assets and proposes 2 to 3 hooks, each with a script and an image-to-video prompt using only `can_do` actions. For each character style, the app restyles the start frame (image to image), a designer approves it, and the video model animates it per aspect family. Clips are stored per game × style × aspect, and requests for a new style wait in a designer approval queue.
5. **After phase 3, rollout.** Work through the remaining games in order of ad volume, and add render nodes when the queue backs up.

## Brand styles and disclaimers

Store brand styles and disclaimers as data in D1, and render them through one AE copy module per brand. Screenshots and HTML each play a supporting role, but neither can be the source of truth.

### Offer and copy styling

| Option | Renders in AE | Text changes per request | Role |
| --- | --- | --- | --- |
| HQ screenshots per brand | Only as images | No: every new amount would need a new screenshot | Reference for designers and QA |
| HTML + CSS | No, AE can't render HTML | Yes | Live preview in the app |
| Style tokens in D1 + an AE copy module per brand | Yes | Yes | Source of truth |

1. **Style tokens** per brand in D1: font families and weights, colours, gradient stops, stroke and glow settings, letter case, letter spacing.
2. **One copy module per brand**, built once by a designer in AE: a precomp with the brand's lockups, such as QuickCasino's large "100%", stacked small "UPP TILL" and large amount, with slots `@headline`, `@offer_pct`, `@offer_upto`, `@offer_amount`. Lockups are layout, not just style, which is why tokens alone aren't enough.
3. **The same tokens drive an HTML and CSS preview** in the app, so the requester sees copy, line breaks and overflow while typing, before a render is spent. It's an approximation; the AE render is the final look.
4. **Screenshots of approved ads** go into `brands/{slug}/reference/` for designers and QA.

### Disclaimers

Disclaimers are exact strings with versions, stored as rows in `compliance_blocks`, with badge files in R2. They are data the renderer pastes in unchanged, not instructions for the LLM and not images.

Each variant of your Figma component becomes one row: for example SE PSMM full terms, SE OSMM short, DK with licence badge. Figma stays the design reference for how the block looks; D1 is the source for what it says, and the renderer reads only D1. Moving them over is a one-time job: one row per variant in a spreadsheet or the app's compliance editor, then compliance approves each row.

| Field | Example |
| --- | --- |
| brand | Betinia |
| market | DK |
| channel | OSMM |
| variant | short-with-badge |
| text | 18+. Spil ansvarligt. Stopspillet.dk. Udeluk dig via ROFUS. |
| badge\_key | compliance/betinia/dk/osmm/spillemyndigheden.svg |
| layout\_variant | badge-left |
| version | 1 |

PSMM terms repeat numbers from the offer ("Bonus 100% upp till 2 500 kr"). Store those as placeholders such as `{offer_pct}` and `{max_bonus}`, filled from the request, so the offer and its terms can never disagree. Store badges as SVG, or PNG at least 1000 px wide with transparency.

## Asset preparation guide for one game

Prepare each game as one folder with numbered subfolders, transparent PNGs for every visual element, long clean screencasts, and a `manifest.json` that describes and tags each file. The manifest is what the app imports into D1 and what the LLM reads, so it matters more than the folder names.

### Folder structure

```
gates-of-olympus/
  manifest.json
  01_logo/            logo.png, logo-animated.mov (optional)
  02_characters/
    zeus/             zeus_full_idle.png, zeus_full_action.png, zeus_portrait.png
  03_symbols/
    high/             crown.png, hourglass.png, ring.png, chalice.png
    low/              gem-blue.png, gem-green.png, ...
    special/          scatter.png, multiplier_2x.png ... multiplier_500x.png
  04_props/           hourglass_3d.png, gem-green_3d.png
  05_backgrounds/     bg_game.png, bg_packshot.png, bg_sky.png
  06_ui/              reel-frame_empty.png, win-screen_nice.png
  07_screencasts/
    raw/              gates-of-olympus_mobile_01.mp4, ..._desktop_01.mp4
  08_audio/           music_loop.wav, sfx_big-win.wav (only if licensed)
  09_reference/       provider brand guide, approved past ads, do/don't notes
  10_hooks/           filled later: approved AI hook clips per aspect
  11_kit/             filled later: the AE kit project
```

Folders 01 to 09 are what you prepare. 10 and 11 are produced during kit building and land in the same R2 prefix, `games/gates-of-olympus/`.

### What to collect

| Asset | Required | Spec | Why the system needs it |
| --- | --- | --- | --- |
| Game logo | Yes | PNG with alpha, ≥ 2000 px wide, no background | Slot frame, packshot, every format |
| Main character(s) | Yes, at least one | PNG with alpha, ≥ 2000 px tall, full body; plus an action pose and a portrait if available | Start frame for hooks in every character style, and the packshot |
| Multiplier symbols | Yes, if the game has multipliers | PNG with alpha, ≥ 512 px, one file per value (2x, 50x, 100x...) | Win module: the multipliers that fly out of the reels |
| Special symbols | Yes | PNG with alpha, ≥ 512 px | Scatter callouts, highlight beats |
| High and low symbols | Yes | PNG with alpha, ≥ 512 px | Win module highlights its winning symbols over the still grid |
| Win screen elements | Yes | PNG with alpha: frame, banner, "big win" type, coins | Win module, so the win looks like the game's own |
| Props | Recommended | PNG with alpha, 3D-looking if the provider kit has them | Elements that break out of the frame (hourglass, gems) |
| Backgrounds | Yes | PNG or JPG, ≥ 2160 px on the long side, no UI, no text | Packshot and gameplay backdrop; must survive a 9:16 and a 1.91:1 crop |
| Empty reel frame | Recommended | PNG with alpha | Floating-frame treatment |
| Game number font | If available | OTF or TTF | Win counter in the game's own typeface |
| Screencasts | Yes | See below | Spin beats |
| Provider brand guide | Yes if one exists | PDF | What may and may not be done with the character, including restyling |

### Screencast rules

Screencasts decide the quality ceiling of every video, so record them deliberately:

1. Record **portrait mobile and landscape desktop** sessions. Vertical formats crop better from portrait footage; the 1.91:1 format needs landscape.
2. Record at **at least 1080p, constant frame rate**, matching your output standard (pick 25 or 30 and stick to it).
3. **No cursor, notifications, browser chrome or personal balance details.** Hide the game's UI bar if the game allows it.
4. Record **clean ordinary spins**, at least 5 per session. Wins are built in AE, so a recorded win isn't needed. What is needed: reels starting and stopping, then 2 to 3 seconds of a still grid after each stop for the win module to build on.
5. Keep the game's own **audio on a separate track** or a separate file, if licensed for use.
6. Never trim in the file itself. Cutting happens by tagging timestamps in the app, so the raw file stays reusable.

### Naming

Lowercase, hyphens inside words, underscores between parts: `{subject}_{variant}.{ext}` inside a folder, `{game}_{device}_{nn}.mp4` for screencasts. No spaces, no version suffixes like "final2"; versions live in D1.

### Tags and descriptions

Every asset gets a free-text `description` and tags from a fixed vocabulary. The description is written for the LLM; tags are for filtering. A vision model can suggest both at upload; a person confirms.

| Tag | Values | Example (Zeus) |
| --- | --- | --- |
| `role` | character, symbol, multiplier, prop, logo, background, frame, win\_screen | character |
| `subject` | free, one slug | zeus |
| `pose` | idle, action, portrait, reveal | action |
| `framing` | full\_body, half\_body, head, object | full\_body |
| `alpha` | true, false | true |
| `theme` | mythology, egypt, fishing, fruit, pirate, ... | mythology |
| `palette` | 2 to 4 colour words | gold, white, sky-blue |
| `can_do` | free list of plausible motion | throws lightning, floats, dives, commands storms |
| `must_not` | free list from the provider guide | no change of face or costume |
| `use_in` | hook, gameplay\_overlay, win\_module, transition, packshot | hook, packshot |

`can_do` is what stops parrots from throwing lightning: the hook prompt is built only from actions listed there.

Screencast segments are tagged on the timeline instead, with events `spin_start`, `reels_stop` and `still_grid` (the time range where the stopped grid holds), plus a 1 to 5 `quality` score. There is no PSMM or OSMM split: gameplay is the same for both.

### The manifest

```json
{
  "game": {
    "slug": "gates-of-olympus",
    "name": "Gates of Olympus",
    "provider": "Pragmatic Play",
    "theme": ["mythology"],
    "mechanic": "scatter pays, tumble, multipliers",
    "multiplier_values": [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 50, 100, 250, 500],
    "default_treatment": "floating-frame"
  },
  "assets": [
    {
      "file": "02_characters/zeus/zeus_full_action.png",
      "role": "character",
      "subject": "zeus",
      "pose": "action",
      "framing": "full_body",
      "alpha": true,
      "palette": ["gold", "white", "sky-blue"],
      "can_do": ["throws lightning", "floats above clouds", "dives downward"],
      "must_not": ["change face", "change costume"],
      "use_in": ["hook", "packshot"],
      "description": "Zeus, king of the gods, white beard and robes with gold armour. In the game he summons multipliers with lightning."
    },
    {
      "file": "03_symbols/special/multiplier_100x.png",
      "role": "multiplier",
      "subject": "multiplier-orb",
      "value": 100,
      "alpha": true,
      "use_in": ["win_module"],
      "description": "Glowing orb showing 100x, dropped onto the reels by Zeus."
    }
  ],
  "screencasts": [
    {
      "file": "07_screencasts/raw/gates-of-olympus_mobile_01.mp4",
      "device": "mobile",
      "segments": [
        {"start": "00:41.200", "end": "00:47.800", "quality": 5,
         "events": {"spin_start": "00:41.200", "reels_stop": "00:44.100", "still_grid": ["00:44.100", "00:47.800"]}}
      ]
    }
  ]
}
```

### Ready-for-kit checklist

- [ ] Logo, at least one full-body character, all symbols, every multiplier value and the win screen elements are in, with alpha
- [ ] Every asset has a description and the required tags
- [ ] Portrait and landscape screencasts are in, each with 5+ tagged clean spins that end on a still grid
- [ ] Provider brand guide is in `09_reference`, or noted as "none"
- [ ] Manifest validates on import (the app rejects unknown tags and missing files)

## Motion design team

Designers stop making packs and start making kits: per game, they approve a hook, edit one gameplay sequence and publish a kit that every brand and market reuses. Their After Effects skills stay central; the projects just have to be built so a machine can fill them.

Their per-game work becomes:

1. Review the LLM's 2 to 3 hook proposals, pick one, and refine the generated clips per aspect family and per character style the brands use.
2. Apply a treatment template (floating frame, device mockup, plain reels) to the tagged spin segments, and add the effects they add today.
3. Build the game's win module: the counter, the winning-symbol highlights and the multiplier fly-outs, made from the game's own assets and wired to the treatment's win presets.
4. Check the kit renders correctly in all 5 formats with two test brands and two different win amounts, then publish it.
5. Approve new styled hooks when a request asks for a character style the game doesn't have yet.

### Template rules

These rules are what make an AE project renderable without a person. Every template is checked against them before it's accepted.

1. **Placeholder layers use fixed names with an `@` prefix**: `@brand_logo`, `@headline`, `@offer_pct`, `@offer_upto`, `@offer_amount`, `@compliance_text`, `@compliance_badge`, `@game_logo`, `@hook_clip`, `@gameplay_clip`, `@app_screen`, `@win_amount`, `@multiplier_1` to `@multiplier_4`. The renderer only touches layers with these names.
2. **One game comp, five format comps.** The game comp holds the motion (hook, spins, win, packshot visuals) with no brand text. Each format comp nests it and adds the text and logo layout for that size.
3. **Brand copy lives in the brand's copy module**, nested in each format comp. Format comps place it; they never restyle it.
4. **Wins are parameters.** The counter counts up to `@win_amount` in the market's number format; unused multiplier layers switch off; win presets are precomps the renderer turns on by name.
5. **Timing comes from markers, not hard-coded frames**: `hook_end`, `copy_in`, `reels_stop`, `win_peak`, `packshot_in`. Format comps animate text off these markers, so a different spin segment doesn't break the layout.
6. **Text boxes auto-fit.** Use `sourceRectAtTime()` expressions so a longer string (Danish "OP TIL" vs Swedish "UPP TILL", a long disclaimer, a 6-digit win) scales down inside its box instead of overflowing.
7. **Nothing is baked.** No brand text, offer, win amount or disclaimer inside pre-rendered footage or precomps the renderer can't reach.
8. **Safe zones are guide layers** in each format comp, so they're visible while designing and never render.
9. **Landscape is composed natively**, with its own layout (game left, copy right), not a crop of the square.
10. **Fonts and plugins must exist on the render machine.** Brand fonts install there; any third-party effect (glows, flares) needs a licence on each render node, or the render fails.

## Risks, open questions and next steps

The biggest risk is the render machine, not the AI: After Effects can't run on Cloudflare, so a separate render node has to exist and be licensed before anything else works.

| Risk | What goes wrong | Mitigation |
| --- | --- | --- |
| AE render infrastructure | AE needs a Windows or macOS machine with a licensed install; unattended rendering terms need checking with Adobe | Run the Nexrender worker on a spare machine signed in with a designer's licence; a managed AE render service is the fallback |
| Provider IP | A game provider objects to AI-animated or restyled (cartoon, 3D animated) versions of its characters | Collect provider brand guides into `09_reference`; ask the top providers before generating hooks at scale |
| Wrong legal text | A disclaimer is outdated or in the wrong language | Disclaimers only from versioned D1 records approved by compliance; render job stores the version used |
| Copy errors | Wrong language or format in the typed offer (see the Big Bass example) | LLM check against the market record and copy rules before render |
| Template fragility | A designer's project breaks the renderer | Template rules above, plus an automated test render with two test brands before a kit is published |
| Hook quality varies | Generated clips look off-model or inconsistent | Designer approves every hook; failed generations are regenerated or replaced with an animated still |
| Prep effort for 150+ games | Asset prep stalls the rollout | Prepare games in order of ad volume; the system is useful from the first 10 kits |

### Open questions

- [ ] Which 10 games produce the most packs today? They become the first kits.
- [ ] Which machine becomes the first render node, and whose licence does it use?
- [ ] Does every pack need human approval, or only every new kit and new styled hook?
- [ ] Is a win cap a standing rule per brand or market (store it in D1), or only ever set per request?
- [ ] Output specs per channel: frame rate, bitrate, maximum length, file size limits.

### Next steps

1. Share the further example videos, ideally covering the other sizes (4:5, reels) and other brands. They decide how many treatment and layout templates phase 1 needs.
2. Share the Gates of Olympus AE template file together with a screenshot of its project panel and comp list. AE project files are binary and can't be read outside AE, so the screenshot is what lets us map its layers to the placeholder names.
3. Export the disclaimer variants from your Figma component into a spreadsheet: one row per variant, with the fields from the disclaimer example above.
4. Prepare one game end to end with the asset guide, as the pilot.
5. Have one motion designer convert the template file to the template rules, to test them against real work.
