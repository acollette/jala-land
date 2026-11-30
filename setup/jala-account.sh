#!/bin/sh
# Run ONCE, inside the jala account:   sudo -iu jala sh /Users/Shared/jala-land/jala-account.sh
# It gives the agents' account its own tools (the owner's live in his home, which this account cannot read) and logs
# it in to the owner's Claude subscription. It touches nothing outside this account's home.
set -eu

[ "$(id -u)" = "$(id -u jala)" ] || { echo "Run this as the jala account: sudo -iu jala sh $0" >&2; exit 1; }

NODE=v22.16.0
ARCH=arm64
PNPM=11.25.0

mkdir -p "$HOME/.local/bin" "$HOME/.local/opt" "$HOME/.jala-land"
chmod 700 "$HOME/.jala-land"

# The path, for login shells and for the launcher's plain ones.
LINE='export PATH="$HOME/.local/bin:$HOME/.local/node/bin:$PATH"'
for f in "$HOME/.zshenv" "$HOME/.profile"; do
  grep -qxF "$LINE" "$f" 2>/dev/null || echo "$LINE" >> "$f"
done
export PATH="$HOME/.local/bin:$HOME/.local/node/bin:$PATH"

if [ ! -x "$HOME/.local/node/bin/node" ]; then
  echo "== Node $NODE (checked against nodejs.org's published checksums)"
  T="$(mktemp -d)"; cd "$T"
  curl -fsSLO "https://nodejs.org/dist/$NODE/node-$NODE-darwin-$ARCH.tar.xz"
  curl -fsSLO "https://nodejs.org/dist/$NODE/SHASUMS256.txt"
  grep " node-$NODE-darwin-$ARCH.tar.xz\$" SHASUMS256.txt | shasum -a 256 -c -
  tar -xJf "node-$NODE-darwin-$ARCH.tar.xz" -C "$HOME/.local/opt"
  ln -sfn "$HOME/.local/opt/node-$NODE-darwin-$ARCH" "$HOME/.local/node"
  cd "$HOME"; rm -rf "$T"
fi
echo "node $(node --version)"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "== pnpm $PNPM"
  corepack enable --install-directory "$HOME/.local/bin"
  corepack prepare "pnpm@$PNPM" --activate
fi
echo "pnpm $(pnpm --version)"

if ! command -v claude >/dev/null 2>&1; then
  echo "== Claude Code (Anthropic's installer)"
  curl -fsSL https://claude.ai/install.sh | bash
fi
echo "claude $(claude --version)"

# The subscription, never the API: a key in the environment would bill the API instead.
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN || true

TOKEN_FILE="$HOME/.jala-land/claude-token"
works() { CLAUDE_CODE_OAUTH_TOKEN="$(cat "$TOKEN_FILE")" claude -p "Reply with the single word: ready" --model haiku; }

# A token kept from an earlier run that does not work (copied wrongly, expired) is thrown away and asked again.
if [ -s "$TOKEN_FILE" ] && ! works >/dev/null 2>&1; then rm -f "$TOKEN_FILE"; fi

if [ ! -s "$TOKEN_FILE" ]; then
  echo
  echo "== Logging in to your Claude subscription"
  echo "Claude will show a link. Open it in your own browser, approve, and follow what it says."
  echo "At the end it prints a long token: copy all of it, even where the window breaks it over two lines."
  echo
  claude setup-token
  echo
  echo "Paste the token here, then press Enter TWICE (it will not be shown):"
  # The window often breaks the token over several lines: every line up to an empty one is taken, and joined.
  stty -echo; TOKEN=""
  while IFS= read -r PART; do
    [ -n "$PART" ] || break
    TOKEN="$TOKEN$PART"
  done
  stty echo; echo
  TOKEN="$(printf '%s' "$TOKEN" | tr -d '[:space:]')"
  [ -n "$TOKEN" ] || { echo "no token given; run this script again" >&2; exit 1; }
  ( umask 077; printf '%s' "$TOKEN" > "$TOKEN_FILE" )
fi

echo "== A first word from Claude, on the subscription"
if ! works; then
  rm -f "$TOKEN_FILE"
  echo "That token does not work, so it was not kept. Run this script again and paste the whole token." >&2
  exit 1
fi
echo
echo "Done. Tell Claude in your own session that the jala account is set up."
