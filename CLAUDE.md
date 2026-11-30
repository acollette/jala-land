# Jala Land: rules for working in this repo

Read docs/00-plan.md first, then docs/decisions.md: every decision the owner has made, one line each. Build on them;
do not re-decide them. When the owner decides something new, add its line to docs/decisions.md in the same change.

1. **Never write to ~/Documents/mm-new.** Not a file, not a git command that writes, not `pnpm install`, not a process
   started from it. It is read once by seeds/copy.sh and by nothing else. Never read its `.env`, `secrets/` or `data/`.
2. **Never use what the live desks use**: the Postgres on port 5441 or the Compose project `mm`, the databases `mm`
   and `lend`, `~/.mm-desk`, the Keychain services `mm-desk-*`, the desks' Telegram token and chat, the ports 9150,
   9160, 5175 and 5176, the variable `MM_DROPLET`.
3. **An agent never holds a key.** Only signer/ signs, and the teams' code reaches it over loopback.
4. **The judge's code is not the teams'.** Nothing under judge/ or seeds/frozen is copied from a team repository.
5. **An unknown figure is never zero.** It is null and shown as "–".

Style: as mm-new. TypeScript strict, ES modules with `.js` import suffixes, exact dependency versions, no lifecycle
scripts, tests beside the code, short comments that say why.
