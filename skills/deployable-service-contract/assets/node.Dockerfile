# syntax=docker/dockerfile:1
# Node service (pnpm or npm, decided by the lockfile). Expects: "build" script, dist/main.js entry.
# Targets: runtime (default, last) and migrate, which keeps the migration tool and files and runs the "db:migrate" script.
# Build migrate from the same commit (a second entry in .github/release-gate.json with "target": "migrate").
FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS base
WORKDIR /app

FROM base AS build
# Node 25+ no longer ships Corepack, so pnpm is installed at the version in package.json "packageManager".
COPY package.json pnpm-lock.yaml* package-lock.json* pnpm-workspace.yaml* .npmrc* ./
RUN set -eu; \
  if [ -f pnpm-lock.yaml ]; then \
    pm="$(node -p "(require('./package.json').packageManager || '').split('+')[0]")"; \
    case "$pm" in pnpm@*) ;; *) echo "package.json needs packageManager: pnpm@<exact version>" >&2; exit 1 ;; esac; \
    npm install --global "$pm"; pnpm install --frozen-lockfile; \
  elif [ -f package-lock.json ]; then npm ci; \
  else echo "no lockfile" >&2; exit 1; fi
COPY . .
RUN set -eu; if [ -f pnpm-lock.yaml ]; then pnpm run build; else npm run build; fi

# One-off job, not a service: no port and no health check. Needs DATABASE_DIRECT_URL at run time.
FROM base AS migrate
ENV NODE_ENV=production
COPY --from=build --chown=root:root /app ./
USER 1000:1000
CMD ["npm", "run", "db:migrate"]

FROM build AS prune
RUN set -eu; \
  if [ -f pnpm-lock.yaml ]; then CI=true pnpm install --prod --frozen-lockfile --ignore-scripts; \
  else npm prune --omit=dev; fi; mkdir -p node_modules

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001
COPY --from=build --chown=root:root /app/package.json ./
COPY --from=prune --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /app/dist ./dist
USER 1000:1000
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
