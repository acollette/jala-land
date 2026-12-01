#!/bin/sh
# Run by the owner, while the signer runs, to accept the contracts of setup/book.json into every team's book:
#   sh ~/Documents/jala-land/setup/book.sh
# Accepting is the owner's own route (signer/README.md); one already accepted is accepted again, harmlessly. The owner's
# token goes to curl through its standard input, never on the command line, which the Jala account can read.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LAND="${JALA_LAND:-/Users/Shared/jala-land/land}"
TOKEN="$HOME/.jala-land-owner/signer/tokens/owner.token"
SIGNER="${JALA_SIGNER_URL:-http://127.0.0.1:9470}"

[ -r "$TOKEN" ] || { echo "no owner token at $TOKEN: run setup/signer.sh first" >&2; exit 1; }

# One line per team of the land's facts and contract of the book: what it is, a tab, the request's body.
node -e '
  const fs = require("node:fs"), [facts, book] = process.argv.slice(1).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
  for (const t of facts.teams) for (const c of book.contracts) console.log(`${t.id}, ${c.chain}, ${c.label}\t${JSON.stringify({ team: t.id, ...c })}`);
' "$LAND/facts.json" "$ROOT/setup/book.json" | while IFS="$(printf '\t')" read -r WHAT BODY; do
  ANSWER="$({ printf 'Authorization: Bearer '; cat "$TOKEN"; } | curl -s -H @- -H 'content-type: application/json' -d "$BODY" "$SIGNER/v1/owner/accept")"
  echo "$WHAT: $ANSWER"
done
