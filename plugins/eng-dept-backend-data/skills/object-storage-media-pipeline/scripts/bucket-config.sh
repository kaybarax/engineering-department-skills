#!/usr/bin/env bash
# Apply cors.json and lifecycle.json to S3_BUCKET, then read both back.
# Usage: bucket-config.sh DIR [--apply]. Without --apply it only prints the current config.
# Changes a live bucket: get approval first. Both calls REPLACE the whole existing configuration.
set -euo pipefail
dir=${1:?usage: bucket-config.sh DIR [--apply]}
: "${S3_BUCKET:?}" "${S3_REGION:?}" "${S3_ACCESS_KEY_ID:?}" "${S3_SECRET_ACCESS_KEY:?}"
export AWS_ACCESS_KEY_ID=$S3_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$S3_SECRET_ACCESS_KEY AWS_REGION=$S3_REGION
export AWS_EC2_METADATA_DISABLED=true AWS_PAGER=""
unset AWS_PROFILE AWS_SESSION_TOKEN
s3() { aws ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} --output json s3api "$@"; }

s3 head-bucket --bucket "$S3_BUCKET" >/dev/null
if [[ ${2:-} == --apply ]]; then
  s3 put-bucket-cors --bucket "$S3_BUCKET" --cors-configuration "file://$dir/cors.json"
  s3 put-bucket-lifecycle-configuration --bucket "$S3_BUCKET" --lifecycle-configuration "file://$dir/lifecycle.json" >/dev/null
fi
echo "cors:"; s3 get-bucket-cors --bucket "$S3_BUCKET" || [[ ${2:-} != --apply ]]
echo "lifecycle:"; s3 get-bucket-lifecycle-configuration --bucket "$S3_BUCKET" || [[ ${2:-} != --apply ]]
