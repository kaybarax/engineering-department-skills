# syntax=docker/dockerfile:1
# Same conventions as deployable-service-contract node.Dockerfile, for `output: 'standalone'`.
FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS base
WORKDIR /app

FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml* package-lock.json* pnpm-workspace.yaml* .npmrc* ./
RUN set -eu; \
  if [ -f pnpm-lock.yaml ]; then \
    pm="$(node -p "(require('./package.json').packageManager || '').split('+')[0]")"; \
    case "$pm" in pnpm@*) ;; *) echo "package.json needs packageManager: pnpm@<exact version>" >&2; exit 1 ;; esac; \
    npm install --global "$pm"; pnpm install --frozen-lockfile; \
  elif [ -f package-lock.json ]; then npm ci; \
  else echo "no lockfile" >&2; exit 1; fi
COPY . .
RUN if [ -f pnpm-lock.yaml ]; then pnpm run build; else npm run build; fi; mkdir -p public

FROM base AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=root:root /app/.next/standalone ./
COPY --from=build --chown=root:root /app/.next/static ./.next/static
COPY --from=build --chown=root:root /app/public ./public
# Image optimization and incremental regeneration write here. Mount a tmpfs when the root filesystem is read-only.
RUN mkdir -p .next/cache && chown 1000:1000 .next/cache
USER 1000:1000
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
