# Bedlam on Railway

Bedlam moved off Cloudflare Workers on 18.12.26. The app code is unchanged
except for `platform/` (Node stand-ins for the Workers bindings), the
`vite.config.ts` aliases, the client-IP header (`src/server/auth/client-ip.ts`)
and the configurable number of render servers (`RENDER_SERVERS`).

| Cloudflare | Railway |
| --- | --- |
| Worker `addx-library` | service **web** (`Dockerfile`), volume at `/data` |
| D1 `bedlam` | SQLite file `/data/bedlam.sqlite` (`platform/d1.ts`) |
| R2 `bedlam-media` | S3 bucket (`platform/r2.ts`) |
| Images binding | sharp (`platform/images.ts`) |
| Worker `addx-render` + Durable Objects | runs inside **web** (`platform/install.ts`, `platform/durable.ts`) |
| Containers `RenderContainer` | services **render-0…n** (`render/container/Dockerfile.railway`) |
| Container `PreviewContainer` | service **preview** (`render/preview/Dockerfile.railway`) |
| Cron triggers | timers in `platform/serve.mjs` and `platform/install.ts` |

## Services

- **web**: root `Dockerfile`, volume mounted at `/data`, public domain.
- **render-0** (and render-1… for parallel renders): variable
  `RAILWAY_DOCKERFILE_PATH=render/container/Dockerfile.railway`, no public
  domain, private port 8080.
- **preview**: `RAILWAY_DOCKERFILE_PATH=render/preview/Dockerfile.railway`,
  no public domain, private port 8080.

## Variables on web

Plain (from the old `wrangler.jsonc` vars): `ADMIN_EMAILS`,
`ALLOWED_EMAIL_DOMAINS`, `ALLOWED_EMAILS`, `AUTH_EMAIL_FROM`,
`BETTER_AUTH_URL`, `TURNSTILE_SITE_KEY`, `MAX_UPLOAD_BYTES`,
`MAX_MOTION_UPLOAD_BYTES`, `JIRA_BASE_URL`.

Secrets: `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`,
`OPENROUTER_API_KEY`, `FAL_KEY`, `ELEVENLABS_API_KEY`.

Storage: `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
`S3_SECRET_ACCESS_KEY`, optional `S3_FORCE_PATH_STYLE=true`.

Render: `RENDER_SERVER_URLS=http://render-0.railway.internal:8080[,…]`,
`RENDER_SERVERS` (= number of URLs), `PREVIEW_SERVER_URL=http://preview.railway.internal:8080`.

Other: `CLIENT_IP_HEADER` (`x-real-ip` on Railway, `cf-connecting-ip` when
Cloudflare proxies the domain), `DATABASE_PATH` (default `/data/bedlam.sqlite`).

## Data

- Database: `node platform/import-d1.mjs <export.sql> /data/bedlam.sqlite`
  loads a D1 export once (refuses to overwrite unless `FORCE=true`), and
  marks every migration in `migrations/` as applied.
- Migrations: `platform/migrate.mjs` runs before each start and applies new
  files in `migrations/`. Keep them additive.
- Files: the R2 bucket is copied object by object to the S3 bucket with the
  same keys.

## Local run

    npm ci && npx vite build
    HOST=0.0.0.0 DATABASE_PATH=./local.sqlite node platform/migrate.mjs
    HOST=0.0.0.0 DATABASE_PATH=./local.sqlite node platform/serve.mjs

## Moving the data from Cloudflare (18.12.26)

- `platform/import-from-cf.mjs` runs before each start: with `CF_API_TOKEN`,
  `CF_ACCOUNT_ID` and `CF_D1_DATABASE_ID` set, it exports the live D1 and loads
  it when `/data/bedlam.sqlite` is missing or `D1_REIMPORT_ID` changed. Change
  `D1_REIMPORT_ID` at cutover, then remove the CF variables.
- `platform/copy-r2.mjs` copies the R2 bucket into the S3 bucket and skips
  objects already copied. It runs as the one-off service **copier**
  (start command `node platform/copy-r2.mjs`), and can be re-run.
