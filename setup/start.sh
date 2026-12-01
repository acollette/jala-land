#!/bin/sh
# Starts everything that runs all day, in this one terminal, from the owner's account:
#   sh ~/Documents/jala-land/setup/start.sh
# The signer, the judge and the map run as the owner; the launcher runs in the jala account through sudo, which asks
# the owner's password once at the start. Each line of output is prefixed with the part that wrote it. The Mac stays
# awake while it runs. Ctrl-C stops all four.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LAND="/Users/Shared/jala-land/land"
LAUNCHER="/Users/Jala/jala-land/launcher/src/main.mjs"

sudo -v

# Ctrl-C reaches every part, since they share this script's process group; this only makes sure none is left behind.
trap 'trap - INT TERM EXIT; kill 0 2>/dev/null' INT TERM EXIT

caffeinate -is -w $$ &

run() {
  NAME="$1"; shift
  ( "$@" 2>&1 | sed -l "s/^/[$NAME] /" ) &
}

run signer sh -c "cd '$ROOT/signer' && exec pnpm start"
# The judge reads the signer at once; it waits until the signer answers (any HTTP status), a minute at most.
SIGNER_PORT="$(node -p "require('$HOME/.jala-land-owner/signer/config.json').port")"
i=0
until curl -s -o /dev/null "http://127.0.0.1:$SIGNER_PORT/"; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then echo "[start] the signer does not answer after a minute; starting the rest anyway"; break; fi
  sleep 1
done
run judge sh -c "cd '$ROOT/judge' && exec pnpm start"
run map node "$ROOT/world/server.mjs" --land "$LAND"
run launcher sudo -iu jala node "$LAUNCHER" run

echo "[start] the land is running: the map is at http://127.0.0.1:4100. Ctrl-C stops everything."
wait
