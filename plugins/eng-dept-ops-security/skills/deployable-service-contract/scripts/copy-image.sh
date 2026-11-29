#!/usr/bin/env bash
# Copy an image between registries without changing its digest, and print the reference in the target.
#   copy-image.sh <source-repo@sha256:...> <target-repo>      both registries already logged in
# Safe to repeat and on registries with immutable tags: bytes that are already there are not pushed again.
set -euo pipefail
source=${1:-} target=${2:-}
if ! [[ "$source" =~ ^[^@]+@sha256:[0-9a-f]{64}$ && -n "$target" && "$target" != *@* ]]; then
  echo "usage: $0 <source-repo@sha256:...> <target-repo>" >&2
  exit 2
fi
digest=${source##*@}
digest_of() { docker buildx imagetools inspect "$1" 2>/dev/null | awk '$1 == "Digest:" { print $2; exit }'; }
if [[ "${source%@*}" != "$target" && "$(digest_of "${target}@${digest}" || true)" != "$digest" ]]; then
  # The tag names the content, so a rebuild of the same commit never collides with an immutable tag.
  # --prefer-index=false: otherwise a single-manifest image gets a new digest.
  docker buildx imagetools create --prefer-index=false --tag "${target}:digest-${digest:7:32}" "$source" >&2
  copied=$(digest_of "${target}@${digest}" || true)
  [[ "$copied" == "$digest" ]] || { echo "copy failed or changed the digest: wanted ${digest}, found '${copied}'" >&2; exit 1; }
fi
echo "${target}@${digest}"
