# Bedlam — project instructions

## Purpose and source of truth

Bedlam is a private workspace for internal designers and marketing managers. Its **Library** makes reusable game assets, footage, and previous project sources easy to find across brands and markets; its **Campaigns** turn a game's assets into branded static and motion ads. The overhaul plan (2026-10-13, phases: sign-in, shell and roles, assets as the manifest, compliance rules, static campaigns, motion campaigns, music and sound) is tracked in `DEVELOPMENT_PLAN.md`.

Read `DEVELOPMENT_PLAN.md` for the current phases, scope and acceptance criteria. `README.md` covers setup, deployment and operations. `docs/history/` keeps the earlier plan (with the detailed record of every phase built before 2026-10-14) and the original ad-automation proposal; they explain past decisions but are not instructions. The confirmed product specification below supersedes conflicting historical proposals.

Keep `AGENTS.md` and `CLAUDE.md` byte-for-byte identical whenever updating project instructions. These documents describe the target application; they do not imply features already exist. At planning time the repository contains a TanStack Start starter with demo routes.

## Product boundaries

- Maintain a single game record and reusable library across all brands and markets.
- Maintain a separate manually ordered top-games list for each market. Ranking belongs to the game–market relationship, never to the game globally.
- Provide browse, filter, fuzzy search with suggestions, image previews/downloads, external footage links, and associated project previews/source links.
- Everyone signed in (a member) browses, copies and downloads, adds game content (static and motion uploads, footage links, projects), and creates, edits and renders campaigns. Members edit and delete only the content they added; content added before ownership was recorded, and anyone else's, is admin-only. Admins additionally manage the dashboard, compliance, providers, markets and rankings, brands and brand kits, game details and archiving, and AI models and formats (owner requirement, 2026-10-13).
- Nothing is reachable without signing in. Email sign-in (better-auth, one-time code and link sent through Resend, Turnstile, allowlisted addresses and domains, no sign-up) replaces Cloudflare Access, which has a 50-seat limit (owner requirement, 2026-10-13); a verified Access JWT is still accepted while Access fronts the hostname and on preview URLs. Admin status derives from the signed-in email matched against a server-configured allowlist.
- Keep production source projects and existing footage links in Air/Google Drive. Use R2 for library images, game icons, and uploaded motion files (video, audio, After Effects projects), and D1 for structured records.
- Campaigns are a core feature (the 2026-10-03 ad-automation pilot, made core on 2026-10-13 with no on/off switch): AI-written scripts and copy, AI-generated stills and clips, Remotion templates for every format, and the market's compliance rules. Generative AI belongs to campaigns and to describing uploaded assets; keep prompts and job details out of the way of non-admin users. Anyone may switch a campaign's image and video model among a short curated list of top models from leading providers; admins set the defaults (owner decision, 2026-10-14).
- **Live casino campaigns** make their video in acts, not hook, slot and packshot (owner, 2026-11-10): an LLM writes a script of short, realistic acts that tell one round of the game; a storyboard has one still per act in one look, edited and approved by a person before any video is made; then a video per act, put together with transitions, with logo and copy timed in the preview. A piece of the game's own footage can be an act. Compliance applies as to every campaign. See `DEVELOPMENT_PLAN.md` section 9.
- **Resizer** is a separate tool, not a campaign (owner, 2026-10-28): a finished 9:16 still or video without logos, copy or disclaimers, an optional game, and exports per brand + market, each with OSMM and/or PSMM copy typed by the person, and optionally the YouTube (PGM) 1920×1080 size on the OSMM export (owner, 2026-11-03), laid out with a panel in the brand's colour down one side for the logo, copy and disclaimer, so the 9:16 upload only covers the other side and is never painted out to 16:9 (owner, 2026-11-10); one layout per channel and format; the upload's sound is always kept; the AI label is always the person's choice. See `DEVELOPMENT_PLAN.md` phase 8.
- **Slot builder** (`/slot-builder`) is a separate tool, not a campaign (owner, 2026-12-10): a person picks a game whose slot can be built from its own art, sets up the slot animation in the same builder campaigns use (preview, settings, prompt, effects, poses, history), and exports it as a video (MP4, the format shown) or an After Effects project in layers. A slot here belongs to no campaign, brand or market: no win rule, nothing to approve, and a campaign's slot is never changed by it. Everyone makes, edits and exports slots; the person who started one, and admins, delete it. See `DEVELOPMENT_PLAN.md` section 10.
- **Safe zones** (`/safe-zones`) is a checker, not a campaign (owner, 2026-11-19): a person drops a pack of finished ads; each file's format (PSMM or OSMM, Stories, Reels or Post) comes from its name, else from its size, else the person picks it; each is shown in an iPhone with Instagram's UI for that placement (paid or organic) and the zones measured from the owner's PNGs over it (`src/features/safe-zones/formats.ts`). Files stay in the browser: nothing is uploaded or stored. It is the first page built with ui-sdk.
- Compliance belongs to markets, never brands, except a brand's own disclaimer text where its licence or wording differs (Romania; `brand_disclaimers`, owner 2026-11-02): disclaimers per channel and language (a PSMM campaign without its own uses the OSMM one), every badge of the market shown in order, one shared AI label for European markets switched on per campaign, and market rules (`src/features/compliance/rules.ts`) that every AI step follows and the checks before files enforce. People creating campaigns only see the rules as a tooltip (owner, 2026-10-15). Everyone copies a market's badges, offers and approved disclaimers from **Disclaimers** (`/disclaimers`); the ADD team's validated list ("Marketing Offers, Disclaimers & Rules", last merged as of 2026-11-20) is the source of those texts, and sport offers live only there. Spain's ads carry the regulator's warning box (owner's examples, 2026-11-16): a market with approved texts named `warning-…` gets it in every format, a video showing each warning for 3 seconds in turn (`src/render/warning-box.ts`, `docs/safe-zones.md`).
- Each game's slot and reels treatment in videos is its own: a solution worked out on one game is never a template forced on every game (owner, 2026-10-15).
- Do not add deliverable tracking, Jira/Slack notifications, Figma integration, video transcoding (beyond the MOV preview below), external search services, or third-party synchronization without a new requirement.
- Previews share the production D1 and R2, so migrations stay additive. Test new features on a preview (`wrangler versions upload`); production deploys need the owner's explicit go.

