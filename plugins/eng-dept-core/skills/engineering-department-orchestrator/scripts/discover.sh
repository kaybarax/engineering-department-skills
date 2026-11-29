#!/usr/bin/env bash
# Read-only project discovery. Prints Markdown. Reads no .env values, runs no project code, writes nothing in the project,
# uses no network. Installed agent skills and their backups are left out of the inventory.
# Usage: discover.sh [project-folder]
set -uo pipefail
export GIT_OPTIONAL_LOCKS=0

if [[ ${1-} == --help || $# -gt 1 ]]; then echo "Usage: discover.sh [project-folder]" >&2; exit 2; fi
cd -- "${1:-.}" 2>/dev/null || { echo "cannot open folder: ${1-}" >&2; exit 2; }

files=$(mktemp) || exit 2
empty=$(mktemp -d) || exit 2
trap 'rm -f "$files" "$files.all"; rm -rf "$empty"' EXIT
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  { git ls-files; git ls-files --others --exclude-standard; } | sort -u >"$files"
else
  find . \( -name node_modules -o -name .git -o -name vendor -o -name dist -o -name .venv -o -name target \) -prune -o -type f -print | sed 's#^\./##' | sort >"$files"
fi

# Skill folders hold their own configs, tests and templates; they are not the project.
skill_dirs=$(sed -nE 's#^(\.(agents|claude|github)/skills/[^/]+)/SKILL\.md$#\1/#p' "$files"; echo .engineering-skills-backup/)
cp "$files" "$files.all"
awk 'NR == FNR { d[$0]; next } { split($0, p, "/"); if ((p[1] "/") in d || (p[1] "/" p[2] "/" p[3] "/") in d) next; print }' <(printf '%s\n' "$skill_dirs") "$files.all" >"$files"

section() { printf '\n## %s\n' "$1"; }
# list <regex>: matching paths, at most 40
list() {
  local n
  n=$(grep -cE -- "$1" "$files")
  if ((n == 0)); then echo "- none found"; return; fi
  grep -E -- "$1" "$files" | head -n 40 | sed 's/^/- /'
  if ((n > 40)); then echo "- ... $((n - 40)) more"; fi
}
# Version managers (Corepack, mise, asdf, rustup, uv) may download what a project pins. So: an empty folder, outside the project,
# and their download switches off. pnpm and npm are only located: asking a Corepack shim for its version can fetch one.
tool() {
  command -v "$1" >/dev/null 2>&1 || return 0
  local out
  out=$(cd "$empty" && env COREPACK_ENABLE_NETWORK=0 COREPACK_ENABLE_PROJECT_SPEC=0 COREPACK_DEFAULT_TO_LATEST=0 \
    GOTOOLCHAIN=local RUSTUP_AUTO_INSTALL=0 UV_PYTHON_DOWNLOADS=never UV_OFFLINE=1 MISE_OFFLINE=1 CHECKPOINT_DISABLE=1 \
    npm_config_update_notifier=false "$@" </dev/null 2>&1 | head -n 1)
  printf -- '- %s: %s\n' "$1" "$out"
}
located() { if command -v "$1" >/dev/null 2>&1; then printf -- '- %s: installed (version not asked; may be a Corepack shim)\n' "$1"; fi; }

echo "# Discovery: $(basename "$PWD")"
echo "Files seen: $(wc -l <"$files" | tr -d ' ') (installed skill files left out: $(($(wc -l <"$files.all") - $(wc -l <"$files"))))"
section "Git"
if git rev-parse --verify --quiet HEAD >/dev/null 2>&1; then
  echo "- branch: $(git branch --show-current)"
  echo "- last commit: $(git log -1 --format='%h %cs')"
  echo "- commits: $(git rev-list --count HEAD)"
  echo "- uncommitted files: $(git status --porcelain | wc -l | tr -d ' ')"
else
  echo "- no commits or not a repository"
fi
section "Instructions and manifest"
list '(^|/)(AGENTS|CLAUDE|GEMINI|CONTRIBUTING)\.md$|copilot-instructions\.md$|^engineering-manifest\.json$'
section "Package manifests and lockfiles"
list '(^|/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|turbo\.json|nx\.json|pyproject\.toml|uv\.lock|poetry\.lock|requirements[^/]*\.txt|go\.mod|go\.work|Cargo\.(toml|lock)|pubspec\.(yaml|lock)|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|Anchor\.toml|foundry\.toml)$'
section "Toolchain pins"
list '(^|/)(\.nvmrc|\.node-version|\.tool-versions|\.python-version|mise\.toml|rust-toolchain(\.toml)?|\.terraform-version)$'
section "Root scripts"
if [[ -f package.json ]] && command -v node >/dev/null 2>&1; then
  # shellcheck disable=SC2016  # JavaScript template literals, not shell expansion
  node -e 'try{const p=JSON.parse(require("fs").readFileSync("package.json","utf8"));const s=Object.entries(p.scripts||{});console.log(`- packageManager: ${p.packageManager||"not set"}`);console.log(s.length?s.map(([k,v])=>`- ${k}: \`${v}\``).join("\n"):"- no scripts")}catch(e){console.log("- package.json is not valid JSON: "+e.message)}'
elif [[ -f Makefile ]]; then
  grep -oE '^[A-Za-z0-9_.-]+:' Makefile | sort -u | sed 's/^/- make /; s/:$//'
else
  echo "- none found"
fi
section "Quality, hooks and formatting"
list '(^|/)(eslint\.config\.[cm]?[jt]s|\.eslintrc[^/]*|\.prettierrc[^/]*|biome\.jsonc?|\.editorconfig|tsconfig[^/]*\.json|ruff\.toml|\.golangci\.ya?ml|\.pre-commit-config\.yaml|lefthook\.ya?ml|\.lintstagedrc[^/]*|commitlint\.config\.[cm]?[jt]s)$|^\.husky/[^_]|^scripts/verify'
section "Tests"
echo "- test files: $(grep -cE '\.(test|spec|e2e)\.[A-Za-z]+$|_test\.(go|py|dart)$|(^|/)test_[^/]+\.py$' "$files")"
list '(^|/)(jest|vitest|playwright|cypress|karma)\.config\.[^/]+$|(^|/)(pytest\.ini|conftest\.py)$'
section "CI"
list '^\.github/workflows/|^\.gitlab-ci\.yml$|^\.circleci/|^azure-pipelines\.yml$|^bitbucket-pipelines\.yml$|(^|/)Jenkinsfile$'
section "Containers, infrastructure and edge"
list '(^|/)(Dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|Chart\.yaml|kustomization\.yaml|terragrunt\.hcl|Caddyfile|nginx[^/]*\.conf|railway\.(toml|json)|vercel\.json|wrangler\.(toml|jsonc?)|fly\.toml|eas\.json)$|\.tf$'
section "Data and migrations"
list '(^|/)(migrations?|prisma|drizzle|alembic|supabase)/.+|\.sql$|(^|/)(schema\.prisma|drizzle\.config\.[^/]+|alembic\.ini)$'
section "API contracts"
list '(^|/)(openapi|asyncapi|swagger)[^/]*\.(ya?ml|json)$|\.(proto|graphql)$'
section "Environment files (names only)"
list '(^|/)\.env([^/]*)$'
echo "- variables in .env.example:"
if [[ -f .env.example ]]; then grep -oE '^[A-Z][A-Z0-9_]*=' .env.example | sort -u | sed 's/=$//; s/^/  - /'; else echo "  - file not found"; fi
echo "- tracked env files that may hold real values:"
risky=$(git ls-files 2>/dev/null | grep -E '(^|/)\.env([^/]*)$' | grep -vE '\.(example|sample|template)$')
if [[ -n $risky ]]; then printf '%s\n' "$risky" | sed 's/^/  - REVIEW /'; else echo "  - none"; fi
section "Documentation"
list '^docs/adr/|^docs/runbooks/|^README\.md$|service-catalog\.ya?ml$|(^|/)CODEOWNERS$'
section "Installed tools"
tool node --version; located pnpm; located npm; located yarn; tool bun --version; tool python3 --version; tool uv --version
tool go version; tool docker --version; tool terraform version
exit 0
