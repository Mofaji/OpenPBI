FROM node:24-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The build opens a database of its own, as root. It must not reach the volume, where the website could not write to it.
RUN npm run build && rm -rf .next/cache data

# Debian 12 has Python 3.11, which the extractor is tested with.
FROM node:24-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 python3-venv && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY extractor/requirements.txt extractor/
RUN python3 -m venv .venv && .venv/bin/pip install --no-cache-dir --only-binary=:all: -r extractor/requirements.txt
COPY --from=build /app ./
# Everything that has to survive an update is in /app/data, also the settings that "npm run admin:create" writes.
RUN mkdir -p data .next/cache && chown node:node data .next/cache && ln -s data/.env.local .env.local
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
