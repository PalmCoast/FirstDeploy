#!/usr/bin/env bash
# Ping IndexNow (Bing, Yandex, Seznam, Naver) for URLs that changed.
# Run by hand after the production deploy. Do not call this from the build.
#
# Usage: scripts/indexnow.sh [url ...]
# With no arguments, pings https://firstdeploy.ai/ and https://firstdeploy.ai/deploy/
# (one GET for the first URL, then a batch POST of the full list).
# Expect HTTP 200 or 202.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEY_FILE=""
for f in "$ROOT"/site/*.txt; do
  [[ -f "$f" ]] || continue
  base="$(basename "$f" .txt)"
  if [[ "$base" =~ ^[0-9a-f]{32}$ ]]; then
    KEY_FILE="$f"
    break
  fi
done
if [[ -z "$KEY_FILE" ]]; then
  echo "IndexNow key file not found in site/ (expected one 32-character lowercase hex .txt file)." >&2
  exit 1
fi
KEY="$(basename "$KEY_FILE" .txt)"
FILE_BODY="$(tr -d '\n' < "$KEY_FILE")"
if [[ "$FILE_BODY" != "$KEY" ]]; then
  echo "IndexNow key file contents do not match its filename." >&2
  exit 1
fi

HOST="firstdeploy.ai"
KEY_LOCATION="https://${HOST}/${KEY}.txt"
if [[ "$#" -eq 0 ]]; then
  set -- "https://${HOST}/" "https://${HOST}/deploy/"
fi

python3 - "$HOST" "$KEY" "$KEY_LOCATION" "$@" <<'PY'
import json, sys, urllib.parse, urllib.request

host, key, key_location, *urls = sys.argv[1:]
first = "https://api.indexnow.org/indexnow?url=" + urllib.parse.quote(urls[0], safe="") + "&key=" + urllib.parse.quote(key, safe="")
with urllib.request.urlopen(first, timeout=30) as res:
    print("GET", res.status)
    if res.status not in (200, 202):
        raise SystemExit(f"IndexNow GET returned {res.status}")

body = json.dumps({
    "host": host,
    "key": key,
    "keyLocation": key_location,
    "urlList": urls,
}).encode()
req = urllib.request.Request(
    "https://api.indexnow.org/indexnow",
    data=body,
    headers={"Content-Type": "application/json; charset=utf-8"},
    method="POST",
)
with urllib.request.urlopen(req, timeout=30) as res:
    print("POST", res.status)
    if res.status not in (200, 202):
        raise SystemExit(f"IndexNow POST returned {res.status}")
PY
