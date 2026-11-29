#!/bin/sh
# Runs before NGINX renders its templates. Checks every value that is rendered into them, and writes the settings the
# browser may see. A new variable in NGINX_ENVSUBST_FILTER needs its check here: NGINX would execute what it contains.
set -eu
: "${PORT:?PORT is required}"
: "${APP_ENV:?APP_ENV is required}"
: "${API_BASE_URL:?API_BASE_URL is required}"

is_port() { # digits only (a line break is none), no leading zero, 1 to 65535
  case "$1" in '' | 0* | *[!0-9]* | ??????*) return 1 ;; esac
  [ "$1" -le 65535 ]
}
if ! is_port "$PORT"; then
  echo "PORT must be a number from 1 to 65535" >&2
  exit 1
fi
case "$APP_ENV" in
  local | test) scheme='https?' ;;
  staging | production) scheme='https' ;; # cookies are Secure there
  *) echo "APP_ENV must be local, test, staging or production" >&2; exit 1 ;;
esac
# An origin as browsers write it: lower case, no path, no default port. The character set also keeps the value safe
# inside JSON and the CSP header.
label='[a-z0-9]([a-z0-9-]*[a-z0-9])?'
if [ "$(printf '%s' "$API_BASE_URL" | wc -l)" -ne 0 ] ||
  ! printf '%s' "$API_BASE_URL" | grep -Eq "^${scheme}://${label}(\.${label})*(:[0-9]+)?\$" ||
  printf '%s' "$API_BASE_URL" | grep -Eq '^(http:.*:80|https:.*:443)$' ||
  { api_port="${API_BASE_URL#*://}"; case "$api_port" in *:*) ! is_port "${api_port##*:}" ;; *) false ;; esac; }; then
  echo "API_BASE_URL must be an origin such as https://api.example.com (https outside local and test, no path, no default port)" >&2
  exit 1
fi

mkdir -p /tmp/conf.d /tmp/app-config
printf '{"appEnv":"%s","apiBaseUrl":"%s"}\n' "$APP_ENV" "$API_BASE_URL" >/tmp/app-config/app-config.json
