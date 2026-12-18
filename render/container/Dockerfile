# The render container: Node, Chromium's headless shell and the Remotion
# templates from src/render. Build context is the repository root. Workers
# Builds builds it on every deploy of the render Worker
# (`npx wrangler deploy -c render/wrangler.jsonc`); by hand:
#   docker build -f render/container/Dockerfile .
FROM node:22-bookworm-slim

# Libraries Chromium's headless shell needs (Remotion's Debian list).
RUN apt-get update \
	&& apt-get install -y --no-install-recommends \
		ca-certificates libnss3 libdbus-1-3 libatk1.0-0 libgbm1 libasound2 \
		libxrandr2 libxkbcommon0 libxfixes3 libxcomposite1 libxdamage1 \
		libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 strace procps \
	&& rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY render/container/package.json ./
# An optional extra CA (secret "ca") for builds behind a TLS proxy; it is
# never stored in the image.
RUN --mount=type=secret,id=ca,required=false \
	export NODE_EXTRA_CA_CERTS=$([ -f /run/secrets/ca ] && echo /run/secrets/ca) \
	&& npm install --omit=dev --no-audit --no-fund \
	&& node --input-type=module -e "import { ensureBrowser } from '@remotion/renderer'; await ensureBrowser();"

COPY src/render ./src/render
COPY src/features/automation/text-style-css.ts ./src/features/automation/
COPY render/container/bundle.mjs render/container/server.mjs render/container/trace.mjs ./
RUN node bundle.mjs

ENV NODE_ENV=production
EXPOSE 8080
# Output goes to /tmp/server.log, readable over `wrangler containers ssh`.
# The container has no internet, yet something on the render path does
# reverse DNS lookups of the container's own address on the main thread;
# against unreachable resolvers each took 20-40 s and froze the render. With
# a local resolver that refuses at once, those lookups fail immediately.
CMD ["sh", "-c", "printf 'nameserver 127.0.0.1\\noptions timeout:1 attempts:1\\n' > /etc/resolv.conf 2>/dev/null; exec node server.mjs >> /tmp/server.log 2>&1"]
