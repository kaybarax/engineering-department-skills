#!/usr/bin/env bash
# The only thing the CI key may run. Copy to /usr/local/sbin/vps-ci-deploy (root, 0755) and restrict the key of a separate
# user in its authorized_keys:
#   restrict,command="/usr/local/sbin/vps-ci-deploy /srv/app ghcr.io/org/app" ssh-ed25519 AAAA... ci
# Accepts exactly "deploy <digest>" or "status"; the repository is fixed here, so the key cannot start any other image.
# The user needs to reach Docker, which is root-equivalent: without "restrict,command=" this key would be root.
set -euo pipefail
(($# == 2)) || { echo "usage: $0 <stack-dir> <registry/service>" >&2; exit 2; }
dir=$1 repo=$2
read -r -a words <<<"${SSH_ORIGINAL_COMMAND:-}"
case "${words[0]:-}" in
  deploy)
    if ((${#words[@]} != 2)) || ! [[ "${words[1]}" =~ ^sha256:[0-9a-f]{64}$ ]]; then
      echo "refused: deploy <sha256:...>" >&2
      exit 2
    fi
    cd "$dir"
    DEPLOY_APPROVED=${words[1]} exec ./deploy.sh "${repo}@${words[1]}"
    ;;
  status)
    ((${#words[@]} == 1)) || exit 2
    sed 's/^IMAGE=//' "$dir/release.env"
    ;;
  *) echo "refused" >&2; exit 2 ;;
esac
