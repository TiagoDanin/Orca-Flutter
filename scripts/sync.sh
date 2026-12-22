#!/usr/bin/env bash
# Fetches the upstream repos into .upstream/ and copies the files the plugin uses out of them.
# They are not submodules because Orca refuses to list a plugin whose tree has one; scripts/upstream.lock pins the commits.
# Usage: scripts/sync.sh [--no-update]   (--no-update copies from the pinned commits, without moving to upstream)
set -euo pipefail
cd "$(dirname "$0")/.."

LOCK=scripts/upstream.lock
pinned=""
while read -r name url sha; do
  dir=".upstream/$name"
  [ -d "$dir/.git" ] || git init -q "$dir"
  ref=HEAD
  [ "${1:-}" = "--no-update" ] && ref=$sha
  git -C "$dir" fetch -q --depth 1 "$url" "$ref"
  git -C "$dir" checkout -q --detach FETCH_HEAD
  pinned+="$name $url $(git -C "$dir" rev-parse HEAD)"$'\n'
done < <(tr -d '\r' < "$LOCK")
printf '%s' "$pinned" > "$LOCK"

D=.upstream/Dart-Code/extensions/dart/syntaxes
cp "$D/dart.json" syntaxes/dart.tmLanguage.json
cp "$D/dart.json.license" syntaxes/dart-LICENSE.txt
# syntaxes/language-configuration.json is ours: the Dart-Code one uses array surroundingPairs, which Orca rejects.
node scripts/sync-templates.mjs

orca plugin validate .
git status --short syntaxes templates "$LOCK"
