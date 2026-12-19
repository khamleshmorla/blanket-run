#!/usr/bin/env bash
set -euo pipefail

STACK_NAME="${STACK_NAME:-blanket-run}"
REGION="${AWS_REGION:-ap-south-1}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Reading CloudFormation outputs for stack '${STACK_NAME}' (${REGION})..."
API_URL="$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text)"
BUCKET="$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendBucketName'].OutputValue" --output text)"
FRONTEND_URL="$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendUrl'].OutputValue" --output text)"

echo "Building React + Vite frontend with VITE_API_URL=${API_URL}..."
cd "$ROOT_DIR/frontend"
npm ci --silent
VITE_API_URL="$API_URL" npm run build

echo "Syncing dist/ to s3://${BUCKET}/ ..."
aws s3 sync dist/ "s3://${BUCKET}/" --delete --region "$REGION"

echo ""
echo "Deployed Blanket Run frontend:"
echo "  ${FRONTEND_URL}"
