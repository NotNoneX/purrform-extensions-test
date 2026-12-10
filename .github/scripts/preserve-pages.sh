#!/usr/bin/env bash
# 把已发布的一份目录，以及它旁边的 stats.json 和 icons/，放进目标路径。
# 这样这次 Pages 部署不会把另一份目录冲掉。目录 404 且允许缺失时只是跳过。
#
#   bash .github/scripts/preserve-pages.sh <catalog-url> <dest-catalog-path> <allow-missing>
set -euo pipefail

url="${1:?usage: preserve-pages.sh <catalog-url> <dest> <allow-missing>}"
dest="${2:?}"
allow_missing="${3:-true}"

if [[ ! "$url" =~ ^https:// ]]; then
  echo "::error::catalog url must be https"; exit 1
fi

mkdir -p "$(dirname "$dest")"
status="$(curl -sSL --retry 3 --max-time 30 -o "$dest" -w '%{http_code}' "$url" || true)"
if [[ "$status" == "404" && "$allow_missing" == "true" ]]; then
  echo "::notice::no catalog at ${url} yet"
  rm -f "$dest"
  exit 0
fi
if [[ "$status" != "200" ]]; then
  echo "::error::could not download ${url} (HTTP ${status:-none})"; exit 1
fi

base="${url%/*}"
dir="$(dirname "$dest")"
stats="${dir}/stats.json"
stats_status="$(curl -sSL --retry 3 --max-time 30 -o "$stats" -w '%{http_code}' "${base}/stats.json" || true)"
if [[ "$stats_status" != "200" ]]; then
  rm -f "$stats"
  echo "::notice::no stats.json beside ${url} (HTTP ${stats_status:-none})"
  exit 0
fi
if ! jq -e '.extensions | type == "object"' "$stats" >/dev/null 2>&1; then
  echo "::warning::stats.json beside ${url} is not usable; keeping the catalog only"
  rm -f "$stats"
  exit 0
fi

while IFS= read -r icon; do
  [[ -z "$icon" ]] && continue
  if [[ ! "$icon" =~ ^icons/[A-Za-z0-9._@+-]+$ ]]; then
    echo "::warning::skipping unexpected icon path ${icon}"
    continue
  fi
  mkdir -p "${dir}/$(dirname "$icon")"
  icon_status="$(curl -sSL --retry 3 --max-time 30 -o "${dir}/${icon}" -w '%{http_code}' "${base}/${icon}" || true)"
  if [[ "$icon_status" != "200" ]]; then
    echo "::warning::could not download ${base}/${icon} (HTTP ${icon_status:-none})"
    rm -f "${dir}/${icon}"
  fi
done < <(jq -r '(.extensions // {}) | to_entries[] | .value.icon // empty' "$stats" || true)
