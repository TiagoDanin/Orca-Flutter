#!/usr/bin/env bash
# Rebuilds src/editor/codemirror.js (MIT) from scripts/codemirror-entry.js. Run after changing either file.
# Not minified: the plugin listing wants readable code.
set -euo pipefail
cd "$(dirname "$0")/.."

work=.upstream/codemirror
mkdir -p "$work"
cp scripts/codemirror-entry.js "$work/entry.js"
(
  cd "$work"
  npm install --no-audit --no-fund --ignore-scripts --no-package-lock \
    codemirror@6.0.2 @codemirror/state@6.7.6 @codemirror/view@6.44.3 @codemirror/language@6.13.1 \
    @codemirror/autocomplete@6.20.4 @codemirror/commands@6.11.2 @codemirror/lint@6.9.8 \
    @codemirror/legacy-modes@6.5.5 @lezer/highlight@1.2.5 esbuild@0.28.2
  npx esbuild entry.js --bundle --format=esm --legal-comments=inline --outfile=../../src/editor/codemirror.js
)
cp "$work/node_modules/codemirror/LICENSE" src/editor/codemirror-LICENSE.txt
