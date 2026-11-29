#!/usr/bin/env bash
# Usage: <command printing declared keys, one per line> | check-env-example.sh [.env.example ...]
# Several services: pipe in the keys of all of them and pass every example file; together they must agree.
# A key may appear once per file. In one file, the first block that needs it declares it and later blocks omit it.
# Fails when the schema and .env.example differ, when Git ignores an .env.example, when a secret-looking entry has a value,
# or when Git tracks a plaintext env, a secret file, or an unencrypted *.enc.* file.
# Keys used only by other tools (Compose, CLIs) go in scripts/env-external-keys.txt or scripts/env-external-keys.d/*.txt.
# Installed agent skills that are exactly as installed (skill-dirs.mjs next to this file) are not scanned.
set -euo pipefail
export LC_ALL=C
(($# > 0)) || set -- .env.example
example="$*"
here="$(cd "$(dirname "$0")" && pwd)"
external="${ENV_EXTERNAL_KEYS_FILE:-scripts/env-external-keys.txt}"
fail=0
err() { echo "FAIL: $*" >&2; fail=1; }

for file in "$@"; do [[ -f "$file" ]] || { echo "FAIL: $file not found" >&2; exit 1; }; done
declared="$(tr -d '\r' | sed 's/[[:space:]]//g; /^$/d; /^#/d' | sort -u)"
[[ -n "$declared" ]] || { echo "FAIL: no declared keys on stdin" >&2; exit 1; }
bad="$(grep -Ev '^[A-Za-z_][A-Za-z0-9_]*$' <<<"$declared" || true)"
[[ -z "$bad" ]] || { echo "FAIL: stdin has lines that are not variable names; is the key command failing?" >&2; exit 1; }

documented=""
for file in "$@"; do
  keys="$(tr -d '\r' <"$file" | sed -nE 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=.*/\2/p' | sort)"
  dupes="$(uniq -d <<<"$keys")"
  [[ -z "$dupes" ]] || err "declared twice in $file (keep the first block's line, remove the later one): ${dupes//$'\n'/ }"
  documented+="$keys"$'\n'
done
documented="$(sed '/^$/d' <<<"$documented" | sort -u)"
known="$(
  printf '%s\n' "$declared"
  for file in "$external" "${external%.txt}".d/*.txt; do
    if [[ -f "$file" ]]; then sed 's/#.*//; s/[[:space:]]//g; /^$/d' "$file"; fi
  done
)"
known="$(sort -u <<<"$known")"

missing="$(comm -23 <(printf '%s\n' "$declared") <(printf '%s\n' "$documented"))"
extra="$(comm -13 <(printf '%s\n' "$known") <(printf '%s\n' "$documented"))"
[[ -z "$missing" ]] || err "in schema, not in $example: ${missing//$'\n'/ }"
[[ -z "$extra" ]] || err "in $example, not in schema or $external: ${extra//$'\n'/ }"

# Names only: never print the value. Blank means nothing after "=" except spaces, a comment or empty quotes.
names="$(for file in "$@"; do tr -d '\r' <"$file"; echo; done | sed -nE 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=[[:space:]]*(.*)$/\2 \3/p' \
  | sed -E "s/^([^ ]+) (\"\"|'')?[[:space:]]*(#.*)?$/\\1 /" | sed -nE 's/^([^ ]+) .+$/\1/p')"
settings='_(FILE|PATH|TTL|SECONDS|MINUTES|MS|URL|ID|ALG|ALGORITHM|METHOD|NAME|HEADER|PREFIX|TYPE|LENGTH)$|MAX_TOKENS$' # about a secret, not one
always='SECRET|PASSWORD|PASSWD|PASSPHRASE|TOKEN|CREDENTIAL|PRIVATE_?KEY'
keys='KEYS?(_[0-9]+|_BASE64|_HEX|_PEM|_JSON)?$' # AUTH_SESSION_KEY, STRIPE_API_KEY, ENCRYPTION_KEYS
public='^(NEXT_PUBLIC|EXPO_PUBLIC|PUBLIC|VITE|NG_APP)_|PUBLIC_KEY|PUBLISHABLE_KEY|SITE_KEY|(PRIMARY|PARTITION|SORT|CACHE)_KEY$' # exempts *_KEY only, never *_SECRET
filled="$(
  named() { grep -iE "$1" <<<"$names" | grep -ivE "$2" || (($? == 1)); }
  { named "$always" "$settings"; named "$keys" "$settings|$public"; } | sort -u
)"
[[ -z "$filled" ]] || err "secret-looking entries must be blank: ${filled//$'\n'/ }"

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  # create-next-app and others ignore ".env*", which hides the example from every clone.
  for file in "$@"; do
    code=0
    (cd "$(dirname "$file")" && git check-ignore -q --no-index -- "$(basename "$file")") || code=$?
    ((code == 1)) || err "$file is ignored by Git (or git check-ignore failed: exit $code); add !.env.example after the rule, see: git check-ignore -v --no-index $file"
  done
  skills=()
  if command -v node >/dev/null && [[ -f "$here/skill-dirs.mjs" ]]; then
    while IFS= read -r d; do skills+=(":(exclude)$d/"); done < <(node "$here/skill-dirs.mjs")
  fi
  while IFS= read -r -d '' f; do
    case "$f" in
      *.enc.yaml | *.enc.json | *.enc.env)
        content="$(git show ":$f")"
        if ! grep -Eq 'ENC\[AES256_GCM,' <<<"$content" || ! grep -Eq 'sops' <<<"$content"; then
          err "tracked but not SOPS-encrypted: $f"
        fi
        ;;
      .env.example | */.env.example | *.env.*.example | */.sops.yaml | .sops.yaml) ;;
      .env | */.env | .env.* | */.env.* | *.env) err "plaintext env file tracked: $f" ;;
      secrets/* | */secrets/* | *.agekey | *.key) err "secret file tracked: $f" ;;
      *.pem)
        content="$(git show ":$f")"
        if grep -q 'PRIVATE KEY' <<<"$content"; then err "private key tracked: $f"; fi
        ;;
    esac
  done < <(git ls-files -z --cached -- . ${skills[@]+"${skills[@]}"})
else
  err "not a Git work tree: tracked-secret check could not run"
fi
((fail == 0)) && echo "OK: $(wc -l <<<"$declared" | tr -d ' ') keys match $example; no tracked plaintext secrets"
exit "$fail"
