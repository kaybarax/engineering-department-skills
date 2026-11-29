#!/usr/bin/env bash
# Unpack build output that came from a job running project code, in a job that holds a deploy token.
#   unpack-build.sh <archive.tgz> <new-dir> <member>...
# Only the named members are taken, so a planted .env, .npmrc or node_modules next to them has no effect. Anything that is
# not a file, a directory or a link staying inside is refused: a link to /proc/self/environ would upload the token.
set -euo pipefail
(($# >= 3)) || { echo "usage: $0 <archive.tgz> <new-dir> <member>..." >&2; exit 2; }
archive=$1 dir=$2
shift 2
[[ ! -e "$dir" ]] || { echo "$dir already exists" >&2; exit 2; }
mkdir -p "$dir"
tar -xzf "$archive" --no-same-owner -C "$dir" "$@"
root=$(cd "$dir" && pwd -P)
bad=$(find "$root" ! -type f ! -type d ! -type l -print)
while IFS= read -r -d '' link; do
  to=$(realpath "$link" 2>/dev/null || echo dangling)
  [[ "$to" == "$root"/* ]] || bad+="${link} -> ${to}"$'\n'
done < <(find "$root" -type l -print0)
while IFS= read -r -d '' file; do bad+="${file} is a hard link"$'\n'; done < <(find "$root" -type f -links +1 -print0)
for member in "$@"; do [[ -e "$root/$member" ]] || bad+="${member} is missing"$'\n'; done
if [[ -n "$bad" ]]; then printf 'FAIL refused build output:\n%s\n' "$bad" >&2; exit 1; fi
