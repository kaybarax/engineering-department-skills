#!/usr/bin/env bash
# Point an environment tag at an already built digest. Never rebuilds, so every environment runs the same bytes.
#   promote-image.sh <registry/service@sha256:...> <staging|production>
# Production needs PROMOTE_APPROVED=<the same digest>, set by a person or a protected CI environment.
set -euo pipefail
if (($# != 2)); then echo "usage: $0 <registry/service@sha256:...> <staging|production>" >&2; exit 2; fi
ref=$1 target=$2
[[ "$ref" =~ ^[^@]+@sha256:[0-9a-f]{64}$ ]] || { echo "refusing: '$ref' is not a digest reference" >&2; exit 2; }
repo=${ref%@*} digest=${ref#*@}
case "$target" in
  staging) ;;
  production)
    if [[ "${PROMOTE_APPROVED:-}" != "$digest" ]]; then
      echo "refusing: production needs PROMOTE_APPROVED=${digest}" >&2
      exit 1
    fi
    ;;
  *) echo "unknown target '$target'" >&2; exit 2 ;;
esac
previous=$(docker buildx imagetools inspect "${repo}:${target}" 2>/dev/null | awk '$1 == "Digest:" { print $2; exit }' || true)
docker buildx imagetools create --tag "${repo}:${target}" "$ref" >&2
now=$(docker buildx imagetools inspect "${repo}:${target}" | awk '$1 == "Digest:" { print $2; exit }')
[[ "$now" == "$digest" ]] || { echo "digest changed during promotion: wanted $digest, got $now" >&2; exit 1; }
echo "previous=${previous:-none}"
echo "current=${now}"
