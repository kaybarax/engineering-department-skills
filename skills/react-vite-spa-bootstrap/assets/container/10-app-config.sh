#!/bin/sh
# Runs before NGINX renders its templates. Writes the settings the browser may see.
set -eu
: "${APP_ENV:?APP_ENV is required}"
: "${API_BASE_URL:?API_BASE_URL is required}"

case "$APP_ENV" in
  local | test) scheme='https?' ;;
  staging | production) scheme='https' ;; # cookies are Secure there
  *) echo "APP_ENV must be local, test, staging or production" >&2; exit 1 ;;
esac
# An origin as browsers write it: lower case, no path, no default port. The character set also keeps the value safe
# inside JSON and the CSP header.
if [ "$(printf '%s' "$API_BASE_URL" | wc -l)" -ne 0 ] ||
  ! printf '%s' "$API_BASE_URL" | grep -Eq "^${scheme}://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[1-9][0-9]{0,4})?\$" ||
  printf '%s' "$API_BASE_URL" | grep -Eq '^(http:.*:80|https:.*:443)$'; then
  echo "API_BASE_URL must be an origin such as https://api.example.com (https outside local and test, no path, no default port)" >&2
  exit 1
fi

mkdir -p /tmp/conf.d /tmp/app-config
printf '{"appEnv":"%s","apiBaseUrl":"%s"}\n' "$APP_ENV" "$API_BASE_URL" >/tmp/app-config/app-config.json
