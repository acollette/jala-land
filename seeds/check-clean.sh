#!/bin/sh
# Fails if a team's folder still names anything the live desks use (CLAUDE.md rule 2). docs/origin is the desks' own
# documents, kept as a record, and is not searched; neither are node_modules and the lockfile.
#
#   sh seeds/check-clean.sh <team folder>
set -eu
DIR="${1:?team folder}"

# One pattern per line: the desks' database, keys, chat, ports and droplet, and the paths of the owner's projects.
PATTERNS='(^|[^0-9])5441([^0-9]|$)
postgres://mm:mm@
mm-postgres
^name: mm$
\.mm-desk
mm-desk-(hl-agent|recentre|backups)
com\.mm-desk
MM_DROPLET
droplet
[Tt]elegram
(^|[^0-9])(9150|9151|9160|9161|5175|5176)([^0-9]|$)
Documents/(mm|mm-new|caravel)
nine-labs
check-no-keys'

printf '%s\n' "$PATTERNS" | while IFS= read -r p; do
  hits="$(grep -rnE --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=origin \
    --exclude=pnpm-lock.yaml -e "$p" "$DIR" 2>/dev/null | head -5 || true)"
  if [ -n "$hits" ]; then
    echo "still there: $p"
    echo "$hits" | sed 's/^/    /'
    echo x >> "$DIR/.check-clean.failed"
  fi
done

if [ -f "$DIR/.check-clean.failed" ]; then
  rm -f "$DIR/.check-clean.failed"
  echo "not clean" >&2
  exit 1
fi
echo "clean: $DIR names nothing of the live desks"
