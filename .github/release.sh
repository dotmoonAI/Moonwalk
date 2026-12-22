#!/bin/bash
# Gathers the newest builds that passed all their tests, and lists them for the update button.
#   release.sh <folder>
set -euo pipefail
out=$1; mkdir -p "$out"; out=$(realpath "$out"); cd "$(dirname "$0")/.."
work=$(mktemp -d); list='{}'

# add <kind> <version> <file in $out>
add() { list=$(jq --arg k "$1" --arg v "$2" --arg f "$3" --arg s "$(sha256sum "$out/$3" | cut -d' ' -f1)" '.[$k] = { version: $v, file: $f, sha256: $s }' <<< "$list"); echo "$1 $2: $3, $(du -h "$out/$3" | cut -f1)"; }

# fetch <workflow> <artifact>: from its newest good run on main. Sets $version to what that run was built from.
fetch() {
  local run sha
  read -r run sha < <(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$1.yml/runs?branch=main&event=push&status=success&per_page=1" --jq '.workflow_runs[0] | "\(.id // "") \(.head_sha // "")"') || true
  [ -n "$run" ] && [ "$run" != null ] || { echo "$1: nothing good yet, so it is left out"; return 1; }
  local id; id=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$run/artifacts" --jq ".artifacts[] | select(.name == \"$2\" and (.expired | not)) | .id" | head -1)
  [ -n "$id" ] || { echo "$1: its file is gone, so it is left out"; return 1; }
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > "$work/$1.zip"
  mkdir -p "$work/$1"; unzip -qo "$work/$1.zip" -d "$work/$1"
  version=$(gh api "repos/$GITHUB_REPOSITORY/contents/app/Cargo.toml?ref=$sha" --jq .content | base64 -d | sed -n 's/^version = "\(.*\)"/\1/p' | head -1)
}

if fetch windows Moonwalk; then cp "$(find "$work/windows" -name '*.exe' | head -1)" "$out/Moonwalk.exe"; add windows "$version" Moonwalk.exe; fi
if fetch linux Moonwalk-Linux; then
  # Packed tighter than the builder does it.
  dpkg-deb -R "$(find "$work/linux" -name '*.deb' | head -1)" "$work/deb"
  dpkg-deb --root-owner-group -Zxz -z9 -Sextreme -b "$work/deb" "$out/Moonwalk.deb" > /dev/null
  add linux "$version" Moonwalk.deb
fi
if fetch mac Moonwalk-Mac; then cp "$(find "$work/mac" -name '*.zip' -o -name '*.dmg' | head -1)" "$out/Moonwalk-Mac.zip" && add mac "$version" Moonwalk-Mac.zip; fi
# The phone's app is signed by hand, so it is already here.
if [ -f android/release/Moonwalk.apk ]; then cp android/release/Moonwalk.apk "$out/"; add android "$(cat android/release/version)" Moonwalk.apk; fi

jq . <<< "$list" > "$out/versions.json"
