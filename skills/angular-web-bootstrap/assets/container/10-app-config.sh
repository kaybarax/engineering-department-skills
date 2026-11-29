#!/bin/sh
# Runs before NGINX renders its templates. Writes the settings the browser may see.
set -eu
: "${APP_ENV:?APP_ENV is required}"
: "${API_BASE_URL:?API_BASE_URL is required}"

case "$APP_ENV" in
  local | test | staging | production) ;;
  *) echo "APP_ENV must be local, test, staging or production" >&2; exit 1 ;;
esac
# An origin only. The character set also keeps the value safe inside JSON and the CSP header.
if [ "$(printf '%s' "$API_BASE_URL" | wc -l)" -ne 0 ] ||
  ! printf '%s' "$API_BASE_URL" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?$'; then
  echo "API_BASE_URL must be an http(s) origin without a path" >&2
  exit 1
fi

mkdir -p /tmp/conf.d /tmp/app-config
printf '{"appEnv":"%s","apiBaseUrl":"%s"}\n' "$APP_ENV" "$API_BASE_URL" >/tmp/app-config/app-config.json
