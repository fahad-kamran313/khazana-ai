#!/usr/bin/env bash
# Build the dashboard and publish it to Firebase Hosting. GitHub Actions runs this.
#
#   PROJECT_ID=my-project API_URL=https://khazana-api-xxxx.run.app ./deploy/frontend.sh
#
# Without API_URL it publishes the offline demo, which needs no backend and no sign-in.
source "$(dirname "$0")/common.sh"
cd "$ROOT/frontend"
export VITE_DATA_MODE=offline
firebase() { npx --yes firebase-tools@14 "$@" --project "$PROJECT_ID" --non-interactive; }

if [ -n "${API_URL:-}" ]; then
  # The Firebase web config is public. It identifies the project and is not a secret.
  json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).result;const v=process.argv[1]==="app"?(r[0]||{}).appId:r.sdkConfig.apiKey;process.stdout.write(v||"")})' "$1"; }
  APP_ID="$(firebase apps:list WEB --json | json app)"
  [ -n "$APP_ID" ] || { echo "Add a web app in the Firebase console first (Project settings > Your apps)"; exit 1; }
  VITE_FIREBASE_API_KEY="$(firebase apps:sdkconfig WEB "$APP_ID" --json | json key)"
  export VITE_DATA_MODE=live VITE_API_BASE_URL="$API_URL" VITE_FIREBASE_API_KEY
  export VITE_FIREBASE_PROJECT_ID="$PROJECT_ID" VITE_FIREBASE_APP_ID="$APP_ID"
fi

npm ci --no-audit --no-fund
npm run build
firebase target:apply hosting app "$SITE"
firebase deploy --only hosting:app
URL="https://$SITE.web.app"
curl -fsS --retry 5 --retry-delay 3 --retry-all-errors "$URL" | grep -q '<div id="root">'
echo "Dashboard: $URL ($VITE_DATA_MODE)"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || echo "Dashboard: $URL ($VITE_DATA_MODE)" >>"$GITHUB_STEP_SUMMARY"
