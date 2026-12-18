> **Historical.** This was `DEVELOPMENT_PLAN.md` from 2026-10-01 to 2026-10-13. Its "Implementation status" sections are the detailed record of how the library, the ad-automation pilot and the first three overhaul phases were built, and why. The current plan is `DEVELOPMENT_PLAN.md` at the repository root; where the two disagree, the current plan and `CLAUDE.md` win.

# Bedlam development plan

Status (2026-10-01): Phases 1–5 implemented and verified locally; Phase 6 automated coverage, docs, and local validation done. Production provisioning, real Air link verification, real-content pilot, and in-browser UI testing remain open — see “Implementation status” at the end.

## Outcome

A designer can find a game by market ranking, provider, name, or Jira task; see and download reusable images; open raw/edited footage; and preview previous work beside its source-project link. An admin can maintain the entire library without editing code.

The application is private, initially contains around 50 games, and uses the existing TanStack Start / shadcn / Cloudflare Workers starter with Access, D1, and R2. `AGENTS.md` and `CLAUDE.md` contain the identical durable product and engineering specification.

## Confirmed decisions

| Area | Decision |
| --- | --- |
| Market rankings | Admin-maintained ordered lists, drag-to-reorder, separate rank per market, no history initially |
| Games | One reusable library per game; games may appear in several markets or only one |
| Browsing | Market/provider/name filtering and sorting; fuzzy global search with suggestions |
| Static images | Visible image grids, categorized as Logo, Character, Assets; small files; R2 storage |
| Screencasts | Separate raw and edited Google Drive links |
| Projects | Game association, brand, market(s), Jira ID(s), Air link, Drive source link; no separate title |
| Users | Viewers browse/copy/download; admins manage all content; Cloudflare Access supplies identity |
| Identity | Bedlam appears only in document titles; Lucide Joystick app icon and favicon |
| Layout | Adapt shadcn sidebar-02; game thumbnails in navigation with fallback |

## Implementation defaults

These are practical defaults rather than additional confirmed user requirements. They can be adjusted without changing the core model.

- Keep admin email addresses in server configuration initially. Actual addresses are needed for deployment, not planning.
- Select one market at a time. All markets shows the full catalog alphabetically; a selected market shows its top list by rank. Provider/name filters intersect that list.
- Use a responsive image grid for the library and a compact game list in the sidebar. Keep the chosen filters in the URL, including when navigating to a game.
- Use tabs for Static Assets, Motion Assets (raw and edited screencasts as two sections), and Projects. Deep-link the active tab and matched project.
- Allow several market and Jira associations on each project so one production job can serve multiple outputs. One project record has one Air destination and one Drive source destination.
- Store several labeled Drive links when a game has several recordings or folders.
- Start with a configurable 25 MiB upload cap per file, browser image previews, and downloadable PSD/TIFF with optional preview derivatives. No ZIP packaging or automatic source-file conversion initially.
- Prefer archival for games and explicit confirmation for destructive file/content actions. Do not add a user-facing audit/history product in version one; timestamps, editor attribution, and revision checks are sufficient.
- Use native D1 prepared queries and migrations behind small repositories. Use installed match-sorter utilities for search. No ORM or external search service is required.

## Air preview finding and integration approach