## Identity and visual direction

- Use “Bedlam” only in the HTML document title, for example `Gates of Olympus · Bedlam`. The sidebar header may say “Games Library”; do not display a Bedlam wordmark.
- Use Lucide `Joystick` for the app icon and browser favicon.
- Base the shell on shadcn `sidebar-02`: https://ui.shadcn.com/blocks/sidebar#sidebar-02. The sidebar has **Campaigns**, **Resizer**, **Slot builder**, **Disclaimers**, **Safe zones** and **Library** at the top, the market selector and game list while in the Library, and a collapsible **Admin** group pinned at the bottom for admins only. Breadcrumbs start from the current section.
- Give each game an optional small square thumbnail, reused in sidebar navigation, search suggestions, and library cards, and an optional larger square logo on its game page (falling back to the thumbnail). Fit artwork inside the square without cropping (contain, transparent padding). Keep the browser favicon as Joystick. Provide an initials or icon fallback without broken-image indicators.
- Use a compact, neutral, image-led workspace with clear hierarchy, restrained borders, and generous image space. No marketing hero, dashboard charts, decorative gradients, or animated entrances for routine navigation.
- Preserve the current shadcn/Radix foundation, semantic theme tokens, Lucide icons, and light/dark/system theme behavior. Keep styles in `src/styles.css` and use the existing `#/` aliases.
- Reuse shadcn primitives. Read the local shadcn skill and component documentation before adding or modifying components. Use the npm runner because this repository has `package-lock.json`; do not introduce a second lockfile.
- ui-sdk (`@ui-sdk/react`, `@ui-sdk/core`) is installed; its styles load from `src/styles.css` in the `components` layer. Its stylesheet styles everything with a `data-slot`, so the shadcn parts in `src/components/ui` carry `data-sc` instead (and select each other with `data-[sc=…]`): rename `data-slot` the same way in any component added with the shadcn CLI, or ui-sdk restyles it. New controls come from ui-sdk through the shared pieces in `src/components`: `NumberField`, `FileDrop`, `PendingButton`, `LeaveGuard`; destructive or replacing actions go through `ConfirmAction` (`src/features/admin/admin-ui.tsx`). Before using ui-sdk, follow the ui-sdk skill if it's installed, and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `node_modules/@ui-sdk/react/docs/core.md` by heading, and read `rendering.md` next to it.
- Use the local Emil design guidance for interaction polish: immediate search and keyboard navigation, subtle feedback, reduced-motion support, and no unnecessary animation dependency.
- Support keyboard-only use, visible focus, accessible labels, readable contrast, touch targets, and a mobile sidebar drawer. Do not rely solely on color, hover, or dragging.

