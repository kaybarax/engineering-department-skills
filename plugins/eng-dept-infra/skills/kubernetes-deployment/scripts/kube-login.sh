#!/usr/bin/env bash
# Short-lived cluster login from GitHub Actions, no stored kubeconfig. Copy to scripts/kube-login.sh.
#   kube-login.sh             writes KUBECONFIG with one context (KUBE_CONTEXT); appends KUBECONFIG to GITHUB_ENV
#   kube-login.sh credential  kubectl calls this for a fresh token (GitHub's tokens last minutes, a rollout may last longer)
# For a cluster whose API server trusts GitHub's OIDC issuer (structured authentication) with audience KUBE_AUDIENCE.
# Managed clusters that only accept their cloud's login: replace this step with the cloud's OIDC login action.
set -euo pipefail
if [[ "${1:-}" == credential ]]; then
  token=$(curl -fsS -m 20 -H "Authorization: bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN:?needs id-token: write}" \
    "${ACTIONS_ID_TOKEN_REQUEST_URL:?}&audience=${KUBE_AUDIENCE:?}" | jq -er .value)
  claims=$(cut -d. -f2 <<<"$token" | tr '_-' '/+')
  while ((${#claims} % 4)); do claims+="="; done
  jq -n --arg t "$token" --argjson exp "$(base64 -d <<<"$claims" | jq -er '.exp - 30')" \
    '{apiVersion: "client.authentication.k8s.io/v1", kind: "ExecCredential", status: {token: $t, expirationTimestamp: ($exp | todate)}}'
  exit 0
fi
: "${KUBE_SERVER:?}" "${KUBE_CA_DATA:?base64 CA of the API server}" "${KUBE_CONTEXT:?}" "${KUBE_AUDIENCE:?}"
[[ "$KUBE_SERVER" == https://* ]] || { echo "KUBE_SERVER must be https" >&2; exit 2; }
config=${KUBECONFIG:-${RUNNER_TEMP:?}/kubeconfig}
umask 077
jq -n --arg server "$KUBE_SERVER" --arg ca "$KUBE_CA_DATA" --arg ctx "$KUBE_CONTEXT" --arg cmd "$(cd "$(dirname "$0")" && pwd)/$(basename "$0")" '{
  apiVersion: "v1", kind: "Config", "current-context": "",
  clusters: [{name: $ctx, cluster: {server: $server, "certificate-authority-data": $ca}}],
  contexts: [{name: $ctx, context: {cluster: $ctx, user: "github"}}],
  users: [{name: "github", user: {exec: {apiVersion: "client.authentication.k8s.io/v1", command: "bash", args: [$cmd, "credential"], interactiveMode: "Never"}}}]
}' >"$config"
[[ -z "${GITHUB_ENV:-}" ]] || echo "KUBECONFIG=${config}" >>"$GITHUB_ENV"
