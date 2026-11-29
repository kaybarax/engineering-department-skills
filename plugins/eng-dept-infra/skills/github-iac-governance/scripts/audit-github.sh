#!/usr/bin/env bash
# Read-only governance check with the GitHub CLI. Non-zero when a protection or a required secret name is missing.
#   audit-github.sh <owner/repo> [branch] [env:SECRET_NAME ...]     PR_ENVIRONMENTS="infra-plan" may be used by pull requests. e.g. audit-github.sh org/svc main production:DATABASE_URL
set -euo pipefail
(($# > 0)) || { echo "usage: $0 <owner/repo> [branch] [env:SECRET_NAME ...]" >&2; exit 2; }
repo=$1 branch=${2:-main}
if (($# > 2)); then shift 2; secrets=("$@"); else secrets=(); fi
failed=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; failed=1; }
gh api "repos/${repo}" --jq '"repo \(.full_name) visibility=\(.visibility) admin=\(.permissions.admin)"' || { echo "cannot read ${repo}" >&2; exit 2; }

# Rules from every active ruleset (repository and organization) that apply to this branch.
rules=$(gh api "repos/${repo}/rules/branches/${branch}" --jq '[.[].type] | unique | join(" ")' 2>/dev/null || echo "")
# Classic protection answers 404 when only rulesets are used, so a 404 here is not a finding by itself.
classic=$(gh api "repos/${repo}/branches/${branch}/protection" --jq \
  '[(if .required_pull_request_reviews then "pull_request" else empty end), (if .required_status_checks then "required_status_checks" else empty end), (if .allow_force_pushes.enabled == false then "non_fast_forward" else empty end), (if .allow_deletions.enabled == false then "deletion" else empty end)] | join(" ")' 2>/dev/null || echo "")
echo "ruleset rules: ${rules:-none}"
for rule in pull_request required_status_checks non_fast_forward deletion; do
  if [[ " ${rules} ${classic} " == *" ${rule} "* ]]; then pass "$rule"; else fail "$rule is not enforced on $branch"; fi
done

# Details the rule names do not show. Classic protection is read as well; either may provide them.
detail=$(gh api "repos/${repo}/rules/branches/${branch}" 2>/dev/null || echo '[]')
old=$(gh api "repos/${repo}/branches/${branch}/protection" 2>/dev/null || echo '{}')
if jq -e 'any(.[]; .type == "pull_request" and .parameters.require_code_owner_review == true)' <<<"$detail" >/dev/null ||
  jq -e '.required_pull_request_reviews.require_code_owner_reviews == true' <<<"$old" >/dev/null; then
  pass "code owner review"
else
  fail "code owner review is not required on $branch"
fi
if jq -e '[.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[] | select(.integration_id == null)] | length == 0' <<<"$detail" >/dev/null &&
  jq -e '[.required_status_checks.checks[]? | select(.app_id == null or .app_id == -1)] | length == 0' <<<"$old" >/dev/null; then
  pass "required checks are bound to an app"
else
  fail "a required check can be reported by any app (no integration_id)"
fi
owners=""
for f in .github/CODEOWNERS CODEOWNERS docs/CODEOWNERS; do
  if gh api "repos/${repo}/contents/${f}?ref=${branch}" >/dev/null 2>&1; then owners=$f; break; fi
done
if [[ -z "$owners" ]]; then fail "no CODEOWNERS file"
elif [[ "$(gh api "repos/${repo}/codeowners/errors?ref=${branch}" 2>/dev/null | jq '.errors | length' 2>/dev/null || true)" == 0 ]]; then pass "$owners has no errors"
else fail "$owners has errors or cannot be checked"; fi

# Every environment is limited to the one branch; environments for production and releases also have reviewers.
if ! list=$(gh api "repos/${repo}/environments?per_page=100" 2>/dev/null); then
  fail "cannot read environments"
else
  jq -e 'any(.environments[]?; .name | test("prod"; "i"))' <<<"$list" >/dev/null || fail "no production environment: GitHub would create one without protection at the first deploy"
  while IFS=$'\t' read -r name reviewers custom; do
    [[ -n "$name" ]] || continue
    rules=$(gh api "repos/${repo}/environments/${name}/deployment-branch-policies" 2>/dev/null | jq -r '[.branch_policies[] | "\(.type // "branch"):\(.name)"] | join(" ")' 2>/dev/null || echo unreadable)
    if [[ "$custom" == true && "$rules" == "branch:${branch}" ]]; then pass "environment $name only from $branch"
    elif [[ " ${PR_ENVIRONMENTS:-infra-plan} " == *" $name "* ]]; then echo "NOTE environment $name is open to pull requests; it may hold read-only access only"
    else fail "environment $name is not limited to $branch (rules: ${rules:-none})"; fi
    if [[ "$name" =~ [Pp][Rr][Oo][Dd]|[Rr][Ee][Ll][Ee][Aa][Ss][Ee] ]]; then
      if ((reviewers > 0)); then pass "environment $name has reviewers"; else fail "environment $name has no required reviewers"; fi
    fi
  done < <(jq -r '.environments[]? | [.name, ([.protection_rules[]? | select(.type == "required_reviewers") | .reviewers[]?] | length), (.deployment_branch_policy.custom_branch_policies == true)] | @tsv' <<<"$list")
fi

for item in ${secrets[@]+"${secrets[@]}"}; do
  env=${item%%:*} name=${item#*:}
  if gh secret list --repo "$repo" --env "$env" --json name --jq '.[].name' 2>/dev/null | grep -qx -- "$name"; then
    pass "secret $name exists in $env"
  else
    fail "secret $name missing in $env (a person sets it: gh secret set $name --repo $repo --env $env)"
  fi
done
exit "$failed"
