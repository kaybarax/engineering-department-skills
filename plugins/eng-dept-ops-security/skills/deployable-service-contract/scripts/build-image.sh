#!/usr/bin/env bash
# Build and push one image, print the immutable reference. Needs docker buildx and a logged-in registry.
#   IMAGE_REGISTRY=ghcr.io/org build-image.sh <service> [--context DIR] [--file DOCKERFILE] [--platforms LIST] [--target STAGE]
# Writes <registry>/<service>@sha256:... to stdout and, in GitHub Actions, to GITHUB_OUTPUT as image and digest.
# The digest comes from this build, never from an existing tag: whoever can push could have put another image there.
set -euo pipefail
usage() { echo "usage: IMAGE_REGISTRY=<registry/org> $0 <service> [--context DIR] [--file DOCKERFILE] [--platforms LIST] [--target STAGE]" >&2; exit 2; }
service=${1:-}
[[ "$service" =~ ^[a-z0-9][a-z0-9._-]*$ ]] || usage
shift
: "${IMAGE_REGISTRY:?set IMAGE_REGISTRY, for example ghcr.io/org}"
context=. file="" target="" platforms=linux/amd64
while (($# > 0)); do
  (($# > 1)) || usage
  case "$1" in
    --context) context=$2 ;;
    --file) file=$2 ;;
    --platforms) platforms=$2 ;;
    --target) target=$2 ;;
    *) usage ;;
  esac
  shift 2
done
file=${file:-$context/Dockerfile}
[[ -f "$file" ]] || { echo "no Dockerfile at $file" >&2; exit 2; }
# Git ignores changes of assume-unchanged and skip-worktree entries, so a clean status proves nothing about them.
changes=$(git -C "$context" -c core.fsmonitor=false status --porcelain --untracked-files=normal --ignore-submodules=none)
hidden=$(git -C "$context" ls-files -v | grep '^[a-zS]' || true)
if [[ -n "$hidden" ]]; then
  printf 'refusing: Git is told to ignore changes of these files:\n%s\n' "$hidden" >&2
  exit 1
fi
if [[ -n "$changes" ]]; then
  echo "refusing: uncommitted changes, so the image would not match a commit" >&2
  exit 1
fi
sha=$(git -C "$context" rev-parse HEAD)
repo="${IMAGE_REGISTRY%/}/${service}"
meta=$(mktemp)
trap 'rm -f "$meta"' EXIT
docker buildx build --platform "$platforms" --pull --provenance=mode=max --sbom=true \
  --label "org.opencontainers.image.revision=${sha}" --label "org.opencontainers.image.version=sha-${sha}" \
  ${target:+--target "$target"} --file "$file" --tag "${repo}:sha-${sha}" --metadata-file "$meta" --push "$context" >&2
digest=$(jq -er '."containerimage.digest"' "$meta")
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "the build reported no digest" >&2; exit 1; }
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  { echo "image=${repo}"; echo "digest=${digest}"; } >>"$GITHUB_OUTPUT"
fi
echo "${repo}@${digest}"
