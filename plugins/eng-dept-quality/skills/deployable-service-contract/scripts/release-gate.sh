#!/usr/bin/env bash
# The one release gate. Run by .github/workflows/release-gate.yml; every rule fails closed.
#   release-gate.sh                                   reads GATE_* and GITHUB_* (see release-gate.yml), writes GITHUB_OUTPUT
#   release-gate.sh verify-image <repo@sha256:...> <commit>   only the attestation check, for an operator
# Needs: bash, jq, gh with GH_TOKEN, GITHUB_REPOSITORY. Settings: .github/release-gate.json (GATE_CONFIG overrides the path).
set -euo pipefail
stop() {
  echo "::error::$1" >&2
  exit 1
}
config=${GATE_CONFIG:-.github/release-gate.json}
: "${GITHUB_REPOSITORY:?}"
if ! jq -e 'type == "object"' "$config" >/dev/null 2>&1; then stop "cannot read $config"; fi
setting() { jq -er "$1 // empty" "$config" || stop "$config has no $1"; }
api() { gh api "repos/${GITHUB_REPOSITORY}$1"; }

ci_workflow=$(setting .ci.workflow)
ci_check=$(setting .ci.check)
build_workflow=$(setting .build.workflow)
registry=$(jq -r '.build.registry // ""' "$config")
registry=${registry:-ghcr.io/${GITHUB_REPOSITORY%%/*}}
registry=$(printf '%s' "${registry%/}" | tr '[:upper:]' '[:lower:]')
[[ "$ci_workflow" =~ ^[A-Za-z0-9_.-]+\.ya?ml$ ]] || stop "ci.workflow must be a file name"
[[ "$build_workflow" =~ ^[A-Za-z0-9_.-]+\.ya?ml$ ]] || stop "build.workflow must be a file name"
default=$(api "" | jq -er .default_branch) || stop "cannot read the default branch"

is_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }
is_digest() { [[ "$1" =~ ^sha256:[0-9a-f]{64}$ ]]; }

# The certificate, which the build cannot forge, names repository, workflow, branch and commit. Tags are not consulted.
verify_image() {
  local ref=$1 commit=$2 found
  found=$(gh attestation verify "oci://${ref}" --repo "$GITHUB_REPOSITORY" \
    --signer-workflow "${GITHUB_REPOSITORY}/.github/workflows/${build_workflow}" \
    --source-ref "refs/heads/${default}" --source-digest "$commit" --deny-self-hosted-runners --format json) ||
    stop "${ref} has no valid attestation from ${build_workflow} for ${commit} on ${default}"
  jq -e --arg name "${ref%@*}" --arg digest "${ref##*:}" \
    'any(.[].verificationResult.statement.subject[]?; .name == $name and .digest.sha256 == $digest)' <<<"$found" >/dev/null ||
    stop "the attestation is not about ${ref}"
}

if [[ "${1:-}" == verify-image ]]; then
  if ! { [[ "${2:-}" == *@* ]] && is_digest "${2##*@}" && is_sha "${3:-}"; }; then
    stop "usage: $0 verify-image <repo@sha256:...> <commit>"
  fi
  verify_image "$2" "$3"
  echo "OK: $2 was built from $3"
  exit 0
fi
(($# == 0)) || stop "unknown argument $1"

# Latest run of the CI workflow for the commit, and inside it the check itself. A check with the same name in another
# workflow does not count. Only a push waits for a run that has not finished.
require_green() {
  local commit=$1 events=$2 deadline run id state jobs
  deadline=$((SECONDS + ${GATE_WAIT:-$([[ "$GITHUB_EVENT_NAME" == push ]] && echo 2400 || echo 60)}))
  while :; do
    run=$(api "/actions/workflows/${ci_workflow}/runs?head_sha=${commit}&per_page=100" | jq -ec --arg repo "$GITHUB_REPOSITORY" \
      --argjson events "$events" --arg sha "$commit" \
      '[.workflow_runs[] | select(.head_sha == $sha and .head_repository.full_name == $repo and (.event as $e | $events | index($e)))]
       | max_by(.run_number) // {}') || stop "cannot read the runs of ${ci_workflow}"
    id=$(jq -r '.id // ""' <<<"$run")
    state=$(jq -r 'if .id == null then "missing" elif .status != "completed" then "unfinished" else .conclusion end' <<<"$run")
    case "$state" in
      success) break ;;
      missing | unfinished) ((SECONDS < deadline)) || stop "no successful ${ci_workflow} run for ${commit} (${state})" ;;
      *) stop "${ci_workflow} run ${id} for ${commit} is ${state}" ;;
    esac
    sleep "${GATE_POLL:-15}"
  done
  jobs=$(api "/actions/runs/${id}/jobs?filter=latest&per_page=100") || stop "cannot read the jobs of run ${id}"
  jq -e --arg check "$ci_check" '[.jobs[] | select(.name == $check)] | length > 0 and all(.[]; .conclusion == "success")' <<<"$jobs" >/dev/null ||
    stop "check '${ci_check}' did not succeed in ${ci_workflow} run ${id}"
}

# Exactly the default branch may use the environment. "Protected branches" is not accepted: with rulesets only, or with no
# classic protection at all, it lets every branch deploy.
require_protected() {
  local name=$1 reviewers=$2 env policies
  env=$(api "/environments/${name}") || stop "environment ${name} does not exist or cannot be read"
  jq -e '.deployment_branch_policy.custom_branch_policies == true' <<<"$env" >/dev/null ||
    stop "environment ${name} must be limited to selected branches (${default} only)"
  policies=$(api "/environments/${name}/deployment-branch-policies?per_page=100") || stop "cannot read the branch rules of ${name}"
  jq -e --arg b "$default" '.branch_policies | length > 0 and all(.[]; .name == $b and (.type // "branch") == "branch")' <<<"$policies" >/dev/null ||
    stop "environment ${name} must allow ${default} and nothing else"
  if [[ "$reviewers" == true ]]; then
    jq -e 'any(.protection_rules[]?; .type == "required_reviewers" and (.reviewers | length > 0))' <<<"$env" >/dev/null ||
      stop "environment ${name} has no required reviewers. They need a public repository (any plan) or GitHub Enterprise (private, internal); on another plan a person deploys by hand"
    jq -e 'any(.protection_rules[]?; .type == "required_reviewers" and .prevent_self_review == true)' <<<"$env" >/dev/null ||
      echo "::warning::environment ${name} allows reviewers to approve their own run"
  fi
}

[[ "${GITHUB_REF:-}" == "refs/heads/${default}" ]] || stop "run this from ${default}, not ${GITHUB_REF:-nothing}"
is_sha "${GITHUB_SHA:-}" || stop "GITHUB_SHA is not set"
commit=${GATE_COMMIT:-$GITHUB_SHA}
is_sha "$commit" || stop "commit must be a full 40-character SHA"
service="" image="" services="" on_default=true
environment=${GATE_ENVIRONMENT:-}

services_json() {
  jq -ec --arg registry "$registry" --arg only "$1" '.services // {} | to_entries | map(select($only == "" or .key == $only))
    | map(if (.key | test("^[a-z0-9][a-z0-9._-]*$")) then . else error("bad service name") end)
    | map({service: .key, context: (.value.context // "."), dockerfile: (.value.dockerfile // ((.value.context // ".") + "/Dockerfile")),
        platforms: (.value.platforms // "linux/amd64"), target: (.value.target // ""), image: ($registry + "/" + .key)})
    | if length > 0 then . else error("no service") end' "$config" || stop "no valid service '$1' under services in $config"
}

case "${GATE_MODE:-deploy}" in
  build)
    case "$GITHUB_EVENT_NAME" in push | workflow_dispatch) ;; *) stop "images are not built on ${GITHUB_EVENT_NAME}" ;; esac
    # The attestation names the commit of the run, so only that commit can be built.
    [[ "$commit" == "$GITHUB_SHA" ]] || stop "only the commit of this run can be built; deploy an older commit by its digest"
    services=$(services_json "${GATE_SERVICE:-}")
    require_green "$commit" '["push","merge_group","workflow_dispatch"]'
    environment=""
    ;;
  deploy)
    [[ "$environment" =~ ^[A-Za-z0-9_.-]+$ ]] || stop "environment is missing or has an invalid name"
    rule=$(jq -ec --arg e "$environment" '.environments[$e] // {} | {reviewers: (.reviewers != false), unmerged: (.unmerged == true), events: (.events // ["workflow_dispatch"])}' "$config") ||
      stop "bad rule for ${environment} in $config"
    jq -e --arg e "$GITHUB_EVENT_NAME" '.events | index($e)' <<<"$rule" >/dev/null || stop "${environment} does not accept ${GITHUB_EVENT_NAME}"
    reviewers=$(jq -r .reviewers <<<"$rule")
    if [[ "$environment" =~ [Pp][Rr][Oo][Dd]|[Rr][Ee][Ll][Ee][Aa][Ss][Ee] ]] && ! jq -e '.reviewers and (.unmerged | not)' <<<"$rule" >/dev/null; then
      stop "${environment} may not be configured without reviewers or for unmerged commits"
    fi
    relation=$(api "/compare/${default}...${commit}" | jq -er .status) || stop "cannot compare ${commit} with ${default}"
    events='["push","merge_group","workflow_dispatch"]'
    case "$relation" in
      identical | behind) ;;
      *)
        on_default=false
        [[ "$(jq -r .unmerged <<<"$rule")" == true ]] || stop "${commit} is not on ${default}"
        # Code nobody merged: allowed only where a person approves the run.
        reviewers=true
        events='["push","merge_group","workflow_dispatch","pull_request"]'
        ;;
    esac
    require_protected "$environment" "$reviewers"
    require_green "$commit" "$events"
    if [[ "${GATE_IMAGE:-false}" == true ]]; then
      is_digest "${GATE_DIGEST:-}" || stop "image_digest must be sha256:<64 hex>"
      list=$(services_json "${GATE_SERVICE:-}")
      [[ "$(jq length <<<"$list")" == 1 ]] || stop "several services are configured; name one"
      service=$(jq -r '.[0].service' <<<"$list")
      image="$(jq -r '.[0].image' <<<"$list")@${GATE_DIGEST}"
      verify_image "$image" "$commit"
    elif [[ -n "${GATE_DIGEST:-}" ]]; then
      stop "image_digest given but the caller does not deploy an image"
    fi
    ;;
  *) stop "unknown mode ${GATE_MODE}" ;;
esac

{
  echo "environment=${environment}"
  echo "commit=${commit}"
  echo "service=${service}"
  echo "image=${image}"
  echo "services=${services}"
  echo "on_default_branch=${on_default}"
} >>"${GITHUB_OUTPUT:-/dev/stdout}"
echo "Gate passed: \`${commit}\` ${environment:+to **${environment}**} ${image}" >>"${GITHUB_STEP_SUMMARY:-/dev/stdout}"
