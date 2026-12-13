#!/usr/bin/env bash
# Build layouts/my-herdr.json = Herdr's current main layout + layout/additions.jq.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
HERDR_HOME="${HERDR_HOME:-$HOME/.config/herdr-app}"
NAME="${LAYOUT_NAME:-my-herdr}"
SRC="$HERDR_HOME/layouts/main.json"
OUT="${LAYOUT_OUT:-$HERDR_HOME/layouts/$NAME.json}"

[ -f "$SRC" ] || { echo "error: $SRC not found" >&2; exit 1; }
VERSION="$(herdr-app --version | awk '{print $NF}')"

# The temp file lives outside Herdr's watched folder, so Herdr never reads a
# half-written layout; a failed build leaves the current layout untouched.
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

jq -L "$REPO/layout" -f "$REPO/layout/additions.jq" "$SRC" \
  | jq --arg version "$VERSION" \
      '. + { title: "My Herdr", cloned_from: { name: "main", version: $version } }' \
  > "$TMP"

mv "$TMP" "$OUT"
trap - EXIT
echo "built $OUT from main ($VERSION)"
