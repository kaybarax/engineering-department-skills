#!/usr/bin/env bash
# Static gate: no focused, disabled, assertion-free, tautological or self-mocking tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
exec node scripts/test-integrity.mjs
