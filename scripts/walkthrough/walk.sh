#!/bin/bash
# Usage: walk.sh <session-name> '<action json>' ['<action json>' ...]
#   Adds the actions to the session, replays it in the real app, and copies the new screenshots
#   to $WALK_SHARE/<session>/ (default: /tmp/walk-share).
# Start over with a new session name. See driver.cjs for the actions.
set -e
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
S="$1"; shift
DIR="${WALK_ROOT:-/tmp/walk}/$S"
SHARE="${WALK_SHARE:-/tmp/walk-share}/$S"
mkdir -p "$DIR/shots" "$SHARE"
for a in "$@"; do printf '%s\n' "$a" >> "$DIR/actions.jsonl"; done
BEFORE=$(ls "$DIR/shots" | wc -l)
cd "$ROOT"
WALK_DIR="$DIR" WALK_NEW="$#" TMPDIR=/tmp LD_LIBRARY_PATH="$HOME/debs/root/usr/lib/x86_64-linux-gnu" timeout 170 xvfb-run -a -s "-screen 0 1500x1000x24" ./node_modules/.bin/electron --no-sandbox scripts/walkthrough/driver.cjs 2>&1 \
  | grep -a -E "^(>|SCREENSHOT|FILE PICKER|FOLDER PICKER|SAVE DIALOG|MESSAGE BOX|ERROR BOX|FOLDER WINDOW|WEB BROWSER|THE APP|FILES IN|\(|driver error)" || true
for f in $(ls "$DIR/shots" | tail -n +$((BEFORE + 1))); do cp "$DIR/shots/$f" "$SHARE/$f"; echo "copied $SHARE/$f"; done
