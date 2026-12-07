#!/usr/bin/env bash
# 每个打包文件建一个 GitHub Release：标签 `<id>@<version>`，单个
# 资源 `<id>-<version>.<ext>`。已有标签永不改动。若它已经
# 带着字节相同的资源（上次发布成功、但目录部署前失败），就复用；
# 其他已有标签会让任务失败。
#
#   GH_TOKEN=… bash .github/scripts/create-releases.sh <packages-dir>
set -euo pipefail

packages="${1:?usage: create-releases.sh <packages-dir>}"
export GH_REPO="${GITHUB_REPOSITORY:?}"
target="${GITHUB_SHA:?}"

release_one() {
  local file="$1" name id version tag existing
  name="$(basename "$file")"
  id="$(jq -r '.manifest.id' "$file")"
  version="$(jq -r '.manifest.version' "$file")"
  tag="${id}@${version}"
  if [[ "$name" != "${id}-${version}."* ]]; then
    echo "::error::${name} does not match ${tag}"; return 1
  fi
  if gh release view "$tag" --json tagName > /dev/null 2>&1; then
    existing="$(mktemp -d "${RUNNER_TEMP:-/tmp}/existing.XXXXXX")"
    gh release download "$tag" --pattern "$name" --dir "$existing"
    if cmp -s "$file" "${existing}/${name}"; then
      echo "::notice::${tag} already released with the same file; reusing it"
      rm -rf "$existing"
      return 0
    fi
    echo "::error::release ${tag} already exists with different content; bump the version"
    return 1
  fi
  gh release create "$tag" "$file" \
    --target "$target" \
    --title "$tag" \
    --notes "SHA-256: $(sha256sum "$file" | cut -d' ' -f1)" \
    --latest=false
  echo "released ${tag}"
}

shopt -s nullglob
files=("$packages"/*.purrext "$packages"/*.purrpop "$packages"/*.purrtheme)
if [[ "${#files[@]}" -eq 0 ]]; then
  echo "::error::no packages in ${packages}"; exit 1
fi
for file in "${files[@]}"; do
  release_one "$file"
done
