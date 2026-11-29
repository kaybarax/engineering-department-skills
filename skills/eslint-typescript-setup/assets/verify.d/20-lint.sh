#!/usr/bin/env bash
# Monorepo: replace with `node_modules/.bin/turbo run lint`.
set -euo pipefail
node_modules/.bin/eslint . --max-warnings 0
