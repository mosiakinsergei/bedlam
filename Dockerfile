# Bedlam web app on Node (Railway). D1 → SQLite on the volume at /data,
# R2 → an S3 bucket, render runners in-process; see platform/ and RAILWAY.md.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG RAILWAY_GIT_COMMIT_SHA
ENV RAILWAY_GIT_COMMIT_SHA=$RAILWAY_GIT_COMMIT_SHA
# The server bundle imports some devDependencies (Remotion parts): no prune.
RUN npx vite build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NODE_NO_WARNINGS=1 DATABASE_PATH=/data/bedlam.sqlite
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./
COPY platform ./platform
COPY migrations ./migrations
EXPOSE 3000
CMD ["sh", "-c", "node platform/import-from-cf.mjs && node platform/migrate.mjs && exec node platform/serve.mjs"]
