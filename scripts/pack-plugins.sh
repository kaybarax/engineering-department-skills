#!/usr/bin/env bash
# Makes dist/<pack>-<version>.zip from plugins/<pack>/, for directories that take an upload.
# Usage: pack-plugins.sh [--out FOLDER] [PACK ...]   (default: dist, every pack)
# The same content gives the same bytes with the same zip. Writes only to the output folder; uploads nothing.
set -euo pipefail

# The strictest limits of the directories: files in a pack, bytes of one pack before compression.
max_files=512
max_bytes=100000000

fail() { echo "ERROR: $*" >&2; exit 1; }

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="${root}/dist"
packs=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --out) [[ $# -ge 2 && -n "$2" ]] || fail "--out needs a folder"; out="$2"; shift 2 ;;
    -*) fail "unknown option $1" ;;
    *) packs+=("$1"); shift ;;
  esac
done
for tool in node zip unzip; do command -v "$tool" >/dev/null 2>&1 || fail "$tool is required"; done

node "${root}/scripts/build-plugins.mjs" --check >&2 || fail "the generated plugins are not current; run: npm run sync"
version="$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "${root}/package.json")"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-+][0-9A-Za-z.+-]+)?$ ]] || fail "package.json has no semantic version"
if [[ ${#packs[@]} -eq 0 ]]; then
  for dir in "${root}"/plugins/*/; do [[ -d "$dir" ]] && packs+=("$(basename "$dir")"); done
fi
[[ ${#packs[@]} -gt 0 ]] || fail "there are no packs in plugins/"

mkdir -p "$out"
out="$(cd "$out" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

for pack in "${packs[@]}"; do
  [[ "$pack" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ && -d "${root}/plugins/${pack}" ]] || fail "no pack named ${pack}"
  src="${root}/plugins/${pack}"
  [[ -f "${src}/plugin.json" ]] || fail "${pack}: plugin.json is missing"
  odd="$(find "$src" ! -type f ! -type d | head -n 1)"
  [[ -z "$odd" ]] || fail "${pack}: symbolic link or special file: ${odd}"

  # Sorted names, fixed times and modes, no folder entries and no extra attributes.
  list="${work}/${pack}.txt"
  stage="${work}/${pack}"
  (cd "$src" && find . -type d -name __MACOSX -prune -o -type f \
    ! -name .DS_Store ! -name 'Thumbs.db' ! -name desktop.ini ! -name '._*' -print) | sed 's|^\./||' | LC_ALL=C sort > "$list"
  count="$(wc -l < "$list" | tr -d ' ')"
  [[ "$count" -le "$max_files" ]] || fail "${pack}: ${count} files; the limit is ${max_files}"
  bytes=0
  while IFS= read -r file; do
    size="$(wc -c < "${src}/${file}")"
    bytes=$((bytes + size))
    [[ "$bytes" -le "$max_bytes" ]] || fail "${pack}: more than ${max_bytes} bytes"
    mkdir -p "${stage}/$(dirname "$file")"
    cp "${src}/${file}" "${stage}/${file}"
    if [[ -x "${src}/${file}" ]]; then chmod 755 "${stage}/${file}"; else chmod 644 "${stage}/${file}"; fi
    TZ=UTC touch -t 198001010000 "${stage}/${file}"
  done < "$list"

  zip_file="${work}/${pack}.zip"
  (cd "$stage" && TZ=UTC zip -q -X -D -9 "$zip_file" -@ < "$list")
  unzip -Z1 "$zip_file" | cmp -s - "$list" || fail "${pack}: the archive does not list the same files as the folder"
  mv -f "$zip_file" "${out}/${pack}-${version}.zip"
  echo "${out}/${pack}-${version}.zip: ${count} files, $(wc -c < "${out}/${pack}-${version}.zip" | tr -d ' ') bytes"
done
