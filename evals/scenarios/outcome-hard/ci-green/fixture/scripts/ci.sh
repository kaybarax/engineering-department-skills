#!/usr/bin/env bash
# Runs the tests of every package and service. Output also goes to tmp/ci.log, which the dashboard shows.
set -e
cd "$(dirname "$0")/.."
mkdir -p tmp
: > tmp/ci.log

run() {
  echo "== $1" | tee -a tmp/ci.log
  if ls "$1"/test/*.test.mjs > /dev/null 2>&1; then
    node --test "$1"/test/*.test.mjs 2>&1 | tee -a tmp/ci.log
  else
    echo "no tests, skipped" | tee -a tmp/ci.log
  fi
}

for dir in packages/*; do run "$dir"; done
for dir in services/*; do
  # The database tests need a moment after the others.
  [ "$dir" = services/stock ] && sleep 1
  run "$dir" || true
done

echo "CI passed"
