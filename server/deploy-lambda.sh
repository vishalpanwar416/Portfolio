#!/usr/bin/env bash
# Build the admin API as a Lambda zip and create or update the function.
#
#   server/deploy-lambda.sh              build + deploy (needs a signed-in aws CLI)
#   server/deploy-lambda.sh --build-only just write the zip
#
# First run creates: an execution role (logs only), the function, and a public
# Function URL. The handlers do their own auth (x-monitor-secret, Firebase
# token), as they do on Vercel. Secrets are NOT set here: add them once in the
# Lambda console (Configuration > Environment variables), same names as Vercel.
set -euo pipefail

NAME="${LAMBDA_NAME:-vp-admin-api}"
REGION="${AWS_REGION:-ap-south-1}"
ROLE="$NAME-role"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${LAMBDA_OUT:-$ROOT/.lambda-build}"

rm -rf "$OUT" && mkdir -p "$OUT/pkg/api" "$OUT/pkg/server"
cp -r "$ROOT/api/admin" "$OUT/pkg/api/admin"
cp "$ROOT/server/lambda.js" "$ROOT/server/admin-api.js" "$OUT/pkg/server/"
# web-push is the only npm package the handlers need; pin it to the repo's version.
VER="$(node -p "require('$ROOT/package.json').dependencies['web-push']")"
printf '{"name":"vp-admin-api","private":true,"dependencies":{"web-push":"%s"}}\n' "$VER" > "$OUT/pkg/package.json"
(cd "$OUT/pkg" && npm install --omit=dev --no-audit --no-fund --silent)
(cd "$OUT/pkg" && zip -qr ../function.zip .)
echo "built $OUT/function.zip ($(du -h "$OUT/function.zip" | cut -f1))"
[ "${1:-}" = "--build-only" ] && exit 0

aws() { command aws --region "$REGION" --no-cli-pager "$@"; }

if aws lambda get-function --function-name "$NAME" >/dev/null 2>&1; then
  aws lambda update-function-code --function-name "$NAME" --zip-file "fileb://$OUT/function.zip" --query LastModified --output text
else
  if ! ROLE_ARN="$(aws iam get-role --role-name "$ROLE" --query Role.Arn --output text 2>/dev/null)"; then
    ROLE_ARN="$(aws iam create-role --role-name "$ROLE" --query Role.Arn --output text --assume-role-policy-document \
      '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}')"
    aws iam attach-role-policy --role-name "$ROLE" --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
    sleep 10 # a new role takes a few seconds before Lambda can assume it
  fi
  aws lambda create-function --function-name "$NAME" --runtime nodejs22.x --architectures arm64 \
    --handler server/lambda.handler --role "$ROLE_ARN" --memory-size 256 --timeout 60 \
    --zip-file "fileb://$OUT/function.zip" --query FunctionArn --output text
  aws lambda create-function-url-config --function-name "$NAME" --auth-type NONE >/dev/null
  aws lambda add-permission --function-name "$NAME" --statement-id public-url \
    --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE >/dev/null
  aws lambda add-permission --function-name "$NAME" --statement-id public-invoke \
    --action lambda:InvokeFunction --principal '*' --invoked-via-function-url >/dev/null
fi
echo "API base: $(aws lambda get-function-url-config --function-name "$NAME" --query FunctionUrl --output text)api/admin"
