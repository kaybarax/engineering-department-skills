#!/usr/bin/env bash
# Fails when an OpenAPI file breaks clients compared with a Git base revision.
# usage: check-breaking.sh <base-ref> <spec.yaml>...      (run inside the Git repository)
# Approved breaks: one line each in .oasdiff-ignore next to the working directory.
# exit: 0 compatible, 1 breaking change or deleted spec, 2 could not check
set -euo pipefail

if (($# < 2)); then
  echo "usage: $0 <base-ref> <spec.yaml>..." >&2
  exit 2
fi
command -v oasdiff >/dev/null || { echo "oasdiff is not installed" >&2; exit 2; }
base_ref=$1
shift
# Refuse to pass quietly when the base is missing (a shallow clone in CI, for example).
git rev-parse --verify --quiet "${base_ref}^{commit}" >/dev/null ||
  { echo "base '${base_ref}' not found; fetch it first" >&2; exit 2; }

work=$(mktemp -d)
trap 'rm -rf "${work}"' EXIT
mkdir "${work}/base"
root=$(git rev-parse --show-toplevel)
# -C root: from a subfolder, git archive would leave out everything above it. Whole tree, so relative $refs resolve.
git -C "${root}" archive "${base_ref}" | tar -x -C "${work}/base"
prefix=$(git rev-parse --show-prefix)
status=0
extra=()
[[ ! -f .oasdiff-ignore ]] || extra=(--err-ignore .oasdiff-ignore)
for spec in "$@"; do
  old="${work}/base/${prefix}${spec}"
  if [[ ! -f ${spec} ]]; then
    if [[ -f ${old} ]]; then
      echo "FAIL ${spec}: deleted since ${base_ref}" >&2
      status=1
      continue
    fi
    echo "${spec}: no such file under ${root}/${prefix}" >&2
    exit 2
  fi
  if [[ ! -f ${old} ]]; then
    echo "NEW  ${spec}: nothing to compare"
    continue
  fi
  code=0
  oasdiff breaking --fail-on ERR ${extra[@]+"${extra[@]}"} "${old}" "${spec}" || code=$?
  case ${code} in
    0) echo "PASS ${spec}" ;;
    1) echo "FAIL ${spec}: breaking changes" >&2; status=1 ;;
    *) echo "oasdiff could not compare ${spec} (exit ${code})" >&2; exit 2 ;;
  esac
done
exit "${status}"
