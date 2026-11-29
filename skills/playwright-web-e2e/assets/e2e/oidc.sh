#!/usr/bin/env bash
# Throwaway local OpenID Connect provider (Keycloak) with one seeded user, for end-to-end tests. Needs Docker, curl, Node.
#   oidc.sh run -- <command...>   start, seed, then run the command with AUTH_* set (playwright.config.ts does this)
#   oidc.sh up | env | down       start and seed | print AUTH_* lines | remove the container
# Reads: APP_ENV (must be local or test), E2E_TEST_USER_EMAIL, E2E_TEST_USER_PASSWORD, PORT or PUBLIC_BASE_URL (the app),
#        AUTH_REDIRECT_URI (only when the auth module answers on another origin than the app, such as a gateway).
# Optional: E2E_OIDC_PORT (3018), E2E_OIDC_NAME, E2E_OIDC_AUDIENCE (api), E2E_OIDC_ROLES (reader), E2E_OIDC_TENANT (t1).
set -euo pipefail
case "${APP_ENV:-}" in local | test) ;; *) echo "refusing: APP_ENV must be local or test" >&2; exit 78 ;; esac
image=quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3
port="${E2E_OIDC_PORT:-3018}"
app="${PUBLIC_BASE_URL:-http://127.0.0.1:${PORT:-3000}}"
redirect="${AUTH_REDIRECT_URI:-${app}/api/v1/auth/callback}"
name="${E2E_OIDC_NAME:-e2e-oidc-${port}}"
issuer="http://127.0.0.1:${port}/realms/app"
audience="${E2E_OIDC_AUDIENCE:-api}" roles="${E2E_OIDC_ROLES:-reader}" tenant="${E2E_OIDC_TENANT:-t1}"
secret=local-test-only # this container only, reachable from this machine only
# An allowlist of the whole address, then the parsed host: "http://127.0.0.1:1@evil.example" and "http://localhost.evil" start like a
# loopback address, and Keycloak reads "*" in a redirect address as a wildcard.
loopback='^http://(127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?$'
for url in "${app}" "${redirect}"; do
  if [[ ! "${url}" =~ ${loopback} ]] || ! URL_TO_CHECK="${url}" node -e 'process.exit(["127.0.0.1", "localhost", "[::1]"].includes(new URL(process.env.URL_TO_CHECK).hostname) ? 0 : 1)' 2>/dev/null; then
    echo "refusing: PUBLIC_BASE_URL and AUTH_REDIRECT_URI must be plain http addresses on this machine (127.0.0.1, localhost or [::1])" >&2
    exit 78
  fi
done
# A command that fails inside $(...) as an argument is not seen by errexit, so every value is assigned first.
# shellcheck disable=SC2016 # JavaScript, not shell
realm="$(APP="${app}" REDIRECT="${redirect}" AUDIENCE="${audience}" ROLES="${roles}" TENANT="${tenant}" SECRET="${secret}" node -e '
  const { APP, REDIRECT, AUDIENCE, ROLES, TENANT, SECRET } = process.env;
  const mapper = (name, protocolMapper, config) => ({ name, protocol: "openid-connect", protocolMapper, config: { "access.token.claim": "true", "id.token.claim": "false", "jsonType.label": "String", ...config } });
  console.log(JSON.stringify({
    realm: "app", enabled: true, sslRequired: "none", accessTokenLifespan: 300, revokeRefreshToken: true, refreshTokenMaxReuse: 0,
    roles: { realm: ROLES.split(",").map((name) => ({ name })) },
    clients: [{
      clientId: "web", secret: SECRET, enabled: true, protocol: "openid-connect", standardFlowEnabled: true, directAccessGrantsEnabled: false, implicitFlowEnabled: false, fullScopeAllowed: true,
      redirectUris: [REDIRECT],
      attributes: { "pkce.code.challenge.method": "S256", "post.logout.redirect.uris": `${APP}/` },
      protocolMappers: [
        mapper("api audience", "oidc-audience-mapper", { "included.custom.audience": AUDIENCE }),
        mapper("tenant", "oidc-hardcoded-claim-mapper", { "claim.name": "tenant_id", "claim.value": TENANT }),
        mapper("roles", "oidc-usermodel-realm-role-mapper", { "claim.name": "roles", multivalued: "true" }),
      ],
    }],
  }));
