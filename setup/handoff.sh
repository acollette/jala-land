#!/bin/sh
# Run by the owner, as himself (no sudo):   sh ~/Documents/jala-land/setup/handoff.sh
#
# The jala account cannot read the owner's home, so what it needs is put where both accounts can go:
#   /Users/Shared/jala-land/land/      the land's DATA: facts.json from here; later state.json (written by the
#                                      launcher) and orders.jsonl (written by the owner's map)
#   /Users/Shared/jala-land/handoff/   a copy of launcher/, of land/'s code and of each team's folder, for
#                                      setup/jala-install.sh to take into the jala account
# It changes nothing in this repository and can be run again at any time: the land's facts and the handoff are
# brought up to date, and nothing the launcher or the map wrote in the land's folder is touched.
set -eu

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SHARED="${JALA_SHARED:-/Users/Shared/jala-land}"
LAND="$SHARED/land"
HANDOFF="$SHARED/handoff"
GROUP=staff   # both accounts are in it

[ "$(id -u)" != 0 ] || { echo "run this as yourself, without sudo" >&2; exit 1; }
[ -f "$REPO/land/facts.json" ] && [ -d "$REPO/launcher/src" ] || { echo "this is not the Jala Land repository: $REPO" >&2; exit 1; }

# The land's data folder: both accounts write there (the launcher its state, the map its orders), and what one
# creates the other can read (the folder's group is kept by what is made in it). The sticky bit keeps each file to
# its maker: the jala account can neither replace nor remove the owner's files here (the facts, the orders, the
# judge's and the signer's), only its own.
mkdir -p "$LAND"
chgrp "$GROUP" "$LAND"
chmod 3775 "$LAND"
cp "$REPO/land/facts.json" "$LAND/facts.json"
chmod 644 "$LAND/facts.json"
echo "the land: $LAND (facts.json is this repository's)"

# The handoff: the launcher (without what is installed: the jala account installs it from the lockfile), the land's
# code (its facts and its state are data, and stay in the folder above), and the teams' folders as they are, without
# what is installed, generated or secret.
mkdir -p "$HANDOFF/launcher" "$HANDOFF/land" "$HANDOFF/teams"
rsync -a --delete --exclude '*.test.mjs' --exclude '.DS_Store' --exclude 'node_modules' "$REPO/launcher/" "$HANDOFF/launcher/"
rsync -a --delete --exclude '*.test.mjs' --include '*.mjs' --include 'package.json' --include 'README.md' --exclude '*' "$REPO/land/" "$HANDOFF/land/"
for TEAM in "$REPO"/teams/*/; do
  [ -d "$TEAM" ] || continue
  NAME="$(basename "$TEAM")"
  rsync -a --delete \
    --exclude 'node_modules' --exclude '.git' --exclude '.DS_Store' --exclude '*.log' \
    --exclude '.env' --exclude '.env.*' --exclude 'secrets' --exclude '.fake-claude.*' \
    "$TEAM" "$HANDOFF/teams/$NAME/"
  echo "handed over: teams/$NAME"
done
cp "$REPO/setup/jala-install.sh" "$HANDOFF/jala-install.sh"
# The owner's choices over the launcher's defaults (the models, for one): the install makes it the launcher's config.json.
cp "$REPO/setup/launcher.json" "$HANDOFF/launcher.json"

# Readable by the jala account, and by nobody outside the two.
chgrp -R "$GROUP" "$HANDOFF"
chmod -R u+rwX,g+rX,g-w,o-rwx "$HANDOFF"
echo "the handoff: $HANDOFF"
echo
echo "Next, the install inside the jala account:"
echo "  sudo -iu jala sh $HANDOFF/jala-install.sh"
