# The preview container: Node and Debian's ffmpeg (libvpx VP9, libopus),
# making browser-safe WebM previews of uploaded MOV files and After Effects
# copies (ProRes 4444 or H.264 MOV) of WebM footage. Build context is
# this directory. Workers Builds builds it on every deploy of the render
# Worker (`npx wrangler deploy -c render/wrangler.jsonc`); by hand:
#   docker build render/preview
FROM node:22-bookworm-slim

RUN apt-get update \
	&& apt-get install -y --no-install-recommends ffmpeg ca-certificates \
	&& rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server.mjs args.mjs ./

ENV NODE_ENV=production
EXPOSE 8080
# Output goes to /tmp/server.log, readable over `wrangler containers ssh`.
CMD ["sh", "-c", "exec node server.mjs >> /tmp/server.log 2>&1"]