## Library browsing and search

- The library index shows only the name filter, the market selector and the game list; the sidebar shows the market selector and game list. Provider and category filters have no picker: they arrive from search results and game pages, show as removable chips, and still apply through the URL. Category distinguishes slots from live casino games.
- Default to All markets ordered by popularity (owner, 2026-10-26): games in more market top lists first, then best (lowest) rank in any market, then average rank, then name A–Z and ID; games in no list go last, A–Z. It is computed at sort time from the per-market lists: never store a global rank or show a combined `#n` label. Select one market at a time; show only its ranked games and default to ascending rank.
- Support explicit name A–Z/Z–A and provider sorting; popularity applies to All markets and rank sorting only to a selected market. Use game name and ID as stable tie-breakers where needed.
- Filtering by provider or name retains the actual market rank: filtering rank 2 and rank 7 must not relabel them 1 and 2.
- Store shareable browse state in validated URL search parameters. Preserve state when entering a game and returning to the index. Invalid or incompatible values must recover to documented defaults.
- Show four content availability indicators, derived from actual records, with labels/tooltips. Presence means recorded content, not verified availability of an external link.
- Global search is separate from scoped index filtering. `Cmd+K` / `Ctrl+K` opens suggestions across the library, even when a market is selected.
- Search game names/aliases, providers, project Jira IDs, and brands. Prioritize exact Jira and exact-name matches over prefix and fuzzy matches. Normalize case, spacing, and Jira separators.
- Group suggestions by Games, Providers, and Projects. Explain project matches using game, brand, markets, and Jira IDs; route to the matching record within its game. A provider result applies the provider filter.
- At this scale, use the installed `@tanstack/match-sorter-utils` with a compact authenticated search projection. Load it lazily and refresh after relevant mutations. Do not ship image bytes, URLs, or admin configuration in the search projection.

## Game content

### Static assets

