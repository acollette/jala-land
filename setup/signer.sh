#!/bin/sh
# Run by the owner, as himself (no sudo), after setup/handoff.sh:
#   sh ~/Documents/jala-land/setup/signer.sh [0xYourOwnAddress]
#
# It prepares the owner's side of the signer, all in one private folder:
#   ~/.jala-land-owner/rpc.json              the RPC address of each chain, shared with the judge (from
#                                            setup/rpc.example.json when absent; edit it to use nodes of your own)
#   ~/.jala-land-owner/signer/config.json    the signer's own settings: port, your address, passphrase source
#   ~/.jala-land-owner/signer/keys/          one sealed key per team of the land's facts
#   ~/.jala-land-owner/signer/tokens/        owner.token and <team>.token
#   ~/.jala-land-owner/signer/state/         the books, the pauses and the journals (made by the signer)
# Each key's passphrase goes in your Keychain (service jala-land-signer, account = the team's id), typed by you.
# Each team's token, and only its own, goes into the Jala account: /Users/Jala/.jala-land/signer/<team>.token, owned
# by Jala, mode 600, in the folder its agents' sandbox cannot read. That step asks your password (sudo).
#
# Your address (where the funds you order back go) is the argument, or asked for; it is never guessed. It can be run
# again at any time: nothing that exists is replaced (a key, a passphrase, a token, rpc.json), except your address
# when you give one, and the teams' token files on the Jala side, which are copied again.
set -eu
umask 077

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SIGNER="$REPO/signer"
LAND="${JALA_LAND:-/Users/Shared/jala-land/land}"
OWNER_DIR="$HOME/.jala-land-owner"
OWN="$OWNER_DIR/signer"
SERVICE=jala-land-signer
# The agents' account, by its number: its name is spelt "Jala", and a comparison of names would mind the case.
JALA_UID=502
JALA_HOME=/Users/Jala
JALA_TOKENS="$JALA_HOME/.jala-land/signer"

die() { echo "$*" >&2; exit 1; }
# Every command that changes something is shown before it runs.
run() { echo "+ $*"; "$@"; }

[ "$(id -u)" != 0 ] || die "run this as yourself, without sudo"
[ "$(id -u)" != "$JALA_UID" ] || die "run this in your own account, not in the Jala account"
[ -r "$LAND/facts.json" ] || die "the land's facts are not at $LAND/facts.json: run setup/handoff.sh first"
[ -d "$JALA_HOME" ] && [ "$(stat -f %u "$JALA_HOME")" = "$JALA_UID" ] || die "$JALA_HOME is not the home of uid $JALA_UID: make the Jala account first"
for TOOL in node pnpm openssl security; do command -v "$TOOL" >/dev/null 2>&1 || die "$TOOL is missing"; done
[ -x "$SIGNER/node_modules/.bin/tsx" ] || (cd "$SIGNER" && run pnpm install --frozen-lockfile)

TEAMS="$(node -e 'for (const t of JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).teams) console.log(t.id)' "$LAND/facts.json")"
[ -n "$TEAMS" ] || die "the land's facts name no team"
echo "the teams of the land: $(echo $TEAMS)"

echo
echo "== The owner's folder"
run mkdir -p "$OWN/tokens"
run chmod 700 "$OWNER_DIR" "$OWN" "$OWN/tokens"
if [ -f "$OWNER_DIR/rpc.json" ]; then echo "kept as it is: $OWNER_DIR/rpc.json"; else run cp "$REPO/setup/rpc.example.json" "$OWNER_DIR/rpc.json"; fi

echo
echo "== Your address"
ADDRESS="${1:-}"
if [ -z "$ADDRESS" ] && [ ! -f "$OWN/config.json" ]; then
  printf 'Your own address, where the funds you order back from a team go (0x...): '
  read -r ADDRESS
fi
if [ -n "$ADDRESS" ]; then
  echo "$ADDRESS" | grep -Eq '^0x[0-9a-fA-F]{40}$' || die "not an address: $ADDRESS"
  # The example's settings, or the ones already there, with this address. The signer checks the whole file below.
  echo "+ write $OWN/config.json with the owner $ADDRESS"
  node -e '
    const fs = require("node:fs"), [file, example, owner] = process.argv.slice(1);
    const config = JSON.parse(fs.readFileSync(fs.existsSync(file) ? file : example, "utf8"));
    fs.writeFileSync(file, `${JSON.stringify({ ...config, owner }, null, 2)}\n`, { mode: 0o600 });
  ' "$OWN/config.json" "$SIGNER/config.example.json" "$ADDRESS"
else
  echo "kept as it is: $OWN/config.json"
fi

echo
echo "== The passphrases, in your Keychain"
for TEAM in $TEAMS; do
  # Without -w this reads the item's name only, never the passphrase.
  if security find-generic-password -s "$SERVICE" -a "$TEAM" >/dev/null 2>&1; then
    echo "kept as it is: the passphrase of $TEAM"
  else
    echo "Type the passphrase of $TEAM's key, 16 characters or more, twice. If its key exists already, type the one"
    echo "it was made with. Keep a copy apart from the keys: without it the key opens nothing."
    # -w last: security asks for it, so it appears neither in the shell's history nor in the list of processes.
    run security add-generic-password -s "$SERVICE" -a "$TEAM" -w
  fi
done

echo
echo "== The keys (an existing key is never replaced)"
ADDRESSES=""
for TEAM in $TEAMS; do
  echo "+ newkey $TEAM"
  LINE="$(cd "$SIGNER" && node_modules/.bin/tsx src/newkey.ts "$TEAM" --owner-dir "$OWNER_DIR" --land "$LAND")" || {
    echo "If the passphrase is too short or mistyped and $TEAM has no key yet, remove it and run this again:" >&2
    echo "  security delete-generic-password -s $SERVICE -a $TEAM" >&2
    exit 1
  }
  echo "$LINE"
  ADDRESSES="$ADDRESSES  $LINE
"
done

echo
echo "== The tokens (an existing token is kept)"
for NAME in owner $TEAMS; do
  FILE="$OWN/tokens/$NAME.token"
  if [ -s "$FILE" ]; then echo "kept as it is: $FILE"; else echo "+ openssl rand -hex 32 > $FILE"; openssl rand -hex 32 > "$FILE"; fi
  run chmod 600 "$FILE"
done

echo
echo "== Each team's token into the Jala account (sudo asks your password)"
run sudo install -d -o "$JALA_UID" -g staff -m 700 "$JALA_HOME/.jala-land" "$JALA_TOKENS"
for TEAM in $TEAMS; do
  run sudo install -o "$JALA_UID" -g staff -m 600 "$OWN/tokens/$TEAM.token" "$JALA_TOKENS/$TEAM.token"
done

echo
echo "Done. Back up $OWN/keys and the passphrases, in two different places: the funds are lost if either is lost."
echo
echo "The teams' addresses, to fund on the chains of the land:"
printf '%s' "$ADDRESSES"
echo
echo "Start the signer in a terminal of your own session (the Keychain opens there), and leave it running:"
echo "  cd $SIGNER && pnpm start"
