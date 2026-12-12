# Shared by the deploy scripts.
set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID to your Google Cloud project id}"
REGION="${REGION:-asia-south1}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

SERVICE="khazana-api"
# Firebase Hosting site, which is also the address: https://$SITE.web.app
SITE="${SITE:-khazana-ai}"
REGISTRY="$REGION-docker.pkg.dev/$PROJECT_ID/khazana"
RUNTIME_SA="khazana-api@$PROJECT_ID.iam.gserviceaccount.com"
DEPLOYER_SA="github-deployer@$PROJECT_ID.iam.gserviceaccount.com"
SECRET_KEYS="SUPABASE_SECRET_KEY GEMINI_API_KEY ANTHROPIC_API_KEY"

gc() { gcloud --project "$PROJECT_ID" --quiet "$@"; }
billing_enabled() { [ "$(gcloud billing projects describe "$PROJECT_ID" --format 'value(billingEnabled)' 2>/dev/null)" = "True" ]; }
