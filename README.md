# Bedlam — Games Library

Private workspace for internal designers and marketing managers. The **Library** holds every game's assets, footage and previous projects; **Campaigns** turn a game's assets into branded static and motion ads.

Product and engineering rules live in `CLAUDE.md` / `AGENTS.md` (identical). Current phases are in `DEVELOPMENT_PLAN.md`; the earlier plan and its detailed build record are in `docs/history/`.

## Stack

TanStack Start (file routes, SSR, server functions) on Cloudflare Workers via the Cloudflare Vite plugin · D1 for records · private R2 for images and icons · email sign-in with better-auth, Resend and Turnstile (Cloudflare Access during the switch) · shadcn/Radix UI · Vitest.

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars      # local identity + admin list (git-ignored)
npm run db:migrate:local            # apply D1 migrations to local state
npm run db:seed:local               # optional: clearly labelled DEMO fixtures
npm run dev                         # http://localhost:3000
```

`DEV_IDENTITY_EMAIL` in `.dev.vars` impersonates a user **only** in `npm run dev` on `localhost`. Production builds compile this path out; every request there needs a valid Cloudflare Access JWT. Change it to a non-admin address to test the viewer experience (restart the dev server after editing `.dev.vars`).

To load the real catalogue instead, run `npm run db:import:games` (see *Importing the master games list*). The demo seed **wipes all local tables** and loads fixtures: overlapping UK/DE/CA lists, the same game at different ranks, a Canada-only game, an unranked game, an archived game, prompts, projects, and a few SVG icons.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server with local D1/R2 |
| `npm test` | Vitest: domain, authorization, ranking, search, storage recovery |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run check` / `lint` | Biome |
| `npm run build` / `preview` | Production build / local preview of it (fails closed without Access) |
| `npm run generate-routes` | Regenerate `src/routeTree.gen.ts` |
| `npm run cf-typegen` | Regenerate `worker-configuration.d.ts` after changing `wrangler.jsonc` |
| `npm run deploy` | **Deploys to Cloudflare.** Not a verification step. |

## Layout

- `src/routes` — thin route files (pages, `/media/*` authenticated file responses, `/api/*` upload handlers)
- `src/features/{games,assets,screencasts,projects,search,admin}` — UI, schemas, and `*.functions.ts` server functions
- `src/server` — server-only: Access verification and `requireUser`/`requireAdmin`, D1 repositories, R2 storage with compensation
- `migrations` — D1 schema migrations
- `test/d1.ts` — D1/R2 test doubles (node:sqlite) so repositories run against the real migrations

## Deployment

Your existing Cloudflare Access application protects the hostname. The Worker does not replace it. It validates the `Cf-Access-Jwt-Assertion` header that Access adds, so it needs that application's team domain and AUD tag. Without them, every request gets 401.

### First production deploy

Run from the repository root, logged in to the Cloudflare account that owns the domain and the Access application.

1. **Account check:** `npx wrangler whoami`
2. **Create storage:**
   - `npx wrangler d1 create bedlam`, then copy the printed `database_id` into `wrangler.jsonc`.
   - `npx wrangler r2 bucket create bedlam-media`. Keep it private: no public access, no r2.dev URL, no custom domain.
3. **Fill in `wrangler.jsonc`:**
   - `ACCESS_TEAM_DOMAIN`: `https://<team>.cloudflareaccess.com` (Zero Trust → Settings → Team domain).
   - `ACCESS_AUD`: the Application Audience (AUD) tag of the Access application that protects the hostname (Zero Trust → Access → Applications → your app).
   - `ADMIN_EMAILS`: comma-separated admin emails (a plain var; the repo is private).
   - `JIRA_BASE_URL` (optional): `https://<org>.atlassian.net`.

   The hostname is attached to the Worker in the Cloudflare dashboard, not in `wrangler.jsonc`, and must be covered by your Access application.
