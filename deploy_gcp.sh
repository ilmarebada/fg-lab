#!/usr/bin/env bash
# Cloud Run 배포: ./deploy_gcp.sh <PROJECT_ID> [REGION] [SERVICE]
set -euo pipefail
PROJECT="${1:?사용법: ./deploy_gcp.sh <PROJECT_ID> [REGION] [SERVICE]}"
REGION="${2:-asia-northeast3}"   # 서울
SERVICE="${3:-fg-lab}"
gcloud config set project "$PROJECT"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
gcloud run deploy "$SERVICE" --source . --region "$REGION" --allow-unauthenticated \
  --port 8080 --memory 128Mi --cpu 1 --max-instances 2 --min-instances 0
gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)'
