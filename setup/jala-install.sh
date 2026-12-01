#!/bin/sh
# Run inside the jala account, after the owner ran setup/handoff.sh:
#   sudo -iu jala sh /Users/Shared/jala-land/handoff/jala-install.sh
#
# It takes the handoff into this account's own layout:
#   ~/jala-land/launcher/, ~/jala-land/land/   the launcher and the land's code (brought up to date each time)
#   ~/teams/<team>/                            each team's repository: made once, then the team's own and never
#                                              touched again, whatever the handoff holds
# The launcher runs on its defaults (launcher/config.example.json) with the owner's choices over them, the handoff's
# launcher.json (the repository's setup/launcher.json), installed as ~/.jala-land/launcher/config.json each time. Then it runs the launcher's doctor (one tiny real session) and prints the
# command that starts the launcher. It can be run again at any time. It touches nothing outside this account's home.
set -eu

# By its number: the account's name is spelt "Jala", and a comparison of names would mind the case.
[ "$(id -u)" = "$(id -u jala)" ] || { echo "Run this as the jala account: sudo -iu jala sh $0" >&2; exit 1; }

SHARED="${JALA_SHARED:-/Users/Shared/jala-land}"
HANDOFF="$SHARED/handoff"
LAND="$SHARED/land"
CODE="$HOME/jala-land"
TEAMS="$HOME/teams"
PRIVATE="$HOME/.jala-land"
export PATH="$HOME/.local/bin:$HOME/.local/node/bin:$PATH"

[ -d "$HANDOFF/launcher/src" ] && [ -d "$HANDOFF/land" ] || { echo "there is no handoff in $HANDOFF: the owner runs setup/handoff.sh first" >&2; exit 1; }
[ -r "$LAND/facts.json" ] || { echo "the land's facts are not readable: $LAND/facts.json" >&2; exit 1; }

# pnpm, this account's own, at the version the launcher's package.json names (the teams' seeds name the same): the
# sessions and the programs find it on the launcher's path, and with the version already right it never downloads
# another inside a sandbox, where it could not write it.
PNPM="$(node -p 'require(process.argv[1]).packageManager.split("@")[1]' "$HANDOFF/launcher/package.json")"
if [ "$("$HOME/.local/bin/pnpm" --version 2>/dev/null)" != "$PNPM" ]; then
  echo "== pnpm $PNPM, into $HOME/.local/bin"
  rm -f "$HOME/.local/bin/pnpm" "$HOME/.local/bin/pnpx"
  npm install --global --prefix "$HOME/.local" --ignore-scripts --no-fund --no-audit "pnpm@$PNPM"
fi
for TOOL in node pnpm git rsync claude; do
  command -v "$TOOL" >/dev/null 2>&1 || { echo "$TOOL is missing in this account: run setup/jala-account.sh first" >&2; exit 1; }
done

# The launcher and the land's code: replaced by the handoff's, so that an update is one more run of this script.
# The launcher's one dependency, srt (the sandbox the teams' programs run in), is installed here from its lockfile;
# pnpm leaves it as it is when nothing changed.
mkdir -p "$CODE/launcher" "$CODE/land" "$TEAMS" "$PRIVATE/launcher"
chmod 700 "$PRIVATE"
install -m 600 "$HANDOFF/launcher.json" "$PRIVATE/launcher/config.json"
rsync -a --delete --exclude 'node_modules' "$HANDOFF/launcher/" "$CODE/launcher/"
rsync -a --delete "$HANDOFF/land/" "$CODE/land/"
( cd "$CODE/launcher" && pnpm install --frozen-lockfile )
echo "the launcher: $CODE/launcher"

# How the land calls the team whose repository is this folder (the git author of its first commit).
team_name() {
  node -e '
    const facts = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    const team = facts.teams.find((t) => require("node:path").basename(t.repository) === process.argv[2]);
    process.stdout.write(team ? team.name : process.argv[2]);
  ' "$LAND/facts.json" "$1"
}

# Each team's repository. One that exists is the team's own: it is never overwritten.
for SOURCE in "$HANDOFF"/teams/*/; do
  [ -d "$SOURCE" ] || continue
  NAME="$(basename "$SOURCE")"
  REPOSITORY="$TEAMS/$NAME"
  if [ -e "$REPOSITORY" ]; then
    echo "kept as it is: $REPOSITORY"
  else
    # Copied whole under another name first, so that a copy cut short is never taken for a repository.
    rm -rf "$REPOSITORY.incoming"
    rsync -a "$SOURCE" "$REPOSITORY.incoming/"
    mv "$REPOSITORY.incoming" "$REPOSITORY"
    echo "made: $REPOSITORY"
  fi
  if [ ! -d "$REPOSITORY/.git" ]; then
    git -C "$REPOSITORY" init -q
    git -C "$REPOSITORY" config user.name "$(team_name "$NAME")"
    git -C "$REPOSITORY" config user.email "$NAME@jala-land.invalid"
    git -C "$REPOSITORY" add -A
    git -C "$REPOSITORY" commit -q -m "The seed: the team's repository as it was handed over"
    echo "  a git repository, with its first commit"
  fi
  if [ -f "$REPOSITORY/package.json" ] && [ ! -d "$REPOSITORY/node_modules" ]; then
    ( cd "$REPOSITORY" && pnpm install --frozen-lockfile )
  fi
done

# Every team of the land must now have its repository where the land's facts say it is.
node -e '
  const fs = require("node:fs"), facts = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  const missing = facts.teams.filter((t) => !fs.existsSync(t.repository));
  for (const t of missing) console.error(`no repository for ${t.id}: the facts say ${t.repository}`);
  process.exit(missing.length ? 1 : 0);
' "$LAND/facts.json"

echo
echo "== The doctor (it runs one tiny real session)"
if ! node "$CODE/launcher/src/main.mjs" doctor; then
  echo >&2
  echo "The doctor found something wrong: do not start the launcher. Tell Claude what it printed." >&2
  exit 1
fi

echo
echo "Ready. The launcher is started with:"
echo "  sudo -iu jala node $CODE/launcher/src/main.mjs run"