Air documents iframe embedding for enabled asset and board share links on any plan. This supports an initial implementation using the share URL itself, without an Air API integration or copied video files. [Air embed documentation](https://help.air.inc/en/articles/7944346-embedding-a-share-link-using-iframe)

Each project card should contain a lazy Air embed, metadata, Open in Air, and Source files. An individual video share link is preferable when the card should represent a single video; a board share link can expose several assets. Cards need enough preview area to make Air's own controls usable, with a larger in-app preview available if the compact frame is awkward.

Test a real team share link early. Verify sign-in behavior, playback, fullscreen, iframe sizing, denied/expired access, and the response to disabled sharing. Always retain external navigation; a cross-origin frame's load event cannot prove that its video is usable. Do not automatically change Air sharing permissions. Cloudflare Access protects Bedlam, while Air and Drive retain their own sharing rules.

## Architecture

```mermaid
flowchart LR
  U[Internal user] --> A[Cloudflare Access]
  A --> W[TanStack Start on Workers]
  W --> I[Verified identity and admin authorization]
  W --> D[(D1 metadata)]
  W --> R[(Private R2 images)]
  U --> E[Air share embeds and links]
  U --> G[Google Drive links]
```

Use the existing Cloudflare Vite integration and full-document SSR. Load authenticated route data through typed server functions; keep database/storage/authentication server-only. Stream optional secondary content after authentication when useful. The Cloudflare documentation covers [TanStack Start deployment](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/) and [Access protection for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

R2 originals, icon thumbnails, and preview derivatives remain private and are delivered through authenticated Worker routes using the [R2 binding](https://developers.cloudflare.com/r2/api/workers/workers-api-usage/). Persist metadata and relationships in D1 using [prepared statements and transactional batches](https://developers.cloudflare.com/d1/worker-api/d1-database/).

## Routes and primary screens

| URL | Purpose |
| --- | --- |
| `/` | Library index with market/provider/name controls, sorting, game thumbnails, availability indicators |
| `/games/$gameSlug` | Game library; validated tab/filter parameters; direct links to project records |
| `/admin` | Content-management entry with game list and missing-content cues |
| `/admin/dashboard` | Coverage dashboard: totals and a per-game matrix of filled content checks |
| `/admin/games/new` | Create a game and assign provider/icon |
| `/admin/games/$gameId` | Edit metadata and manage the five content sections |
| `/admin/markets` | Manage markets and reorder each market's full game list |
| `/admin/providers` | Manage providers |
| `/admin/brands` | Manage brands used by projects |
| `/media/$assetId` | Authenticated preview/original response selected by validated parameters |

Uploads and mutations use authenticated server functions or dedicated upload handlers where streaming is appropriate. Route filenames should follow the installed TanStack Router conventions, not be copied literally from this URL table.

The sidebar contains the Joystick home link, search, market/provider controls, filtered game navigation, and an admin entry visible only to admins. On mobile it becomes a drawer. The game header shows thumbnail, name, provider, and market ranks. Rank badges indicate editorial list position, never country availability.

## Data model

Core relationships: Provider → Games; Game ↔ Market through ranked membership; Game → Assets/Screencast links/Projects; Brand → Projects; Project ↔ Markets and Jira keys.

Use the entity table in `AGENTS.md` as the baseline schema. Add foreign keys and indexes for provider lookup, `(market_id, rank)`, game-owned content, project market/brand filtering, and normalized Jira keys. Use stable generated IDs and readable unique game slugs. Store normalized codes/keys separately from human-readable names.

Market rank invariants are enforced in both validation and SQL: no repeated game per list, no duplicate rank per market, positive integer ranks, and contiguous ranks after saving. Save the complete list in one transaction using a uniqueness-safe replacement strategy, compare a market revision to detect concurrent editors, and leave the previous list intact on any error. Do not add cross-market uniqueness: the same game and rank may occur in several markets.

Archive operations retain content, remove the game from ordinary browsing/search, and update affected rankings consistently. Project-market associations remain independent of market top-list membership. Referenced taxonomy records cannot be deleted until dependencies are resolved.

## Phase 1 — foundation and access

1. Record the starter's baseline build, route generation, lint/check, and typecheck results. Preserve unrelated existing work.
2. Configure typed local D1/R2 bindings and migrations; keep production identifiers configurable. Retain npm and the existing Vite/Start setup.
3. Add shared verified Access identity and viewer/admin authorization. Gate every private loader, server function, and media endpoint; enforce admin authorization on mutations.
4. Add a local-only development identity mechanism and ensure production fails closed. Protect or disable preview/alternate entry points before loading real data.
5. Replace the starter shell with the sidebar layout, Joystick assets, route titles, and existing theme support. Remove demo screens when replaced.

Acceptance: anonymous requests cannot read library data/media; a viewer cannot call mutations directly; an allowlisted admin can; no admin allowlist or bindings appear in the client bundle. Shell renders with SSR and no hydration errors.

## Phase 2 — catalog and market rankings

1. Implement providers, games, markets, brands, and ranked membership migrations/repositories with validation and editor timestamps.
2. Seed local fixtures that demonstrate overlapping top lists, different ranks for the same game, a single-market game, an unranked game, and an archived game. Clearly mark demo data.
3. Build the index/sidebar filters, game thumbnails/fallbacks, sorting, and URL state.
4. Build admin game/taxonomy forms and full-list market reorder. Provide drag handles plus keyboard move controls. Disable reordering a filtered subset to prevent unintended rank changes.
5. Handle concurrent saves with revision conflicts and a reload/retry path rather than silently overwriting.

Acceptance: a game's rank differs correctly between markets; editing one list leaves other lists unchanged; provider/name filters preserve true ranks; All markets remains deterministic; refresh/back/forward restore browse state. Failed or conflicting reorder saves leave the old list intact.

## Phase 3 — images and footage

1. Implement private R2 upload/read/download operations and D1 metadata. Check permissions, type, byte size, and generated storage keys on the server.
2. Build admin bulk upload with category selection, per-file status, bounded concurrency, retry, rename, replacement, and deletion.
3. Build Logo/Character/Assets grids with contain-fit previews, transparent backgrounds, larger image viewing, and original-file download. Add upload/select controls for the game's navigation icon.
4. Secure SVG display and provide a derivative/download treatment for unsupported image formats. Do not imply PSD/TIFF is browser-renderable.
5. Implement raw/edited Drive link management and visible empty states.
6. Implement compensating cleanup for failed uploads, replacements, and deletes; keep the last valid original until a replacement is committed.

Acceptance: image previews and originals remain authenticated; downloads preserve filenames; spoofed/oversized uploads are rejected; bulk failures can be retried individually; failed replacement does not lose the old asset; viewers can download but cannot upload/delete.

## Phase 4 — prompts and projects

1. Build action and brand/style variant CRUD with model/tool text and full prompt text. Add copy feedback and an error path when clipboard access is unavailable.
2. Build project forms with brand, market(s), Jira ID(s), Air URL, and Drive source URL. Do not add a project-title field.
3. Build project cards and validate the Air embed approach with a representative real share link before polishing card sizing. Keep this verification as an explicit dependency if no link is supplied yet.
4. Support project brand/market filtering, larger preview, fullscreen where supported, and permanent Open in Air / Source files actions.
5. Reuse configured Jira base URL for optional task hyperlinks; IDs remain searchable without a base URL. No Jira API integration.

Acceptance: prompts retain formatting when copied and have no image-example fields; multiple projects with the same brand/market remain distinct by Jira context; searching a Jira ID can navigate to the exact project; embedded previews and external links work with intended Air permissions.

## Phase 5 — global search and navigation polish

1. Build an authenticated compact search projection and use the installed match-sorter utilities. Refresh after relevant content mutations and exclude archived games from normal search.
2. Add a keyboard-accessible command dialog with grouped suggestions, match context, arrow-key selection, Enter navigation, and Escape dismissal.
3. Rank exact Jira/name matches first, then prefix and fuzzy results. Normalize `add14590`, `ADD-14590`, and case/spacing variations consistently.
4. Make provider matches apply a filter, and project matches select their game section and record. Global search remains independent of the current market filter.
5. Complete availability counts, loading/empty/error states, focus restoration, image fallbacks, responsive layout, and reduced motion. Avoid list-entry and command-opening animation.

Acceptance: representative typos find expected games/providers; exact Jira matches outrank unrelated fuzzy matches; global search finds games outside the selected market; all core flows work without a mouse and on a narrow viewport.

## Phase 6 — validation, content loading, and deployment

1. Add focused automated coverage for permissions/private reads, market reorder atomicity/concurrency, project relationships, search ranking, URL validation, and storage failure recovery. Avoid tests that only repeat static markup.
2. Run route/binding type generation, typecheck, Biome checks, and production build. Document any pre-existing failures distinctly.
3. Exercise viewer and admin journeys in the browser using representative content, including transparent logos, missing icons, no-content games, denied Air links, and clipboard/upload failures.
4. Populate a small real pilot library through admin forms; verify the three representative market lists before entering the remaining games. Bulk spreadsheet import is optional future work, not required for launch.
5. Provision isolated production D1/R2 resources, migrate, set Access application and admin emails, configure allowed external hosts/Jira URL, and verify protected preview/production entry points. Use the Wrangler skill for operational commands.
6. Document deployment, backup/recovery and migration rollback precautions, content-entry conventions, and how to change admin emails. Confirm no public R2 access or production development-identity bypass.

Acceptance: the agreed browse/find/reuse journey works end-to-end, all mutations reject viewers, no alternate endpoint exposes private content, current real Air links are verified, and admins can maintain all content from the app.

## Inputs needed during implementation

These do not block the plan or foundational local work:

- A representative Air share link to verify real playback, permissions, and card sizing.
- Initial game/provider/brand/market names and ranking order; use labeled local fixtures until available.
- Actual admin emails, Cloudflare account/resources, and intended application hostname before deployment.
- Jira base URL if clickable task links are desired.

## Definition of done

The app delivers the confirmed library features, supports separate market rankings without duplicated games, keeps the full app and images private, presents useful Air previews with dependable external links, and lets admins maintain content without code edits. Production rollout is verified with real data and identities. Any remaining external dependency is explicitly recorded rather than marked complete.

## Implementation status (2026-10-01)

### Done

- **Phase 1** — D1/R2 bindings and migration `0001_initial.sql`; Access JWT verification (`jose`, signature/issuer/audience/expiry, RS256) with exact allowlist role; `requireUser`/`requireAdmin` in every loader, server function, media, and upload handler; global request middleware rejects unauthenticated requests and sets `nosniff`, `X-Frame-Options`, private no-store caching, and a narrow HTML CSP (`frame-src https://app.air.inc`, `frame-ancestors 'none'`); built-in CSRF middleware on non-GET plus same-origin checks on upload routes; `workers_dev`/`preview_urls` disabled; dev identity only in Vite dev on localhost and compiled out of production. sidebar-02 shell with Joystick icon/favicon, breadcrumbs, theme toggle, mobile drawer. Starter demo routes/components removed.
- **Phase 2** — Providers, markets, brands, games, rankings repositories with revisions and editor attribution; atomic full-list save (guarded D1 batch, delete-then-insert, contiguous ranks); archive recompacts every affected list atomically; dependency-checked deletes. Index/sidebar share URL browse state (`market`, `provider`, `q`, `sort`) retained across game pages; filters preserve true ranks. Admin ranking editor with drag handles plus keyboard up/down/remove and live announcements; no filtered reordering; conflict → reload path. Local demo seed.
- **Phase 3** — Private R2 uploads with magic-byte sniffing (declared MIME ignored), server-side size limit (25 MiB default), generated keys, original filename on download, `nosniff`, sandbox CSP on all media. Staging/compensation via `storage_orphans`; failed replacement keeps the old original; admin “Storage cleanup”. Bulk upload with per-file category, status, bounded concurrency (3), individual retry. Rename/recategorize/replace/delete; optional preview derivative for PSD/TIFF/active SVG. Inert SVGs preview via `<img>`; SVGs with scripts/handlers/external refs are download-only. Icons with initials/Joystick fallback. Raw/edited Drive links with order.
- **Phase 4** — Action → brand/style variants with exact-whitespace prompt text, model/tool, copy with success/error feedback and manual-select fallback. Projects (no title) with brand, markets, Jira keys, Air and Drive links; lazy Air iframe (no autoplay, fullscreen allowed), larger preview, permanent Open in Air / Source files, brand/market filters, optional Jira links from `JIRA_BASE_URL`.
- **Phase 5** — Cmd/Ctrl+K command dialog (no open animation) over a lazily loaded ~4 KB projection (no prompt bodies, URLs, or archived games) and a lazily loaded ranking chunk using `@tanstack/match-sorter-utils`; tiers exact Jira → exact name → Jira prefix → match-sorter → typo tolerance; groups ordered by best hit; provider applies the filter, project/prompt deep-link and highlight. Projection cache dropped after mutations. Reduced-motion CSS, visible focus, labelled indicators with text counts.
- **Phase 6 (partial)** — 99 Vitest tests (`npm test`) over normalization, browse state, Access verification and roles, link validation, upload inspection, catalog/rankings, content/project associations, storage failure recovery, and search ranking, using real migrations on node:sqlite. README covers local setup, deployment, admin changes, backups, and content conventions.

### Verification performed

- `npm test` 99/99; `npx tsc --noEmit` clean; `npm run build` succeeds; Biome clean for application code.
- Production preview (`vite preview`): `/`, game pages, `/admin`, `/media/*`, and server functions return 401 without an Access JWT; a spoofed `cf-access-authenticated-user-email` header is rejected. Client bundle contains no admin list, JWT, SQL, or dev-identity code.
- Dev server over HTTP with demo data: SSR of index/game pages, per-market ranks, filtered true ranks, invalid search params recovering, 404 state; viewer identity gets “Admin access required” for every mutation and 403 on uploads; cross-origin server-function POST and uploads rejected; spoofed PNG rejected; download bytes and UTF-8 filenames preserved; active SVG preview refused.

### Material decisions

- No ORM; repositories take `D1Database`/`R2Bucket` so they are tested against the real schema. Concurrency guard: a `write_guards` CHECK row aborts a D1 batch when a revision changed.
- Providers gained a unique `slug` for readable shareable filter URLs.
- SVG “sanitization” is by refusal: active SVGs are never previewed (download only, optional raster preview); inert SVGs render only through `<img>` with a sandbox CSP response.
- Air hosts allowed: `app.air.inc` only; Drive: `drive.google.com`, `docs.google.com`. Air URL path format is not restricted until a real link is checked.
- Drag-to-reorder uses native HTML drag events plus buttons (no DnD dependency).

### Game category (added 2026-10-01)

Games carry a required category, Slot or Live Casino (migration `0002_game_category.sql`, default `slot`). It is a shared browse filter (`?category=slot|live`) in the index and sidebar, shown as an icon + text badge on cards, game and admin pages, and in search suggestions, and editable in admin. The CSV import maps `Casino`/`Live Casino` and backfilled 117 slots and 35 live casino games locally.

### Game thumbnails and page logos (added 2026-10-01)

`npm run icons:build` (sharp) renders the 111 verified images into square contain-fit 128 px thumbnails and 384 px page logos; `npm run icons:import` stores them in private R2 and links them (`icon_key`, new `logo_key` from migration `0003_game_logo.sql`). Thumbnails render with `object-contain` everywhere. Admin thumbnail uploads retire the imported logo so the two never disagree. Locally imported for all 111 games; 41 games still need artwork (see `games-lists/images/SKIPPED.md`).

### Admin coverage dashboard (added 2026-10-01)

`/admin/dashboard` (first “Manage library” link) shows how completely the active library is filled. It has five checks: thumbnail, static assets, raw screencasts, edited screencasts, and projects. A check passes when at least one record exists. The page shows totals (games, fully packed with 5/5, partially filled, empty), coverage per section, and the distribution of games by checks passed. It also has a per-game matrix with a green check or grey square and record counts, linked to each game's editor. Filter (`show`), order (`order`, least filled first by default), and name (`find`) live in validated URL params whose keys avoid the globally retained browse params. Archived games are excluded. It reuses the admin-only `getAdminGames` loader, so there are no new server endpoints. A `--success` theme token was added for the check colour.

### Production readiness (2026-10-01)

`npm run prod:check` is the preflight. It checks config and fails on placeholders, then runs tests, typecheck, Biome, build, a client-bundle leak scan, a dev-identity compile-out check, a bundle size check, `wrangler deploy --dry-run`, and all migrations against an empty D1. All code-side checks pass. The hostname is attached in the Cloudflare dashboard (no `routes` in `wrangler.jsonc`), and `ADMIN_EMAILS` is deliberately a plain var; both are owner decisions and the preflight no longer checks them. The README “Deployment” runbook has the exact commands. The vendored shadcn `src/components/ui` and `games-lists` are excluded from Biome.

### Open / external dependencies

- **Not yet tested in a real browser** (no browser automation was available): hydration warnings, keyboard flows, mobile drawer, drag reorder, clipboard, and upload UI need a manual pass.
- Verify a representative Air share link: embedding, sign-in behaviour, playback, fullscreen, sizing, denied/disabled sharing.
- Provision production D1/R2, Access application (team domain + AUD), admin emails, optional Jira base URL; migrate and deploy. Then verify the protected hostname end to end with real identities.
- ~~Load the real pilot content~~ Catalogue backfilled from `games-lists/master-games-by-market.csv` via `npm run db:import:games` (local D1): 152 games, 37 providers, 9 markets, 228 ranks. Remaining content (icons, images, footage, projects) is entered through admin. Review the 16 provider overrides in `scripts/lib/games-csv.mjs`, especially Break the Sweet Bank, Greek Roulette, Fruit Party, Auto Roulette 1/2, and the corrected “Fire Stampede” row. Run with `--remote` once production D1 exists.
- Known minor: a viewer opening `/admin` sees the “Admins only” state with HTTP 500 rather than 403.

### Prompts removed; square project previews (2026-10-02)

Prompts turned out not to be useful and were removed everywhere: game page tab, admin editor tab and server functions, search group and projection, content indicators (now four), coverage checks (now five), brand dependency checks, demo seed, and tests. Migration `0004_drop_prompts.sql` drops `prompt_variants` and `prompt_actions`, permanently deleting stored prompt text; take a D1 backup before applying it remotely. Old `?tab=prompts` / `?section=prompts` links fall back to the default tab. The Phase 4 prompt notes above are historical.

Project cards on the game page now use a 1:1 Air preview frame. Air documents iframe embedding of share links but no video-only/chromeless mode or direct media URL, so the embed still shows Air's viewer UI; scraping signed file URLs is out of scope.

### Provider page links; Pirots typo merge (2026-10-02)

Games have an optional `provider_url` (migration `0005_game_provider_url.sql`): the game's official page on its provider's or studio's website, shown as a "<Provider> page" button on the game page and editable under Manage → Games. Links are validated against `PROVIDER_SITE_HOSTS` in `src/features/games/provider-links.ts` (https only, with or without `www.`); add a host there for a new provider site. The master list carries the links in a new `Provider page URL` column; the import sets them on insert and `0007_backfill_provider_urls.sql` fills empty values on existing databases (118 of 151 games). Only pages that name the exact game were recorded; shared/table-family pages, login-only catalogs (IGT) and ambiguous titles were left empty.

The owner confirmed that the master list's "Pirot 4" (Play'n GO) and "Pirot 5" (Alchemy Gaming) are typos of ELK Studios' Pirots 4 / Pirots 5. The CSV now has one row each, and `0006_merge_pirots_typos.sql` renames Pirot 4 and merges Pirot 5 into Pirots 5 (rankings, content, icon, typo kept as a search alias), then deletes the unused Alchemy Gaming provider. It is keyed by slug and is a no-op on databases without those rows.

### Motion assets tab (2026-10-02)

The game page's Raw screencasts and Edited screencasts tabs were merged into one **Motion assets** tab (`?tab=motion`) that lists the raw and edited Drive links as two sections; the admin game editor tab is renamed to match. The `raw`/`edited` kind is unchanged in D1, so no migration is needed. Old `?tab=raw` / `?tab=edited` links open the Motion assets tab. Content indicators and dashboard coverage still count raw and edited separately.

### Motion file uploads to R2 (2026-10-03)

First phase of the ad-automation pilot (plan: Legacy of Dead, Betinia DK OSMM, five videos; Remotion templates, AI script and clips). Admins can now upload motion files under Manage → game → Motion assets: MP4, MOV, WebM, WAV, MP3, M4A, AAC and AEP/AEPX up to 5 GiB each (`MAX_MOTION_UPLOAD_BYTES`), with kinds raw, edited, hook, transition, audio and project.

- Migration `0008_motion_files.sql` is additive: `motion_files` and `motion_uploads`. Drive links in `screencast_links` are untouched. Take a D1 Time Travel bookmark before applying it remotely.
- The browser sends 32 MiB parts to `/api/motion-uploads/{id}/parts/{n}`; the Worker streams each into an R2 multipart upload, so the 100 MB request body cap never applies to the whole file. Part 1 is sniffed against the extension; a mismatch aborts the upload. The key is staged in `storage_orphans` until completion, uploads untouched for 24 hours are aborted by Storage cleanup, and the `motion_files` row is only written once R2 reports the full size.
- `/media/motion/{id}` serves single byte ranges (206/416) for seeking; `?variant=play` is inline only for MP4/WebM/audio, everything else downloads as an attachment.
- The game page Motion assets tab shows uploaded files (video/audio players or a download card) above the Drive link sections; raw/edited counts in indicators and coverage include uploaded files.
- Verified locally: unit tests, a 75 MB three-part upload with byte-identical download, cross-origin PUT rejected, a fake MP4 rejected, and admin upload plus viewer playback in Chromium (WebM; the test Chromium has no H.264 decoder, so MP4 playback needs a check in a regular browser).

### Protected preview deployments (2026-10-03)

The owner tests new versions on preview URLs before production. `preview_urls` is now on (workers.dev stays off), previews are covered by the same Access application (and AUD) as production, and `ACCESS_AUD` also accepts several comma-separated tags in case a separate application is ever used. Previews share the production D1 and R2 bindings, so migrations must stay additive. Steps are in the README under “Preview deployments”.

Video generation for the pilot goes through fal.ai with an admin-selectable model (owner, 2026-10-03: designers mostly use the latest Seedance for generation and Topaz for upscaling).

### Brand kits, market compliance and ad formats (2026-10-03)

Second phase of the ad-automation pilot, behind `AUTOMATION_ENABLED` (a plain var, `"false"` in `wrangler.jsonc`). While it is off, the new pages, upload route and media route return 404 and the sidebar hides their links; nothing in the library changes. A preview turns it on with `--var AUTOMATION_ENABLED:true`.

- Migration `0009_brand_kits.sql` is additive: `brand_files`, `text_styles`, `disclaimers`, `market_locales` and `ad_formats`, seeded with the five formats and their measured safe zones (Stories have no disclaimer box yet) and with DK/SE locales where those markets exist.
- **Manage → Brand kits → brand:** Files (light/dark logo and app screen, each replaced by a new upload; fonts and reference ads, many each) and Text styles (role, font, weight, size on a 1080 px canvas, colour or gradient, case, spacing, stroke, glow, with a CSS preview).
- Brand kit videos (2026-10-06): reference ad and app screen videos (MP4/WebM) upload in 32 MiB parts like motion files (`brand_file_uploads`, migration `0018_brand_file_uploads.sql`; `/api/brands/{id}/file-uploads` then `/api/brand-file-uploads/{id}/parts|complete|abort`), so they use `MAX_MOTION_UPLOAD_BYTES` instead of the 25 MiB single-request limit. Images, fonts and badges keep the single-request path.
- **Manage → Compliance:** licence badges and disclaimers per market. They are a country's compliance rules, so every brand advertising in that market uses the same ones (owner decision, 2026-10-03). Migration `0010_market_compliance.sql` replaces 0009's brand-scoped `disclaimers` table, which held no rows in production, with `compliance_files` and a market-scoped `disclaimers`; it refuses to run if any disclaimer or brand badge exists.
- Disclaimers are exact text per market × channel × variant. A new one is a draft; approving it retires the previous approved version in the same batch, and a partial unique index allows only one approved version. Approved and retired versions can't be edited or deleted; "New version" copies the text into a draft. `{offer_pct}`, `{max_bonus}`, `{min_deposit}`, `{wagering}` and `{free_spins}` are the only placeholders.
- **Manage → Ad formats & locales:** safe zones per format and channel (JSON with a drawn preview, boxes checked against the canvas) and each market's language, currency and amount format.
- Brand files are sniffed per kind (fonts by OTF/TTF/WOFF/WOFF2 signature, MP4/WebM via the motion rules, images via the asset rules; PSD/TIFF refused) and use the same staging and storage sweep as game assets. Brands with kit records and markets with compliance records can't be deleted.
- Verified: 184 unit tests, typecheck, lint and build; in Chromium, uploads, a text style with an uploaded font, a market badge, and disclaimer draft → approve; with the switch off, the pages and upload routes return 404.

### Game manifests (2026-10-04)

Third phase of the ad-automation pilot, behind the same `AUTOMATION_ENABLED` switch.

- Migration `0011_game_manifests.sql` is additive: `game_manifests` holds versioned JSON bodies per game (draft, approved, retired), with at most one draft and one approved version. Approving retires the previous approved version in the same batch.
- `src/features/manifest/schema.ts` defines the body: game facts, one entry per static asset (role, subject, tier, pose, framing, alpha, palette, `can_do`, `must_not`, `use_in`, description), one entry per motion file (device, size, fps, duration, cautions) with spin segments (`spin_start`, per-reel stops, `still_grid`, and the recorded win if any), and gaps against the asset guide. Tags come from fixed vocabularies; `panel` and `key_art` were added to the asset guide's roles for UI panels and posters/icons.
- Every save, import and approval validates the whole body and checks that each entry names one of the game's own library files. Library files without an entry are listed on the page but don't block approval.
- Proposals are committed as `manifests/{slug}.json` and bundled into the Worker; **Manage → Games → game → Ad manifest** imports one as a draft, lets an admin correct entries and timings (event buttons seek the video), and approves it.
- `manifests/legacy-of-dead.json` was written from the production files: 24 images inspected for content and transparency, and the three gameplay videos measured by per-reel frame differencing and checked frame by frame. Each video is the same 35,200-coin big win on a 50-coin bet.
- Verified: 189 unit tests (including the committed proposal importing cleanly against its referenced files), typecheck, lint, build and production checks; in Chromium with the real files: import, edit, a rejected timing edit, and seeking.

### Render templates and campaigns (2026-10-04)

Fourth and fifth phases of the ad-automation pilot, behind `AUTOMATION_ENABLED`.

- `src/render` holds the Remotion `SlotAd` template for the five formats: the script's character in the hook (a generated clip, or an animated still until one exists), the chosen gameplay moment with a win popup that covers the game's own counter and shows the campaign's amount without currency or a label, and a packshot with golden rays. Headlines, logos and the win get glare sweeps, sparkles and coins. Text styles share `text-style-css.ts` with the brand kit preview; the fallback font is bundled so renders never fetch. `scripts/render-test.mjs` renders the Legacy of Dead × Betinia DK OSMM fixture locally. The phone mockup was dropped at the owner's request.
- Migration `0012_copy_examples.sql` adds `brand_files.variant`: copy examples (typography only, on a plain background) are reference rows with `variant = 'copy'` and their own brand-kit section. The script writer reads them as images.
- Migration `0013_campaigns.sql` adds `campaigns` (game, brand, market, channel, win amount, requirements, script JSON, draft/approved), `campaign_jobs` (fal.ai requests and their files in private R2) and `automation_models` (one row of model ids, edited in **Manage → Ad models & formats**).
- Flow: game page → **Create a campaign** → brand, market, channel, win amount, requirements → **Write the script** (OpenRouter, default `openai/gpt-5`, JSON checked against the approved manifest and retried once with the problems) → edit → **Approve** → **Generate the hook clip** (fal.ai image-to-video from the chosen character; a new character first gets a still from the image model). Nothing is generated before approval; changing requirements sends the script back to draft.
- Keys are Worker secrets `OPENROUTER_API_KEY` and `FAL_KEY`; pages say when one is missing. fal URLs are checked against fal hosts before use.
- Character concepts (owner request, 2026-10-04): migration `0014_character_concepts.sql` adds `campaign_jobs.selected` and `prompt`, and moves the defaults to `openai/gpt-image-2.5-sunburst` (OpenRouter images API) for stills and Seedance 2.5 (`bytedance/seedance-2.5/image-to-video`) for clips, only where the old defaults were untouched. After approval, **Make 3 concepts** first asks the script model for three clearly different takes on the opening shot (camera, starting pose, composition, dominant light), each set exactly where the script's concept places it, then sends each prompt with the game asset to the image model; each concept shows its prompt; the asset is a reference re-imagined as a full character in a scene, never the symbol tile. Someone picks one, and only the chosen still is animated. Scripts written before this have no `stillPrompt` and fall back to the action; rewriting adds it.
- Transitions (2026-10-04): hook to gameplay is a dive (the hook zooms, blurs and brightens into the cut; the gameplay continues the zoom and settles in about 0.3 s, headline held across); gameplay to packshot is a gold flood (the win's light grows from the counter to fill the frame, then pulls back into the packshot rays behind the logo). Hook clips default to 5 s (scripts allow up to 6 s).
- Videos (2026-10-05): the campaign page ends with **Videos**. After a concept and a hook clip are chosen (the newest finished clip is chosen automatically; **Use this clip** switches), **Render the 5 videos** resolves one spec per format (`src/server/db/campaign-renders.server.ts`): the brand kit's dark logo, fonts and text styles (house gold/silver styles in the brand font for roles without one), the manifest's logos (wide for landscape, squarest elsewhere), background and packshot hero, the script's footage window with the manifest's new optional `crop`, the campaign's win amount, and the market's approved disclaimer and badge. Migration `0015_campaign_renders.sql` queues one row per format; the page polls, previews each MP4 and offers downloads named like `legacy-of-dead_betinia_dk_osmm_stories.mp4` through `/media/campaign-renders/{id}`.
- Render Worker (`render/`, Worker `addx-render`): bound to the app as the `RENDERER` service. A Durable Object per campaign works through queued rows on alarms, one format per alarm, copies the inputs from R2 into a Cloudflare Container (`render/container`: Node, Chromium headless shell, the bundled `src/render` templates; measures image sizes and trims with sharp) and stores each MP4 in R2 with orphan staging. No public route. Deploying it needs Docker on the deploying machine (wrangler builds the image). Verified locally end to end: app → service binding → Durable Object → container → R2, all five formats in about six minutes on four cores.
- Creative polish (2026-10-05, from the owner's comparison with the designers' Legacy of Dead reel): headlines are two large lines, the first white-silver and the second gold, scaled up to fill the text area (text was measured before the brand font loaded, which kept it small); soft dark scrims sit behind headlines, both logos and the disclaimer; the hook clip and packshot still are framed around the character's head (`hook.focus`, default a fifth from the top, which the still prompt now asks for), and landscape shows the whole figure over a blurred copy; the hook plays the clip at 1.2× and dives into the head as it flares gold; the gameplay stage is larger with a lighter win dim; the packshot shows the chosen character still with the game logo and closing line instead of the symbol tile. Clip prompts end with fixed speed and head-glow rules. The manifest page offers **Re-import proposal** so footage crops added to a committed proposal reach an approved manifest as a new draft.
- On-screen win limits (owner, 2026-10-06): migration `0017_win_limits.sql` stores a rule per market and channel, seeded with Sweden 900-1000 on both channels, Denmark OSMM up to 100 and Denmark PSMM no win at all; markets without a row have no limit. Admins edit them under **Compliance**. Creating or editing a campaign rejects amounts outside the rule and suggests an uneven amount inside a range (e.g. 947). Where no win may show, the script must end the gameplay before the spin's win, the template draws no popup and the stored amount is ignored. Script approval and every render re-check the current rule.
- Hook approach per game (owner, 2026-10-07, after Break the Sweet Bank's gold pig head was given a jelly body on a street): the script model now sees the hook candidates and world art as images and picks `hook.approach`: **cinematic** (a figure with a body in painterly or realistic art, re-imagined as key art, as for Legacy of Dead), **mascot** (a head, face or cartoon object kept exactly as drawn, moving only as its form and `can_do` allow) or **scene** (a game moment built from props and the world). The asset's `must_not` list is binding and every prompt keeps the game's own art style. Concept and clip prompts end with approach-specific rules, the stills art director also sees the world art, and admins can switch the approach in the script editor. Headline copy collapses line breaks and odd spaces.
- Hook action (owner, 2026-10-07, comparing a generated hop-and-slow-zoom clip with the designers' Break More Piggy Banks ad): the hook is now a three-beat action story (setup with the prop in anticipation, a strike with impact, a payoff of treasure bursting toward the camera that the cut to the slot rides on), built from the game's own features and props. The script model writes `videoPrompt` as a timed shot list with a camera move per beat (whip pan, orbit, crash zoom, shake on impact) and gets one retry when it doesn't; concept stills start in anticipation with the props in frame; the fixed clip suffix no longer forces a slow push-in on the face.
- Game-specific hooks (owner, 2026-10-07): only action and excitement are universal. The script model first writes `hook.inspiration` (the game's world, hero and form, signature feature or prop, mood) from the manifest and art, then builds the beats from it: the strike is the game's signature feature made physical, the payoff is the game's own reward, and the camera language fits its mood. Contrasting examples (piggy bank, Egyptian tomb, Greek gods) illustrate the bar and are never reused; a missing inspiration gets one retry. The clip suffix no longer prescribes a treasure burst. The field is optional for older scripts and editable on the campaign page.
- Text treatment removed (owner, 2026-10-07): the script's free-text `textTreatment` was a model-written note the render never used (the render applies the brand kit's text styles), and the prompt's "silver/gold" wording leaked Betinia's look into other brands' scripts. The model no longer writes it, the field is hidden, and the headline lines are described as the brand's subline and headline styles. Older scripts that carry it still parse.
- Three hook clip takes (owner, 2026-10-07, after a nearly usable clip was spoiled by a double camera rotation at the start): "Generate 3 clips" asks the script model for three takes on the script's clip prompt (same story, hero, setting and payoff; small differences in camera move, angle, timing and payoff strength), sees the chosen still, and submits all three to the video model. Prompts allow exactly one camera move per beat and never two rotations back to back. If the takes can't be written, all three use the script's prompt. The first finished clip is used until a person picks another; a campaign keeps at most 12 clips.
- Render review fixes (owner, 2026-10-07, QuickCasino SE Break the Sweet Bank renders vs the designers' Break More Piggy Banks 1920x1080 ad): the subline used the headline's word space, so word gaps were too wide; each line now uses its own. Logo and copy scrims and the packshot logo shadow are much softer. The packshot game logo is about twice as large, with the character's head placed higher behind it. Glares now repeat across the copy every 1.8 s with sparkles around it. The win counter uses the game's look from a new optional manifest `game.win_style` (bundled display font "rounded" Lilita One or "serif" Cinzel, or the brand font; fill gradient, outline, glow), defaulting to slot gold, never the brand's colours. Landscape follows the designers' layout: the art covers a left column and fades into the background, the slot sits on the left, and the brand logo and copy form a right-hand column above the disclaimer. Wide formats still reuse the vertical hook clip until per-format hooks exist.
- Hybrid direction (owner, 2026-10-07, chosen on a decision card): AI hook and packshot per format, real reels with AI effect layers, and Remotion as the compositor with a live preview and settings. Step 1, the wide hook: "Make the wide version" on the campaign page recomposes the chosen still as a 3:2 landscape shot (image model, chosen still as reference, character in the left 60 %) and animates it with the chosen clip's prompt. Jobs carry an `aspect` (tall or wide, migration 0019); one of each kind and aspect is chosen. 1200x628 renders open full-frame on the wide clip with only the brand logo, as in the designers' wide ads, and fall back to the vertical clip in a side column without one. Next: per-format packshots, AI effect layers around the reels, then the live preview with settings.
- Hybrid step 2, per-format packshots (2026-10-07): "Make packshots" on the campaign page recomposes the chosen hook still twice, tall (2:3) and wide (3:2), with the character high in the frame and calm space below or beside it for the game logo and closing line, so the logo no longer covers the character's face. Jobs carry a `role` (hook or packshot, migration 0020); one packshot is chosen per aspect. 1200x628 closes on the wide packshot, the other formats on the tall one, and renders without packshots keep the hook still.
- Hybrid step 3, reel effects (2026-10-07): the reels sit in a glowing rim in the game's win colours that turns, breathes and flares when the amount lands, and the game's own cut-out symbols (high, then special; static PNG/WebP/AVIF with transparency marked for the win module, one per subject, at most five) burst out of the reels past the frame's edge, out of both sides in tall formats and out of the left in 1200x628 so they stay clear of the logo and copy.
- Hybrid step 4, live preview and settings (2026-10-07): a **Preview and settings** card on the campaign page plays any format in the browser with Remotion's Player from the same template the renderer uses. Files come from an admin-only `/media/render-preview/{campaign}/{file}` route that serves only files the campaign's specs reference; the browser measures image sizes, logo/symbol trims and the clip length the way the container does. Sliders adjust text size, word spacing, brand logo size, logo shadow, packshot logo size, effects strength and packshot length, for all formats or one format on top. Saved settings live on the campaign (`render_settings`, migration 0021, revision-checked, the script stays approved) and travel in every render spec as `tweaks`. Hook clips are HEVC, so the preview needs a browser that plays HEVC (Chrome or Safari on a Mac).
- Owner feedback on the Hybrid steps (2026-10-07):
  - The wide hook is no longer generated from scratch, which changed the shot. "Make the wide version" now uploads the chosen vertical clip to fal storage and reframes it to 16:9 with Luma Ray 3.2 Reframe (`luma/agent/ray/v3.2/reframe`, 720p). The source is full height, centred a third of the way in, and the scene is painted out to the sides. The character and action stay identical. Older wide picks are cleared, and the reframe becomes the pick when it finishes. 1200x628 needs only the wide clip, with no wide still.
  - Fix (2026-10-08): the first real reframe came back from Luma as "Invalid input" (422). Diagnostic requests on a synthetic clip ruled out 10-bit HEVC, the 5.04 s length and prompt length. The same request failed with the concept's still prompt appended and succeeded with the reframe rules alone, so the reframe prompt is now the rules only. The model sees the footage itself.
  - Fix (2026-10-13): the Gates of Olympus manifest picked a PSD as its wide logo, so the browser preview (and the renderer's sharp) could not read it. Render specs now draw only PNG, JPEG, WebP or AVIF images; a source file such as PSD or TIFF is used through its browser-safe preview derivative, or left out when it has none.
  - Packshots came back as unrelated characters (a dragon and a red panda) because the image model got only "the same character" plus the reference image. The prompt now also carries the chosen concept's own description, as the wide still prompt did (inferred cause; the image model's handling of the reference can't be checked without generating).
  - The preview can now edit the on-screen copy (saved as `render_settings.copy`, in place of the script's in every format). It can move the brand logo, the copy and the packshot logo as blocks (per format or for all), and show the format's safe zones (red dashes, with the disclaimer and offer zones in blue; preview only).
  - Gradient text lost the accents above capitals (Ö rendered as O) because the gradient was clipped to a box shorter than the glyphs. Each word now has room above and below.
- Verified: 202 unit tests, typecheck, lint, build; in Chromium: create a campaign, missing-key states, a rejected gameplay range, save, approve, reopen, requirements edit and the model picker. The OpenRouter and fal.ai calls are covered by tests with mocked responses only, because no keys are configured yet.

### Email sign-in (2026-10-13)

First phase of the overhaul (plan agreed with the owner in the project thread). Cloudflare Access allows 50 users, so the app now signs people in itself.

- better-auth 1.7.7 with its email-OTP plugin on D1 (migration `0022_auth.sql`: better-auth's `auth_users`, `auth_sessions`, `auth_accounts`, `auth_verifications`, plus `auth_rate_limits` and `auth_events`). One email carries both a link and a 6-digit code (hashed in D1, 10 minutes, one use, 3 tries). The link puts the code in the URL fragment, so it never reaches server logs, and opens a page that signs in only on a click, so mail scanners can't spend it. Emails go through Resend after the response (`waitUntil`), so allowed and refused addresses answer in about the same time.
- `src/routes/api/auth/$.ts` routes only three endpoints (send code, sign in, sign out) plus the public Turnstile site key; sign-up, passwords, email change and account deletion answer 404. Code requests need a Turnstile token checked server-side (hostname and action), are limited to 10 per IP per 15 minutes and 5 per address per hour, and answer the same whether or not the address is allowed. Code entries are limited to 20 per IP per 15 minutes. A database hook refuses to create an account for any address outside the allowlist.
- `requireUser` accepts the local dev override, a verified Access JWT (while Access fronts the hostname and on previews), or a session whose email is still on `ADMIN_EMAILS`, `ALLOWED_EMAILS` or `ALLOWED_EMAIL_DOMAINS`. Session cookies are HttpOnly, Secure, SameSite=Lax, 14 days, renewed daily while used; a 5-minute signed cookie cache spares D1 a lookup per image.
- Signed-out page requests redirect to `/sign-in?next=…`; everything else answers 401. The app's pages moved under a pathless `_app` layout that owns the library loader, so the sign-in page loads no library data. The sidebar footer has Sign out for email sessions.
- Verified: 21 new unit tests (allowlist, Turnstile, rate limits, the full send/sign-in flow against better-auth on the test D1, enumeration, extra fields, unrouted endpoints, cross-site posts), full suite 258 passing, typecheck, lint, build; in Chromium against local dev: redirect with `next`, Turnstile test widget, code request, the emailed link in a fresh browser, sign-in landing on `next`, cookies HttpOnly/Lax, sign-out.
- Owner decisions (2026-10-13): the allowlist, sender and Turnstile site key are plain-text dashboard variables (`keep_vars`), so they can be changed without a deploy; Turnstile runs in invisible mode.
- Open: Resend key and sending domain, the Turnstile widget, secrets, dashboard variables, then removing Access from the production hostname (see README → Email sign-in).


### Shell and roles (2026-10-13)

Second phase of the overhaul. Campaigns become a core feature for everyone and the admin pages move out of the way.

- Sidebar: **Campaigns** and **Library** at the top; the market selector and game list only while in the Library; a collapsible **Admin** group pinned at the bottom for admins (Dashboard, Games, Compliance, Brands, Markets & rankings, Providers, AI models & formats). Breadcrumbs start from the section. The library index keeps only the name filter and market selector; provider and category filters still work through the URL (search results, the game page's provider link) and show as removable chips.
- Roles: members (everyone signed in who is not on `ADMIN_EMAILS`) add game content and run campaigns; they change or delete only what they added. Migration `0023_content_owner.sql` adds a nullable `created_by` to `assets`, `motion_files`, `screencast_links` and `projects`; older rows stay NULL and admin-only. Server functions use `requireOwnerOrAdmin`, upload routes `authorizeOwner` (motion upload parts, completion and abort check the upload's starter), and `authorize` now applies the same-origin check to every write at any level. Uploading game icons and editing game details stay admin-only.
- Game page: an **Add content** button (`?edit=true`) swaps the three tabs for the upload and link managers, with edit and delete controls only on the viewer's own content (all content for admins). Buttons for **New campaign** and **Ad manifest** sit beside it; admins also get **Game details**.
- Routes: `/campaigns` lists every campaign (newest change first); `/campaigns/new` picks a game, then `?game=<slug>` shows that game's create form and campaigns; `/campaigns/$campaignId` is the campaign page; `/games/$slug/manifest` is the manifest page. The old `/admin/campaigns`, `/admin/games/$id/campaigns`, `/admin/games/$id/manifest` and `/admin/kits` routes are gone. Members opening `/admin` see "Admins only" (404) instead of a 500.
- Brands and Brand kits merged: `/admin/brands` lists each brand with project, kit file and text style counts; `/admin/brands/$brandId` is the kit with **Rename or archive** on the same page. `/admin/automation` became `/admin/models` (AI models & formats).
- `AUTOMATION_ENABLED` is retired: no var, no 404 gates. Campaign, manifest and campaign media functions require a signed-in user; brand kits, compliance, ad formats and AI models require an admin. Brand and compliance media are readable by members because campaign previews show them.
- Owner decision (2026-10-13): no per-person cap on AI generation; members generate freely.
- Migration 0023 applied to the shared D1 and a preview uploaded (2026-10-13, owner's go); production not deployed.
- Verified: typecheck, lint (no new warnings), 263 unit tests (new: permission rule, ownership recorded and read back), and in Chromium against local dev with demo data, as a member and as an admin: every page above, a member upload with edit/delete shown only on the member's file, member 403 on a game icon upload and on another's upload session, 403 on a cross-origin upload, and the Admin group hidden from members.

### Assets become the manifest (2026-10-13)

Phase 3 of the overhaul. The manifest is now kept per asset instead of as a separate document to draft and approve.

- Migration `0024_asset_descriptions.sql` is additive: `asset_descriptions` (one manifest entry per static asset, removed with its asset), `game_profiles` (the manifest's game section) and `automation_models.vision_model` (default `google/gemini-3.8-flash`, editable on the AI models page). It copies every approved hand-written manifest into profiles and descriptions, so Legacy of Dead and the others keep their entries exactly.
- The approved `game_manifests` row is now assembled from the profile and descriptions, with motion timings and gaps carried over from the previous approved version, and is written as a new approved version whenever it changes. Campaign code reads it unchanged and scripts keep pointing at the version they were written against. Approving a hand-edited draft on the manifest page copies it back into profiles and descriptions; deleting an asset drops its entry.
- Upload flow (game editor): files upload, then the vision model looks at each one with the game, its profile and the already described files as context and fills a card (name, what it is, what it shows, where it fits; subject, colours, pose, framing, do/don't and notes under More details). People fix the cards and press Save all. If the game has no profile yet, the model writes one from the described files. Files left unsaved stay in the library under "Not described yet".
- Images go to the model shrunk to 1024 px through the Images binding (`IMAGES`), with transparency flattened onto magenta so the model can see cut-outs; formats without an alpha channel are forced to `alpha: false`. SVG, PSD and TIFF use their preview image, or are described by hand. Replies use OpenRouter strict JSON schema output from the manifest vocabularies, are tidied and validated, and the model is asked once more if an answer doesn't fit.
- Groups replace Logo / Character / Assets on the game page and editor: Logos, Characters, Symbols, Backgrounds and scenes, Props and multipliers, UI and frames, Key art, and "Not described yet". Empty groups are hidden. The old `category` column is kept in step with the role.
- Game page: "About this game" shows the profile (edit, or rewrite with AI); an image's preview shows its description with Edit description / Describe for anyone signed in.
- Backfill: AI models page → Asset descriptions describes every undescribed image, writes missing profiles and rebuilds each manifest, saving answers without review. It runs from the browser four images at a time and resumes where it stopped.
- Verified: 15 new unit tests (saving, ownership, revision conflicts, cascade, assembly keeping the hand-written order/motion/gaps, no-op rebuilds, the 0024 copy reproducing the hand-written manifest, reply tidying, alpha detection, retry, prompts), full suite 273 passing, typecheck, lint; in Chromium against local dev with real OpenRouter calls: upload of three images, review, Save all, profile written, groups on the game page, and a backfill of three undescribed images.
- Not in this phase: automatic spin detection for gameplay videos (motion entries still come from the hand-written manifests).
