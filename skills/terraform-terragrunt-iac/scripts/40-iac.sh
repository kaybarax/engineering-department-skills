#!/usr/bin/env bash
# Copy to scripts/verify.d/40-iac.sh. Offline checks only: no cloud credentials, no state.
set -euo pipefail
tf=${TF_BIN:-$(command -v tofu || command -v terraform)}
root=${IAC_ROOT:-infra}
"$tf" fmt -check -recursive "$root/terraform"
if [[ -d "$root/terragrunt" ]]; then
  terragrunt hcl fmt --check --working-dir "$root/terragrunt"
fi
count=0
for dir in "$root"/terraform/modules/*/; do
  [[ -d "$dir" ]] || continue
  data=$(mktemp -d)
  echo "validate $dir"
  TF_DATA_DIR="$data" "$tf" -chdir="$dir" init -backend=false -input=false -no-color >/dev/null
  TF_DATA_DIR="$data" "$tf" -chdir="$dir" validate -no-color
  rm -rf "$data"
  count=$((count + 1))
done
((count > 0)) || { echo "FAIL: no modules under $root/terraform/modules" >&2; exit 1; }
