#!/usr/bin/env bash
# Deploy an already pushed image of the API to Cloud Run. GitHub Actions runs this.
#
#   PROJECT_ID=my-project IMAGE=<registry address> SUPABASE_URL=... ./deploy/backend.sh
#
# Secrets come from Secret Manager (see setup.sh). Earth Engine signs in as the runtime account.
# The address is public, but /analysis and /chat only answer signed-in Firebase users.
source "$(dirname "$0")/common.sh"
: "${IMAGE:?Set IMAGE to the image to deploy}"
: "${SUPABASE_URL:?Set SUPABASE_URL}"

# "@" separates entries because CORS_ORIGINS contains a comma.
VARS="^@^EE_PROJECT=${EE_PROJECT:-$PROJECT_ID}@FIREBASE_PROJECT_ID=$PROJECT_ID@CORS_ORIGINS=https://$SITE.web.app,https://$SITE.firebaseapp.com"
for key in SUPABASE_URL SUPABASE_OVERLAY_BUCKET LLM_PROVIDER GEMINI_MODEL GEMINI_THINKING_LEVEL ANTHROPIC_MODEL; do
  [ -z "${!key:-}" ] || VARS="$VARS@$key=${!key}"
done

STORED="$(gc secrets list --format 'value(name.basename())')"
SECRETS=""
for key in $SECRET_KEYS; do
  if grep -qx "$key" <<<"$STORED"; then SECRETS="${SECRETS:+$SECRETS,}$key=$key:latest"; fi
done
[[ "$SECRETS" == *SUPABASE_SECRET_KEY* ]] || { echo "SUPABASE_SECRET_KEY is not in Secret Manager. Run deploy/setup.sh"; exit 1; }

# One instance keeps the in-memory rate limits accurate.
gc run deploy "$SERVICE" --image "$IMAGE" --region "$REGION" --service-account "$RUNTIME_SA" \
  --allow-unauthenticated --memory 1Gi --cpu 1 --concurrency 40 --timeout 120 \
  --min-instances 0 --max-instances 1 --set-env-vars "$VARS" --set-secrets "$SECRETS"

URL="$(gc run services describe "$SERVICE" --region "$REGION" --format 'value(status.url)')"
HEALTH="$(curl -fsS --retry 5 --retry-delay 3 --retry-all-errors "$URL/health")"
echo "$HEALTH"
grep -q '"database":"ok"' <<<"$HEALTH" || { echo "The API is up but cannot read the database"; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/chat" -H 'Content-Type: application/json' -d '{"session_id":"check","message":"hi"}')" = 401 ] ||
  { echo "The chat endpoint answered without sign-in"; exit 1; }
echo "API: $URL"
[ -z "${GITHUB_OUTPUT:-}" ] || echo "url=$URL" >>"$GITHUB_OUTPUT"
