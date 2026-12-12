#!/usr/bin/env bash
# One-time setup, run from your own machine by a project owner. Safe to re-run, and re-run it
# after changing a key in backend/.env.
#
#   PROJECT_ID=my-project REPO=owner/name ./deploy/setup.sh
#
# 1. Lets GitHub Actions on the dev and main branches of REPO sign in to Google without a key.
# 2. With billing on: creates the image registry and stores the keys from backend/.env in Secret Manager.
# 3. Saves the non-secret settings as GitHub Actions variables.
# 4. Adds Firebase, with a web app and the Hosting site SITE (default khazana-ai).
#
# EE_PROJECT in backend/.env may name a different project. It must be registered for Earth Engine.
source "$(dirname "$0")/common.sh"
: "${REPO:?Set REPO to the GitHub repository, as owner/name}"
ENV_FILE="$ROOT/backend/.env"
value() { { grep -E "^$1=" "$ENV_FILE" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | tr -d '\r'; }
EE_PROJECT="$(value EE_PROJECT)"
EE_PROJECT="${EE_PROJECT:-$PROJECT_ID}"
grant() { retry gcloud projects add-iam-policy-binding "${3:-$PROJECT_ID}" --member "serviceAccount:$1" --role "$2" --condition None --quiet >/dev/null; }
# Google can refuse changes to an account for a minute after creating it.
retry() { for wait in 10 20 40 0; do "$@" && return; [ "$wait" = 0 ] || sleep "$wait"; done; return 1; }
account() {
  gc iam service-accounts describe "$1@$PROJECT_ID.iam.gserviceaccount.com" >/dev/null 2>&1 && return
  gc iam service-accounts create "$1" --display-name "$2"
}

echo "== Accounts and GitHub sign-in"
gc services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  cloudresourcemanager.googleapis.com firebase.googleapis.com firebasehosting.googleapis.com \
  identitytoolkit.googleapis.com
account khazana-api "Khazana API (Cloud Run)"
account github-deployer "GitHub Actions deploys"
gcloud services enable earthengine.googleapis.com --project "$EE_PROJECT" --quiet
grant "$RUNTIME_SA" roles/earthengine.writer "$EE_PROJECT"
grant "$RUNTIME_SA" roles/serviceusage.serviceUsageConsumer "$EE_PROJECT"
for role in roles/run.admin roles/artifactregistry.writer roles/secretmanager.viewer \
  roles/firebasehosting.admin roles/firebase.viewer roles/serviceusage.serviceUsageConsumer; do
  grant "$DEPLOYER_SA" "$role"
done
# Only lets the deployer start services as the runtime account, not as any other account.
retry gc iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
  --member "serviceAccount:$DEPLOYER_SA" --role roles/iam.serviceAccountUser >/dev/null

NUMBER="$(gcloud projects describe "$PROJECT_ID" --format 'value(projectNumber)')"
CONDITION="assertion.repository == '$REPO' && assertion.ref in ['refs/heads/dev', 'refs/heads/main']"
gc iam workload-identity-pools describe github --location global >/dev/null 2>&1 ||
  gc iam workload-identity-pools create github --location global --display-name "GitHub Actions"
ACTION=create-oidc
gc iam workload-identity-pools providers describe github --location global --workload-identity-pool github >/dev/null 2>&1 && ACTION=update-oidc
gc iam workload-identity-pools providers "$ACTION" github --location global --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition "$CONDITION"
POOL="projects/$NUMBER/locations/global/workloadIdentityPools/github"
retry gc iam service-accounts add-iam-policy-binding "$DEPLOYER_SA" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/$POOL/attribute.repository/$REPO" >/dev/null

echo "== GitHub variables"
variable() { [ -z "$2" ] || gh variable set "$1" --repo "$REPO" --body "$2"; }
variable GCP_PROJECT_ID "$PROJECT_ID"
variable GCP_REGION "$REGION"
variable GCP_WORKLOAD_IDENTITY_PROVIDER "$POOL/providers/github"
variable GCP_DEPLOYER "$DEPLOYER_SA"
variable EE_PROJECT "$EE_PROJECT"
variable HOSTING_SITE "$SITE"
variable DEPLOY_BRANCH "${DEPLOY_BRANCH:-dev}"
for key in SUPABASE_URL SUPABASE_OVERLAY_BUCKET LLM_PROVIDER GEMINI_MODEL GEMINI_THINKING_LEVEL ANTHROPIC_MODEL; do
  variable "$key" "$(value "$key")"
done

echo "== Firebase"
fb() { firebase "$@" --project "$PROJECT_ID" --non-interactive; }
fb apps:list WEB >/dev/null 2>&1 || firebase projects:addfirebase "$PROJECT_ID" --non-interactive
fb apps:list WEB --json | grep -q '"appId"' || fb apps:create WEB "Khazana AI"
fb hosting:sites:get "$SITE" >/dev/null 2>&1 || fb hosting:sites:create "$SITE"

if ! billing_enabled; then
  echo "== Billing is off, so the API cannot run on Cloud Run yet."
  echo "   Turn it on at https://console.cloud.google.com/billing/linkedaccount?project=$PROJECT_ID and run this again."
  exit 0
fi

echo "== Registry and secrets"
gc services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
gc artifacts repositories describe khazana --location "$REGION" >/dev/null 2>&1 ||
  gc artifacts repositories create khazana --location "$REGION" --repository-format docker
for key in $SECRET_KEYS; do
  secret="$(value "$key")"
  [ -n "$secret" ] || { echo "   $key is empty in backend/.env, skipped"; continue; }
  gc secrets describe "$key" >/dev/null 2>&1 || gc secrets create "$key" --replication-policy automatic
  current="$(gc secrets versions access latest --secret "$key" 2>/dev/null || true)"
  [ "$current" = "$secret" ] || printf '%s' "$secret" | gc secrets versions add "$key" --data-file=- >/dev/null
  gc secrets add-iam-policy-binding "$key" --member "serviceAccount:$RUNTIME_SA" --role roles/secretmanager.secretAccessor >/dev/null
done
if [ -z "$(value SUPABASE_URL)" ] || [ -z "$(value SUPABASE_SECRET_KEY)" ]; then
  echo "== The API needs SUPABASE_URL and SUPABASE_SECRET_KEY in backend/.env. Add them and run this again."
  exit 0
fi
variable CLOUD_RUN_READY true
echo "Done. Push to ${DEPLOY_BRANCH:-dev} to deploy."
