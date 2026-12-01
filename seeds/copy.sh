#!/bin/sh
# Makes a team's seed, or the judge's frozen copy, from mm-new. It only reads mm-new: the list of files comes from git's
# index (read with optional locks off, so not even the index's stat cache is refreshed), and rsync copies from it, never
# to it. Only tracked files are copied, so the .env, data/, node_modules and anything else git ignores never leave mm-new.
#
#   sh seeds/copy.sh amm      <target folder>
#   sh seeds/copy.sh lending  <target folder>
#   sh seeds/copy.sh frozen   seeds/frozen
set -eu

SRC="${JALA_SEED_SOURCE:-$HOME/Documents/mm-new}"
TEAM="${1:?team: amm, lending or frozen}"
DEST="${2:?target folder}"

case "$DEST" in
  "$SRC"|"$SRC"/*) echo "the target is inside mm-new: refused" >&2; exit 1 ;;
esac
if [ -e "$DEST" ] && [ -n "$(ls -A "$DEST" 2>/dev/null)" ]; then
  echo "$DEST is not empty: refused (a seed is made once)" >&2; exit 1
fi

# What both seeds take: the workspace's own files and the shared packages, without the front kit and the Ledger loop.
SHARED='^(package\.json|pnpm-workspace\.yaml|pnpm-lock\.yaml|tsconfig\.base\.json|tsconfig\.json|vitest[^/]*\.ts|\.npmrc|\.nvmrc|\.gitignore)$
^packages/(registry|chain|sign|hedges|bridges|nav|db|alerts|serve)/
^scripts/(check-modular\.sh|modular-allow\.txt|shared-allow\.txt)$'

case "$TEAM" in
  amm)
    KEEP="$SHARED
^markets/(math|protocols|market|bot|cli)/
^research/
^infra/postgres/init/
^docs/(00-plan\.md|decisions\.md|scoring\.md|research/)
^CLAUDE\.md$" ;;
  lending)
    # markets/math comes along because packages/hedges imports it.
    KEEP="$SHARED
^markets/math/
^lending/(math|protocols|swaps|rewards|market|nav|bot|cli)/
^infra/postgres/(init|lending)/
^docs/lending/
^CLAUDE\.md$" ;;
  frozen)
    # The judge's copy of the desks' valuation code, the least it runs: the registry (chains, assets, price sources,
    # protocol contracts), @mm/chain (clients, balances, prices, logs), the return maths of packages/nav and the
    # concentrated-liquidity maths of markets/math. The rest of packages/nav needs the desks' database, hedge venues and
    # bridges, and the protocol adapters need the signing package: the judge reads positions itself (judge/README.md).
    KEEP='^packages/(registry|chain)/
^packages/nav/src/returns(\.test)?\.ts$
^markets/math/src/cl(\.test)?\.ts$' ;;
  *) echo "unknown target: $TEAM" >&2; exit 1 ;;
esac

LIST="$(mktemp)"
trap 'rm -f "$LIST"' EXIT
GIT_OPTIONAL_LOCKS=0 git -C "$SRC" ls-files | grep -E "$(printf '%s' "$KEEP" | paste -sd '|' -)" > "$LIST"

mkdir -p "$DEST"
rsync -a --files-from="$LIST" "$SRC/" "$DEST/"

# The desks' own documents are kept as the record of where the seed came from, apart from the team's own.
# The desks' README is not taken: it is their run-book (ports, keys, the droplet), which a team has no use for.
mkdir -p "$DEST/docs/origin"
for f in CLAUDE.md README.md; do
  [ -f "$DEST/$f" ] && mv "$DEST/$f" "$DEST/docs/origin/$f"
done
for f in 00-plan.md decisions.md scoring.md research lending; do
  [ -e "$DEST/docs/$f" ] && mv "$DEST/docs/$f" "$DEST/docs/origin/$f"
done

GIT_OPTIONAL_LOCKS=0 git -C "$SRC" rev-parse HEAD > "$DEST/docs/origin/COMMIT"
echo "$TEAM seed: $(wc -l < "$LIST" | tr -d ' ') files copied to $DEST from mm-new at $(cut -c1-7 "$DEST/docs/origin/COMMIT")"
