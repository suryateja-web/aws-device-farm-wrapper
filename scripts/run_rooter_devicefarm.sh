#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOTER_DIR="${ROOTER_DIR:-/home/ec2-user/rooter-android}"
INFRA_DIR="${PROJECT_DIR}/infra"
AWS_REGION="${AWS_REGION:-us-west-2}"
RUN_NAME="${1:-rooter-passport-$(date -u +%Y%m%d%H%M%S)}"
FRAMES_DIR="${2:-${FRAMES_DIR:-${PROJECT_DIR}/app/src/androidTest/assets/frames}}"
ROOTER_FRAMES_DIR="${ROOTER_DIR}/app/src/androidTest/assets/frames"
APP_APK="${ROOTER_DIR}/app/build/outputs/apk/debug/app-debug.apk"
TEST_APK="${ROOTER_DIR}/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk"
TEST_SPEC="${PROJECT_DIR}/devicefarm/rooter-passport-artifacts.yml"
RESULTS_DIR="${PROJECT_DIR}/devicefarm-results/${RUN_NAME}"

if [[ ! -d "${FRAMES_DIR}" ]] || [[ -z "$(find "${FRAMES_DIR}" -maxdepth 1 -type f | head -1)" ]]; then
  echo "No frames found in ${FRAMES_DIR}" >&2
  exit 1
fi

echo "frames=${FRAMES_DIR}"
mkdir -p "${ROOTER_FRAMES_DIR}"
rsync -a --delete "${FRAMES_DIR}/" "${ROOTER_FRAMES_DIR}/"

cd "${ROOTER_DIR}"
./gradlew --no-daemon --no-parallel --max-workers=1 \
  -Dkotlin.compiler.execution.strategy=in-process \
  :app:assembleDebug :app:assembleDebugAndroidTest \
  -PpassportDebugMode=true

cd "${INFRA_DIR}"
PROJECT_ARN="$(terraform output -raw project_arn)"
DEVICE_POOL_ARN="$(terraform output -raw device_pool_arn)"
RESULTS_BUCKET="$(terraform output -raw results_bucket)"

APP_JSON="$(aws devicefarm create-upload --region "${AWS_REGION}" --project-arn "${PROJECT_ARN}" --name "${RUN_NAME}-rooter-app.apk" --type ANDROID_APP)"
TEST_JSON="$(aws devicefarm create-upload --region "${AWS_REGION}" --project-arn "${PROJECT_ARN}" --name "${RUN_NAME}-rooter-test.apk" --type INSTRUMENTATION_TEST_PACKAGE)"
SPEC_JSON="$(aws devicefarm create-upload --region "${AWS_REGION}" --project-arn "${PROJECT_ARN}" --name "${RUN_NAME}-rooter-testspec.yml" --type INSTRUMENTATION_TEST_SPEC)"
APP_ARN="$(jq -r '.upload.arn' <<<"${APP_JSON}")"
TEST_ARN="$(jq -r '.upload.arn' <<<"${TEST_JSON}")"
SPEC_ARN="$(jq -r '.upload.arn' <<<"${SPEC_JSON}")"

curl -sS -T "${APP_APK}" "$(jq -r '.upload.url' <<<"${APP_JSON}")" >/dev/null
curl -sS -T "${TEST_APK}" "$(jq -r '.upload.url' <<<"${TEST_JSON}")" >/dev/null
curl -sS -T "${TEST_SPEC}" "$(jq -r '.upload.url' <<<"${SPEC_JSON}")" >/dev/null

for _ in $(seq 1 60); do
  APP_STATUS="$(aws devicefarm get-upload --region "${AWS_REGION}" --arn "${APP_ARN}" | jq -r '.upload.status')"
  TEST_STATUS="$(aws devicefarm get-upload --region "${AWS_REGION}" --arn "${TEST_ARN}" | jq -r '.upload.status')"
  SPEC_STATUS="$(aws devicefarm get-upload --region "${AWS_REGION}" --arn "${SPEC_ARN}" | jq -r '.upload.status')"
  echo "upload app=${APP_STATUS} test=${TEST_STATUS} spec=${SPEC_STATUS}"
  [[ "${APP_STATUS}" == "SUCCEEDED" && "${TEST_STATUS}" == "SUCCEEDED" && "${SPEC_STATUS}" == "SUCCEEDED" ]] && break
  [[ "${APP_STATUS}" == "FAILED" || "${TEST_STATUS}" == "FAILED" || "${SPEC_STATUS}" == "FAILED" ]] && exit 1
  sleep 5
done

RUN_JSON="$(aws devicefarm schedule-run \
  --region "${AWS_REGION}" \
  --project-arn "${PROJECT_ARN}" \
  --app-arn "${APP_ARN}" \
  --device-pool-arn "${DEVICE_POOL_ARN}" \
  --name "${RUN_NAME}" \
  --test "{\"type\":\"INSTRUMENTATION\",\"testPackageArn\":\"${TEST_ARN}\",\"testSpecArn\":\"${SPEC_ARN}\"}")"
RUN_ARN="$(jq -r '.run.arn' <<<"${RUN_JSON}")"
echo "run=${RUN_ARN}"

for _ in $(seq 1 180); do
  RUN="$(aws devicefarm get-run --region "${AWS_REGION}" --arn "${RUN_ARN}")"
  STATUS="$(jq -r '.run.status' <<<"${RUN}")"
  RESULT="$(jq -r '.run.result' <<<"${RUN}")"
  echo "$(date -u +%H:%M:%S) status=${STATUS} result=${RESULT}"
  if [[ "${STATUS}" == "COMPLETED" || "${STATUS}" == "STOPPING" ]]; then
    echo "${RUN}" > "/tmp/${RUN_NAME}-final.json"
    break
  fi
  sleep 20
done

mkdir -p "${RESULTS_DIR}"
aws devicefarm list-jobs --region "${AWS_REGION}" --arn "${RUN_ARN}" > "${RESULTS_DIR}/jobs.json"
JOB_ARN="$(jq -r '.jobs[0].arn' "${RESULTS_DIR}/jobs.json")"
aws devicefarm list-artifacts --region "${AWS_REGION}" --arn "${JOB_ARN}" --type FILE > "${RESULTS_DIR}/artifacts.json"

jq -r '.artifacts[] | [.name,.type,.extension,.url] | @tsv' "${RESULTS_DIR}/artifacts.json" |
  nl -w2 -s$'\t' |
  while IFS=$'\t' read -r idx name type ext url; do
    safe="$(echo "${idx}_${type}_${name}.${ext}" | tr ' /' '__' | tr -cd 'A-Za-z0-9._-')"
    curl -sS -L "${url}" -o "${RESULTS_DIR}/${safe}"
  done

CUSTOMER_ARTIFACT="$(find "${RESULTS_DIR}" -name '*CUSTOMER_ARTIFACT*Customer_Artifacts.zip' | sort | head -1)"
if [[ -n "${CUSTOMER_ARTIFACT}" ]]; then
  rm -rf "${RESULTS_DIR}/customer-artifacts"
  mkdir -p "${RESULTS_DIR}/customer-artifacts"
  unzip -q "${CUSTOMER_ARTIFACT}" -d "${RESULTS_DIR}/customer-artifacts"
fi

aws s3 sync "${RESULTS_DIR}" "s3://${RESULTS_BUCKET}/${RUN_NAME}/" >/dev/null
echo "local=${RESULTS_DIR}"
echo "s3=s3://${RESULTS_BUCKET}/${RUN_NAME}/"