')"
version="$(printf '%s' "${image}${port}${realm}" | node -e 'console.log(require("node:crypto").createHash("sha256").update(require("node:fs").readFileSync(0)).digest("hex").slice(0, 16))')"

label() { docker inspect -f '{{index .Config.Labels "e2e-oidc"}}' "${name}" 2>/dev/null || :; }
exists() { docker inspect "${name}" >/dev/null 2>&1; }
remove() {
  exists || return 0
  [[ -n "$(label)" ]] || { echo "refusing: container ${name} was not created by this script; set E2E_OIDC_NAME" >&2; exit 78; }
  docker rm -f "${name}" >/dev/null
}

up() {
  : "${E2E_TEST_USER_EMAIL:?set it (playwright.config.ts generates one)}" "${E2E_TEST_USER_PASSWORD:?set it (playwright.config.ts generates one)}"
  if [[ "$(label)" != "${version}" || "$(docker inspect -f '{{.State.Running}}' "${name}" 2>/dev/null)" != true ]]; then
    remove
    local admin dir
    admin="$(node -p 'require("node:crypto").randomBytes(24).toString("base64url")')"
    dir="$(mktemp -d)"
    mkdir "${dir}/import"
    printf '%s' "${realm}" >"${dir}/import/app-realm.json"
    chmod -R a+rX "${dir}"
    KC_BOOTSTRAP_ADMIN_PASSWORD="${admin}" docker create --name "${name}" --label "e2e-oidc=${version}" -p "127.0.0.1:${port}:8080" \
      -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD "${image}" start-dev --import-realm >/dev/null
    docker cp -q "${dir}/import" "${name}:/opt/keycloak/data/import" # no bind mount: Docker may run in a virtual machine
    rm -rf "${dir}"
    docker start "${name}" >/dev/null
  fi
  local ready=0
  for _ in $(seq 1 120); do
    if curl -fs -m 2 -o /dev/null "${issuer}/.well-known/openid-configuration"; then ready=1; break; fi
    [[ "$(docker inspect -f '{{.State.Running}}' "${name}")" == true ]] || break
    sleep 1
  done
  ((ready == 1)) || { docker logs --tail 30 "${name}" >&2; echo "identity provider did not start" >&2; exit 1; }
  docker exec -i -e E2E_TEST_USER_EMAIL -e E2E_TEST_USER_PASSWORD -e ROLES="${roles}" "${name}" bash -s >/dev/null <<'SH'
set -euo pipefail
kc() { /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/kcadm.config; }
# Passwords through the environment: a command line can be read in the process list.
KC_CLI_PASSWORD="$KC_BOOTSTRAP_ADMIN_PASSWORD" kc config credentials --server http://127.0.0.1:8080 --realm master --user admin 2>/dev/null
user="$E2E_TEST_USER_EMAIL"
if [[ "$(kc get users -r app -q "username=$user" -q exact=true --fields id)" != *'"id"'* ]]; then
  kc create users -r app -s "username=$user" -s "email=$user" -s emailVerified=true -s firstName=E2E -s lastName=Test -s enabled=true
fi
KC_CLI_PASSWORD="$E2E_TEST_USER_PASSWORD" kc set-password -r app --username "$user"
IFS=, read -ra names <<<"$ROLES"
for role in "${names[@]}"; do kc add-roles -r app --uusername "$user" --rolename "$role"; done
SH
}

values=(
  "AUTH_ISSUER=${issuer}" "AUTH_AUDIENCE=${audience}" "AUTH_JWKS_URL=${issuer}/protocol/openid-connect/certs"
  "AUTH_CLIENT_ID=web" "AUTH_CLIENT_SECRET=${secret}" "PUBLIC_BASE_URL=${app}" "AUTH_REDIRECT_URI=${redirect}"
)
case "${1:-}" in
  up) up ;;
  env) printf '%s\n' "${values[@]}" ;;
  down) remove ;;
  run)
    [[ "${2:-}" == -- && $# -gt 2 ]] || { echo "usage: oidc.sh run -- <command...>" >&2; exit 2; }
    up
    session_key="${AUTH_SESSION_KEY:-$(node -p 'require("node:crypto").randomBytes(32).toString("base64url")')}"
    exec env -u AUTH_CLIENT_SECRET_FILE "${values[@]}" AUTH_SESSION_KEY="${session_key}" "${@:3}"
    ;;
  *) sed -n '2,7p' "$0" >&2; exit 2 ;;
esac