- Group images by their described role (owner requirement, 2026-10-13): **Logos**, **Characters**, **Symbols**, **Backgrounds and scenes**, **Props and multipliers**, **UI and frames**, **Key art**, **Gameplay references** (stills from gameplay recordings, never described for the AI), plus **Not described yet**; hide empty groups. Each asset carries its manifest entry, written by a vision model at upload and checked by the uploader; the approved game manifest is assembled from these entries and the game profile.
- Render images in categorized grids with contain-fit previews and backgrounds that make transparency legible. Offer a larger preview and original-file download.
- The game page has an **Add content** mode (`?edit=true`) for everyone: bulk upload, category assignment, rename/display-label editing, replacement and deletion, with edit and delete shown only on content the viewer may change.
- **Previewable versus download-only** (owner requirement, 2026-10-24): the game page shows only what a browser previews or plays: images (PNG, JPEG, WebP, AVIF, animated GIF) and motion files that play (MP4, WebM, audio, a MOV once its WebM preview exists). Everything else is download-only and appears only in **Download all assets** and in Add content: by type (SVG, PSD/PSB, TIFF, AI/EPS, PDF/PPTX/DOCX, fonts, ZIP, After Effects projects, a MOV whose preview failed) or by the stored `download_only` flag (anything from a package's `sources/`, PNG-sequence frames). The rules live in `src/features/assets/package-files.ts`; AI steps (descriptions, backfill, video description, campaign references) skip download-only files.
- **Download all assets** on the game page, for every member: one ZIP, `<Game>_assets_<date>.zip`, of every file of the game (shown and download-only) in the game package's folders (`logo/`, `key-art/`, `characters/`, `backgrounds/`, `slot/…`, `table/`, `gameplay/`, `sources/`), original file names, plus `drive-links.txt`. A package file keeps its `package_path`; an app upload goes in the folder of its described role. Streamed from private R2 through the authenticated Worker, stored (no recompression), ZIP64 where needed, with an exact Content-Length.
- **Game asset packages** (`tmp/game-assets/<provider>/<slug>/`, spec in its README) go up with `scripts/import-game-package.mjs`, which REPLACES the game's library files with the package. It is a dry run unless `--apply`; the owner approves each applied run.
- Do not promise native browser previews of unsupported formats; an optional browser-safe preview derivative may still be added for those files in Add content.
- Use an initial configurable 25 MiB per-file limit as an implementation default, not a confirmed business constraint. Enforce limits and type checks server-side as well as in the UI.
- Do not inject uploaded SVG markup into the DOM or serve active uploaded content as an unrestricted same-origin document. Sanitize supported SVG previews and isolate/restrict their response; preserve the original as an attachment download.

### Raw and edited screencasts

- Show raw and edited screencasts together under one game-page tab called **Motion assets**, as distinct Raw and Edited sections within it (merged from two tabs on 2026-10-02).
- Keep Google Drive folder/file links (multiple labeled links per section; labels are optional with sensible generated defaults) alongside motion files uploaded to private R2.
- Anyone signed in uploads motion files (MP4, MOV, WebM, WAV, MP3, M4A, AAC, AEP/AEPX; 5 GiB default limit from `MAX_MOTION_UPLOAD_BYTES`) in chunked R2 multipart parts through authenticated Worker endpoints. Sniff the first part's bytes, stage keys for cleanup, and serve byte ranges so browsers can seek. Play MP4/WebM/audio inline. A QuickTime (MOV) upload gets a browser-safe WebM preview derivative (VP9 + Opus, at most 1080p) made by ffmpeg in the render Worker's preview container, tracked as pending/processing/ready/failed and played through the same authenticated range endpoint; the original stays the download, a failed preview falls back to download-only, and deleting the file deletes the preview (owner, 2026-10-22). AEP/AEPX are download-only. No other transcoding.
- Open external destinations clearly. Bedlam authentication does not grant permission to access Drive.

### Prompts (removed)

- Prompts were removed from the product on 2026-10-02 because they were not useful. Do not reintroduce prompt storage, copy UI, or prompt search without a new requirement.

### Associated projects

- A project belongs to a game and requires a brand, at least one market, at least one Jira task ID, an Air link, and a Google Drive source link.
- Do not require or store a separate project title. Derive a compact display label from brand, market(s), and Jira ID(s), with game context included in global search.
- Allow multiple projects for the same game/brand/market combination and repeated Jira IDs across projects. A Jira task may cover multiple outputs.
- Show projects in a grid with an Air preview and explicit Open in Air / Source files links. Brand and market filters may narrow a game's projects without altering the game's market ranking.
- Air officially supports iframe embedding of enabled share links for assets and boards. Embed validated Air share URLs, lazy-load frames, allow fullscreen, and do not autoplay. Prefer an individual asset share link when a card represents one video.
- Keep an external link visible even when embedding fails, requires Air authentication, or is disabled. Do not treat iframe `load` as proof of playback or try to inspect cross-origin content.
- Do not infer iframe support from a Slack-style link preview, invent thumbnail endpoints, scrape private Air content, or require manual cover images for the initial version.
- Air share permissions remain independent of Cloudflare Access. Never make an Air link public automatically to fix an embed.

## Ad formats and safe zones

Only these channel × size pairs are valid (owner, 2026-10-23); nothing else is offered, rendered or exported:

- **PSMM:** Stories 1080×1920, Reels 1080×1920, Post 1080×1350 (4:5), Post 1080×1080 (1:1).
- **OSMM:** Reels 1080×1920, Stories 1080×1920. No 1:1 or 4:5.
- **PGM:** YouTube in-stream 1920×1080, only as a campaign's YouTube PGM version.

Landscape is not part of the default pack for OSMM or PSMM (owner, 2026-10-23). A person adds **Create YouTube (PGM) version** to an existing campaign; PGM then shows as a version beside OSMM and PSMM, and only then are its 1920×1080 art (the pick expanded by Bria), hook (the picked take reframed to 16:9) and wide closing shot made. PGM shows copy, follows OSMM's win rule and uses its own disclaimers, else the OSMM ones. `campaigns.channel` stays OSMM or PSMM; PGM is held beside it (`pgm_at`, `pgm_shown`, `pgm_disclaimers`, migration 0046).

1200×628 and the OSMM 1:1 and 4:5 are legacy: keep old renders, files and settings that name them readable, never make them again. The list lives in `VALID_FORMATS` (`src/features/automation/formats.ts`); the measured zones and rules (no brand logo in OSMM Stories, offer and disclaimer inside the safe zone) are in `docs/safe-zones.md`. Measure new zones from the owner's PNGs; don't guess.

## Data model and invariants

Use D1 relational tables with stable IDs, foreign keys, indexes, and explicit migrations. Prefer the native D1 binding and parameterized SQL behind small repositories; an ORM is not required for this scope.

| Entity | Essential fields and relationships |
| --- | --- |
| Provider | ID, unique normalized name, optional aliases |
| Game | ID, unique slug, name, provider ID, category (slot or live casino), aliases, optional thumbnail and page-logo object references, archive state |
| Market | ID, unique code, name, ranking revision for concurrent edits |
| Market game | Market ID, game ID, positive rank; unique pair and unique rank within each market |
| Brand | ID, unique normalized name, archive state |
| Asset | ID, game ID, category, display label, object key, original filename, MIME type, byte size, optional dimensions/preview key |
| Screencast link | ID, game ID, raw/edited kind, Drive URL, optional label, display order |
| Project | ID, game ID, brand ID, Air URL, Drive source URL |
| Project market | Project ID, market ID; unique pair |
| Project Jira key | Project ID, normalized Jira key; unique pair |

Store created/updated timestamps and editor identity on editable records. Game content (assets, motion files, screencast links, projects) also stores `created_by`, which decides who besides admins may change it. Use revision checks for concurrent edits where overwriting another admin's work would lose content.

- A missing market-game row means “not in this market's top list,” not “unavailable in this country.” Project markets are independent of ranking membership.
- Market lists have no fixed length and no ranking history in version one. Save a complete reordered list atomically with duplicate validation and a revision check. Reassign contiguous ranks without violating uniqueness during swaps.
- Archive games to remove them from normal browsing/search while retaining their related content. Removing a game from rankings must recompact affected lists atomically. Keep archived records accessible in admin tools.
- Prevent deleting referenced providers, markets, or brands; present the dependencies. Do not cascade away reusable assets unexpectedly.
- D1 changes and R2 writes are not one transaction. Design upload/replacement/delete operations with staging and compensation so failures neither expose incomplete files nor discard the only working original.

## Architecture and security

- Keep TanStack Start, file-based TanStack Router routes, validated search parameters, route loaders, typed server functions, full-document SSR, and streaming.
- Target Cloudflare Workers through the existing Cloudflare Vite plugin. Do not replace the starter with a client-only SPA or a second server framework.
- Authenticate before loading or streaming private data. Server-render the shell and primary route data; defer secondary sections where useful. Do not prerender private library content or publicly cache authenticated HTML/data.
- Keep D1/R2 bindings, admin emails, authentication verification, and storage logic in server-only modules. Client code receives only the data and role flags it needs.
- Build a shared server-side boundary and enforce it independently of the UI: `requireUser` for reading and for adding content and campaign work, `requireOwnerOrAdmin` / `authorizeOwner` for changing or deleting one piece of game content, and `requireAdmin` for library-wide settings (providers, markets and rankings, brands and kits, compliance, game details, AI models). Every write at any level must pass the same-origin check.
- Identity comes only from a better-auth session whose email is still allowlisted, or a cryptographically validated Access JWT (signature, issuer, audience, expiry). Never trust a plain email header or a client-supplied role. Missing or invalid identity fails closed. Expose only the sign-in, code and sign-out auth endpoints; answer code requests identically whether or not the address is allowed; rate-limit by IP and address.
- Normalize verified email before exact allowlist comparison. Default to member for authenticated users not listed as admins. No application passwords, signup, role editor, or other auth provider.
- Protect production, preview, and alternate Workers entry points; disable bypass hostnames if they cannot be protected. Development identity overrides must be local-only and impossible to activate in deployed environments.
- Keep R2 private, including icons and preview derivatives. Serve reads/downloads through authenticated same-origin Worker endpoints. Downloads must not bypass sign-in through a public bucket URL.
- Validate inputs with Zod, use parameterized SQL, and enforce CSRF/same-origin protections for mutations. Validate HTTPS external URLs using parsed, explicitly allowed hosts; never accept arbitrary iframe HTML.
- Configure a narrow frame policy for supported Air embeds. Do not add a generic URL-fetch proxy or metadata scraper.
- Use explicit size/type limits and bounded upload concurrency. Preserve original filenames for downloads, use generated object keys, and return correct content types, safe content disposition, and `nosniff`.
- Avoid logging credentials, tokens, or private share URLs. Keep deployment secrets outside the repository.
- Confirmed owner decisions; do not flag, "fix", or suggest changing these: the hostname/route is configured in the Cloudflare dashboard, so `wrangler.jsonc` has no `routes` entry; `ADMIN_EMAILS` is a plain `vars` entry in `wrangler.jsonc`, not a Worker secret (the account and repository are private). Neither is a deployment gap.

## Code organization and delivery

- Keep route files thin. Organize domain work under `src/features/{games,assets,screencasts,projects,search,campaigns,manifest,automation,auth,admin,slot-studio}` as needed (the built slot's engine and scene live in `src/render/built-slot`, because the render container builds only `src/render`), shared UI under `src/components`, and authenticated storage/database work under `src/server`.
- Colocate feature validation schemas and types. Use explicit server function boundaries; do not accidentally bundle server modules through a shared barrel export.
- Keep `src/routeTree.gen.ts` generated. Regenerate route types rather than editing it manually.
- Preserve user changes. Remove demo routes/components only as part of the implementation phase that replaces them, not during planning.
- Available scripts: `npm run dev`, `npm run generate-routes`, `npm run build`, `npm run preview`, `npm run lint`, `npm run check`, and `npm run deploy`. Deploy changes remote infrastructure; do not run it as a verification command.
- There is currently no test or typecheck script. Add focused test tooling when implementing domain/security behavior and use `npx tsc --noEmit` for type checking once route/binding types are generated. Do not claim nonexistent tests passed.
- Verify ranking isolation and atomic updates, search relevance, project associations, member/owner/admin authorization, private asset access, and upload failure recovery. Test user journeys in the browser with realistic fixtures, including empty/missing/error states and keyboard use.
- Read relevant installed skills when their scope applies: shadcn, TanStack Start, Emil design, responsive design, Cloudflare Workers best practices, Cloudflare One, and Wrangler before Wrangler commands. Do not add services solely because a skill mentions them.
- Keep the implementation incremental and update `DEVELOPMENT_PLAN.md` to reflect completed work and material decisions. Report actual validation and remaining dependencies honestly.

## Reference documentation

- Air iframe embedding: https://help.air.inc/en/articles/7944346-embedding-a-share-link-using-iframe
- Cloudflare Access on Workers: https://developers.cloudflare.com/workers/configuration/cloudflare-access/
- TanStack Start on Workers: https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/
- R2 through Workers: https://developers.cloudflare.com/r2/api/workers/workers-api-usage/
- D1 database API: https://developers.cloudflare.com/d1/worker-api/d1-database/

Air embed documentation was checked on 2026-10-01. Test a representative team share link during implementation; documentation alone does not verify its permissions, layout, or playback in Bedlam.