4. **Preflight:** `npm run prod:check`. It must end with “All production checks passed.”
5. **Schema:** `npx wrangler d1 migrations apply bedlam --remote`
6. **Deploy:** `npm run deploy`
7. **Smoke test:** open `https://<hostname>` in a browser. Access shows its login, then the library loads. The sidebar footer shows your email and “Admin”. `curl -sI https://<hostname>/` must not return 200.
8. **Games, providers, markets, rankings, categories:**
   - `npx wrangler d1 time-travel info bedlam` (note the bookmark)
   - `npm run db:import:games -- --dry-run`
   - `npm run db:import:games -- --remote`
9. **Thumbnails and logos:**
    - `npm run icons:build` (only if `games-lists/images` changed)
    - `npm run icons:import -- --remote --dry-run`
    - `npm run icons:import -- --remote`
10. **Data check:**
    - `npx wrangler d1 execute bedlam --remote --command "SELECT COUNT(*) AS games, SUM(icon_key IS NOT NULL) AS with_icon FROM games"` returns 152 and 111.
    - Open a market (e.g. Ontario) and a game page.

`npm run db:seed:local` is local-only demo data. Never point it at production.

### Later deploys

Cloudflare Workers Builds is connected to the repository for both Workers: **merging into `main` deploys production** (`addx-library` and the `addx-render` renderer, whose container image is built from `render/container/Dockerfile`). So:

1. Work on a branch, open a PR and test a preview version (below).
2. Before merging, note a Time Travel bookmark (`npx wrangler d1 time-travel info bedlam`) and apply any new migration (`npx wrangler d1 migrations apply bedlam --remote`). Migrations stay additive, because previews and production share the database.
3. Merge only on the owner's go.

Any change under `render/`, `src/render/` or `src/features/automation/text-style-css.ts` redeploys the one shared renderer, so keep renderer changes backward compatible with specs the app already sends. `npm run deploy` is for emergencies only.

### Preview deployments

A preview version runs new code at `<alias>-addx-library.<account-subdomain>.workers.dev` without changing what production serves. It uses the **production** D1 database and R2 bucket, so apply any new migrations first (they must be additive), and anything uploaded through a preview is real production content.

1. Make sure the production Access application also covers preview URLs. If a preview ever uses a different Access application, append its AUD tag to `ACCESS_AUD` after a comma.
2. `npm run prod:check`
3. `npx wrangler d1 time-travel info bedlam` (note the bookmark), then `npx wrangler d1 migrations apply bedlam --remote`
4. `npm run build && npx wrangler versions upload`; the output prints the preview URL (`<version>-addx-library.mrktng-design.workers.dev`). Email sign-in works there through `PREVIEW_HOST_SUFFIX`.

Previews call the same `addx-render` renderer as production, so a preview's live player shows new template code, but its rendered files come from the renderer currently deployed. Production takes the change when the PR merges.

### Troubleshooting

- **401 “Sign in through Cloudflare Access” after the Access login:** `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` does not match the Access application that covers the hostname. With several Access applications on the domain, use the AUD of the most specific one that matches the hostname.
- **Signed in but shown as “Viewer”:** the email is not in `ADMIN_EMAILS` (exact match, case-insensitive).

### Email sign-in

Cloudflare Access allows 50 users, so the app signs people in itself: they enter a work email, pass Turnstile, and get an email with a sign-in link and a 6-digit code (both work once, for 10 minutes). The link opens a page with a **Sign in** button rather than signing in on load, so mail scanners that open links can't use it up. Only `ADMIN_EMAILS`, `ALLOWED_EMAILS` and addresses at `ALLOWED_EMAIL_DOMAINS` can get a code; everyone else sees the same "If this address is allowed…" message and no email is sent. Sessions last 14 days and renew while used. Removing an address from the lists locks it out on its next request. Attempts are logged in the `auth_events` table.

Setting it up, while Access still fronts the hostname (both work side by side):

