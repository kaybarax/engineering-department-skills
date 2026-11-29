# syntax=docker/dockerfile:1
# React single-page app on unprivileged NGINX. Runtime settings come from env variables, not from the bundle.
# Expects a "build" script that writes dist/ (Vite default). React Router framework mode: --build-arg OUT_DIR=build/client
# The Node version the project pins (.node-version). Change tag and digest together.
FROM node:26.13.1-trixie-slim@sha256:abe7e5a82b61a8ef67b315b85497c9e65173387ccf2f4a029248184b8e020be5 AS build
ARG OUT_DIR=dist
WORKDIR /app
COPY package.json pnpm-lock.yaml* package-lock.json* pnpm-workspace.yaml* .npmrc* ./
RUN set -eu; \
  if [ -f pnpm-lock.yaml ]; then \
    pm="$(node -p "(require('./package.json').packageManager || '').split('+')[0]")"; \
    case "$pm" in pnpm@*) ;; *) echo "package.json needs packageManager: pnpm@<exact version>" >&2; exit 1 ;; esac; \
    npm install --global "$pm"; pnpm install --frozen-lockfile; \
  elif [ -f package-lock.json ]; then npm ci; \
  else echo "no lockfile" >&2; exit 1; fi
COPY . .
# public/app-config.json holds local defaults only. It must not reach an image.
RUN set -eu; if [ -f pnpm-lock.yaml ]; then pnpm run build; else npm run build; fi; \
  mv "$OUT_DIR" /out; rm -f /out/app-config.json; \
  node container/csp-hashes.mjs /out >/csp-hashes.conf

FROM nginxinc/nginx-unprivileged:1.30.6-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03 AS runtime
ENV PORT=5173 NGINX_ENVSUBST_OUTPUT_DIR=/tmp/conf.d NGINX_ENVSUBST_FILTER=^(PORT|API_BASE_URL)$
COPY container/nginx.conf /etc/nginx/nginx.conf
COPY container/app.conf.template /etc/nginx/templates/app.conf.template
COPY --from=build /csp-hashes.conf /etc/nginx/csp-hashes.conf
# Must be executable in Git (git update-index --chmod=+x), otherwise the entrypoint skips it and readiness fails.
COPY container/10-app-config.sh /docker-entrypoint.d/10-app-config.sh
COPY --from=build --chown=root:root /out /srv/app
USER 101:101
EXPOSE 5173
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD ["sh", "-c", "wget -q -O /dev/null http://127.0.0.1:${PORT}/health/ready"]
