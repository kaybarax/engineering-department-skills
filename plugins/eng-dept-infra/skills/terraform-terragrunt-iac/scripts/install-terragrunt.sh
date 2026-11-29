#!/usr/bin/env bash
# Install one pinned Terragrunt binary in CI, checksum verified. Update version and both sums together from
# https://github.com/gruntwork-io/terragrunt/releases/download/v<version>/SHA256SUMS
set -euo pipefail
version=1.2.3
case "$(uname -m)" in
  x86_64) arch=amd64 sum=f55f5943f7a5976b1a3675bbbe540cf81bbba3e415c18e980203f0fd664dae6b ;;
  aarch64 | arm64) arch=arm64 sum=ac27de1383e298a91a4268b5f300852a9ef96bf2b07b4603b5784fd790b9dc05 ;;
  *) echo "unsupported architecture $(uname -m)" >&2; exit 1 ;;
esac
bin=${INSTALL_DIR:-${RUNNER_TEMP:-$PWD}/bin}
mkdir -p "$bin"
curl -fsSL --retry 3 -o "$bin/terragrunt.part" \
  "https://github.com/gruntwork-io/terragrunt/releases/download/v${version}/terragrunt_linux_${arch}"
echo "${sum}  ${bin}/terragrunt.part" | sha256sum -c - >/dev/null || { rm -f "$bin/terragrunt.part"; echo "checksum mismatch" >&2; exit 1; }
chmod 0755 "$bin/terragrunt.part"
mv "$bin/terragrunt.part" "$bin/terragrunt"
[[ -z "${GITHUB_PATH:-}" ]] || echo "$bin" >>"$GITHUB_PATH"
"$bin/terragrunt" --version
