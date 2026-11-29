#!/usr/bin/env bash
# Commit a validated index and push it. Fast-forward only, agent branches only.
# Env: GH_TOKEN (App token) REPO MODE NUMBER HEAD_REF RUN_ID RUN_URL CHECKOUT SUMMARY APP_LOGIN DEFAULT_BRANCH; LIB_DIR = directory of lib.mjs
set -euo pipefail
: "${GH_TOKEN:?}" "${REPO:?}" "${MODE:?}" "${NUMBER:?}" "${RUN_ID:?}" "${RUN_URL:?}" "${CHECKOUT:?}" "${SUMMARY:?}" "${APP_LOGIN:?}" "${DEFAULT_BRANCH:?}" "${LIB_DIR:?}"
[[ "$NUMBER" =~ ^[1-9][0-9]{0,9}$ && "$RUN_ID" =~ ^[1-9][0-9]{0,19}$ ]] || { echo "bad number" >&2; exit 1; }
case "$MODE" in
  spec) branch="agent/issue-${NUMBER}-${RUN_ID}"; round='' ;;
  fix) branch="${HEAD_REF:?}"; round="Agent-Fix-Round: ${RUN_ID}" ;;
  *) echo "mode $MODE does not publish" >&2; exit 1 ;;
esac
[[ "$branch" =~ ^agent/issue-[1-9][0-9]{0,9}-[1-9][0-9]{0,19}$ ]] || { echo "refused branch" >&2; exit 1; }

git -C "$CHECKOUT" -c core.hooksPath=/dev/null -c commit.gpgSign=false -c user.name="$APP_LOGIN" -c user.email="$APP_LOGIN@users.noreply.github.com" \
  commit -q -m "agent: ${MODE} for #${NUMBER}" -m "Agent-Run: ${RUN_ID}${round:+
$round}"

# Token goes in through the environment, not the command line or .git/config.
auth="$(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="http.https://github.com/.extraheader" GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $auth" \
  git -C "$CHECKOUT" -c core.hooksPath=/dev/null push "${PUSH_URL:-https://github.com/$REPO.git}" "HEAD:refs/heads/$branch"

body="$(mktemp)"
{
  echo "Agent run: $RUN_URL"
  [[ "$MODE" == spec ]] && echo "Refs #${NUMBER}"
  echo
  echo "Agent summary (unverified, shown as plain text):"
  echo
  SUMMARY="$SUMMARY" node --input-type=module -e "const {fenced}=await import(process.env.LIB_DIR+'/lib.mjs');const {readFileSync}=await import('node:fs');console.log(fenced(readFileSync(process.env.SUMMARY,'utf8')))"
} > "$body"
if [[ "$MODE" == spec ]]; then
  gh pr create --repo "$REPO" --draft --base "$DEFAULT_BRANCH" --head "$branch" --title "agent: issue #${NUMBER}" --body-file "$body"
else
  gh pr comment "$NUMBER" --repo "$REPO" --body-file "$body"
fi
