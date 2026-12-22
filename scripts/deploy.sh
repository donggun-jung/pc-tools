#!/usr/bin/env bash
# pc-tools page deploy — sync site/ to the VPS ro-mount (idempotent, no container restart needed).
# Usage: scripts/deploy.sh          (from repo root)
# Requires: ssh alias `tgbot`, rsync. Server dir is the nginx ro bind-mount source.
# Stops unless the tree is clean and HEAD is the latest origin/main; prints what the sync would delete.
# Adding or releasing a tool does NOT need this: the page reads catalog.json from GitHub at runtime.
# Run it only when site/ itself changes (layout, copy) — and keep site/catalog.json in sync with
# the root catalog.json first (it is the fallback the page uses when GitHub is unreachable).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f site/index.html ] || { echo "site/index.html not found — run from repo root"; exit 1; }
node tests/site-app.test.js >/dev/null || { echo "site tests failed — run: node tests/site-app.test.js"; exit 1; }
cmp -s catalog.json site/catalog.json || { echo "site/catalog.json differs from catalog.json — copy it first"; exit 1; }
# Deploy only what is merged: a clean tree whose HEAD is the latest origin/main.
git fetch -q origin
# Each lookup must succeed on its own; a failed or empty answer stops the deploy.
STATUS=$(git status --porcelain) || { echo "git status failed — cannot tell whether the tree is clean"; exit 1; }
HEAD_SHA=$(git rev-parse --verify HEAD) || { echo "git rev-parse HEAD failed"; exit 1; }
MAIN_SHA=$(git rev-parse --verify origin/main) || { echo "git rev-parse origin/main failed"; exit 1; }
[ -n "$HEAD_SHA" ] && [ -n "$MAIN_SHA" ] || { echo "empty commit id from git rev-parse"; exit 1; }
[ -z "$STATUS" ] || { echo "working tree has uncommitted or untracked changes — commit or clean them first"; exit 1; }
[ "$HEAD_SHA" = "$MAIN_SHA" ] || { echo "HEAD is not origin/main — check out the latest main first"; exit 1; }
DEST=tgbot:/opt/pc-tools/site/
RSYNC=(rsync -rlc --delete --exclude '.DS_Store')
echo "--- files the sync would delete on the server ---"
"${RSYNC[@]}" -n --itemize-changes site/ "$DEST" | awk '/^\*deleting/ {sub(/^\*deleting +/, ""); print; n++} END {if (!n) print "(none)"}'
"${RSYNC[@]}" -v site/ "$DEST"
echo "--- verify ---"
curl -s -o /dev/null -w "root:    %{http_code}\n" https://tools.jdg.dev/
curl -s -o /dev/null -w "health:  %{http_code}\n" https://tools.jdg.dev/health
curl -s -o /dev/null -w "catalog: %{http_code}\n" https://tools.jdg.dev/catalog.json
curl -s -o /dev/null -w "app.js:  %{http_code}\n" https://tools.jdg.dev/app.js
