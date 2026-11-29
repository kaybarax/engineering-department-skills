#!/usr/bin/env bash
# Lints every package that has a "lint" script: root, services/*, apps/*, packages/*, e2e.
# A package with TypeScript files must have that script, or lie below one that has it.
set -euo pipefail
cd "$(dirname "$0")/../.."
exec node scripts/each-package.mjs script:lint --owns '*.ts' --owns '*.tsx' --owns ':(exclude)*.d.ts' --parent-covers -- eslint . --max-warnings 0