1. In Resend, verify the sending domain and create an API key.
2. In Cloudflare → Turnstile, add a widget for `bedlam.mdesign.team` in **Invisible** mode.
3. Set the secrets: `npx wrangler secret put BETTER_AUTH_SECRET` (e.g. `openssl rand -base64 32`), `RESEND_API_KEY` and `TURNSTILE_SECRET_KEY` (the widget's secret key).
4. Apply migrations (`0022_auth.sql`) and deploy as usual.
5. In Workers → addx-library → Settings → Variables, add these as plain text. `keep_vars` in `wrangler.jsonc` keeps them across deploys, so this is where they are edited from now on:
   - `ALLOWED_EMAIL_DOMAINS`: comma-separated domains, exact match (`example.com` does not admit `sub.example.com`)
   - `ALLOWED_EMAILS`: single addresses outside those domains
   - `AUTH_EMAIL_FROM`: e.g. `Games Library <sign-in@example.com>`, on the domain verified in Resend
   - `TURNSTILE_SITE_KEY`: the widget's site key
6. Optional extra layer: a Cloudflare WAF rate-limiting rule on `/api/auth/*`.
7. Cut over: remove the Access application from the production hostname (keep it on preview URLs). Open the site in a private window, sign in with an allowed address, then confirm a non-allowed address gets no email and `curl -sI https://<hostname>/games/x` answers 302 to `/sign-in`.

Locally, leave `DEV_IDENTITY_EMAIL` out of `.dev.vars`, set `ALLOWED_EMAIL_DOMAINS`, and the dev server prints the sign-in link instead of emailing it.

### Changing admins

Edit `ADMIN_EMAILS` in `wrangler.jsonc` and redeploy. Emails are trimmed and lower-cased before an exact comparison. Everyone else who passes Access is a viewer.

### Backups, migrations, and recovery

- D1 Time Travel can restore the database to a point in the last 30 days; note the bookmark (`wrangler d1 time-travel info`) before running a migration.
- Migrations are forward-only; write a new migration to undo a change. Test with `npm run db:migrate:local` first.
- R2 objects are referenced by D1 rows. Uploads, replacements, and deletions register object keys in `storage_orphans` before touching R2, so an interruption never leaves a row pointing at a missing file. Admins can retry cleanup from *Manage → Games → Storage cleanup*.

## Importing the master games list

`npm run db:import:games` reads `games-lists/master-games-by-market.csv` and backfills providers, games, the nine markets (Sweden `se`, Denmark `dk`, Ontario `ca-on`, New Jersey `us-nj`, Spain `es`, Greece `gr`, Romania `ro`, Mexico `mx`, Chile `cl`) and each market's top list.

- `--dry-run` prints a summary and the SQL file path without writing. Local D1 is the default; `--remote` writes production (check `wrangler d1 time-travel info bedlam` first).
- Re-running is safe: existing providers, markets, and games (matched by normalized name, code, and slug) are kept as admins edited them; each imported market's list is replaced whole.
- Ranks are stored as contiguous 1…n in source order. Entries sharing a source position (split variants) keep CSV order, and source gaps close.
- Rows with several provider values are resolved by `OVERRIDES` in `scripts/lib/games-csv.mjs`; edit that table or reassign providers in the admin UI.
- Category maps `Casino` → Slot and `Live Casino` → Live Casino. On re-import, category is refreshed only on games not edited since the last import. The availability column is not imported.

## Game thumbnails and logos

Verified game artwork lives in `games-lists/images/verified/` (see its `manifest.json`).

1. `npm run icons:build` renders, per game, `games-lists/images/icons/<slug>/thumb.webp` (128×128: sidebar, library cards, search) and `logo.webp` (384×384: game page header). Images are fitted like CSS `object-fit: contain` (never cropped, transparent padding). Originals are untouched.
2. `npm run icons:import` uploads them to the private R2 bucket and links them to games in D1 (`icon_key`, `logo_key`). Local by default; `-- --remote` for production; `-- --dry-run` to preview. Re-runs skip unchanged games, never replace thumbnails an admin uploaded in the app, and register superseded objects for Storage cleanup.

Uploading a thumbnail in the admin editor replaces both: the page then uses the uploaded image as its logo.

## Importing game asset packages

Curated packages live in `tmp/game-assets/<provider>/<slug>/` (not committed; the layout is in its `README.md`). `scripts/import-game-package.mjs` uploads one or more of them to production, **replacing** each game's library files with its package:

```sh
set -a && . ./.env && set +a
node scripts/import-game-package.mjs tmp/game-assets/pragmatic-play/big-bass-halloween-2   # dry run
node scripts/import-game-package.mjs tmp/game-assets/light-wonder --verbose                # every package below, file by file
node scripts/import-game-package.mjs <dir> --as owner@example.com --apply                  # writes; owner approval per run
```

- The dry run reads production D1 (read-only) and prints per game what it would upload (shown vs download-only, bytes, folders, descriptions), the rows and objects it replaces, files it keeps because a campaign uses them, the thumbnail and profile changes, what it leaves out (`media-pack-from-provider/`, notes) and anything blocking.
- Descriptions come from Slot Lab (`slot-studio-pixi/data/descriptions/<slug>.json`, or `--descriptions <dir>`), validated against the production schema; game.txt's grid, pays, features and max win go into an existing profile.
- `--apply` needs migration 0047, prints a Time Travel bookmark, then per game: stages the new keys in `storage_orphans`, uploads and reads back every file (SHA-256), commits the new rows and removes the old ones in one D1 transaction, and deletes the old objects. A failure before the commit leaves the library as it was; leftovers wait for Admin → Storage cleanup. Files over 300 MiB go up in parts through R2's S3 API (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_ACCOUNT_ID`).
- Afterwards the app's cron rebuilds the game's manifest (within five minutes) and describes its gameplay videos.

## Compliance

Admin → Compliance holds everything an ad must show, per market and for every brand:

- **AI label:** one image for all European markets (upload or replace it at the top). Each market has a "Uses the AI label" switch (on for DK, ES, GR, RO, SE). A campaign switches the label on; it shows first, before the badges.
- **Badges:** every badge of a market shows on every ad there, in the order set with the arrows.
- **Win limits** per channel, and **Rules** (switches plus a note) that the AI follows when it writes scripts, copy and image and video prompts. The rules list lives in `src/features/compliance/rules.ts`. The source documents are in `compliance/`, which is not committed.
- **Disclaimers** per channel and language (variant), versioned and approved. A PSMM campaign without its own disclaimer uses the market's OSMM one.

## After Effects export

Campaign videos get their sound from ElevenLabs through fal.ai (the same `FAL_KEY` secret as images and clips; DEVELOPMENT_PLAN.md phase 7): music in the game's style and effects placed on the video's own events, made automatically when the video first opens and made again from the Sound panel. Videos rendered without sound get it laid on (Add sound under the videos); the picture isn't rendered again, so the render Worker must be on container version 20 or later.

Motion campaigns can be saved as an After Effects package from the campaign page (Preview and adjust > Export to After Effects). The package layout, naming convention and what is and isn't rebuilt are in `docs/after-effects-export.md`.

## Content conventions

- Images are grouped by their described role (Logos, Characters, Symbols, Backgrounds and scenes, Props and multipliers, UI and frames, Key art, Not described yet).
- The game page shows only previewable files (PNG, JPEG, WebP, AVIF, animated GIF; MP4, WebM, audio). Sources (PSD, SVG, AI/EPS, TIFF, PDF/PPTX/DOCX, fonts, After Effects projects, package `sources/`) are download-only: they are listed in Add content and included in **Download all assets** (`<Game>_assets_<date>.zip`, in the package's folders).
- Motion assets: Google Drive links for raw and edited screencasts, plus uploaded motion files (MP4, MOV, WebM, audio, After Effects) in private R2.
- Projects need a brand, ≥1 market, ≥1 Jira key (normalized to `ABC-123`), an `https://app.air.inc` share link, and a Drive source link. Prefer individual Air asset share links for single videos. Bedlam never changes Air sharing; Air and Drive keep their own permissions.
- Market top lists are editorial positions, not country availability. Archiving a game removes it from every list and moves later games up.
