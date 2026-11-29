# syntax=docker/dockerfile:1
# Bun service. Expects: bun.lock, src/index.ts entry.
FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643 AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM base AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3002
COPY --from=deps --chown=root:root /app/node_modules* ./node_modules/
COPY --chown=root:root package.json tsconfig.json* ./
COPY --chown=root:root src ./src
USER 1000:1000
EXPOSE 3002
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["bun", "src/index.ts"]
