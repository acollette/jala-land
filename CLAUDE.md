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

## Modular and simple, as in the owner's other repositories

Owner 2026-11-30: "all work we do here, the architecture and codebase should be as modular and simple/efficient as
possible."

6. **One part, one folder, one interface.** The signer, the judge, the launcher, the land's state and the map are each
   one folder with one way in. No part reads another's files or reaches into its code; they meet at the interface (the
   signer's routes, the land's state file, the orders file).
7. **A fact is written once.** A team, an island, an agent, a port, a shared path, a rule's threshold: one place holds
   it and the others read it from there. The facts of the land live in land/.
8. **Rules attach to a kind, never to a name.** Nothing branches on "amm" or "lending", on one island or one agent. A
   new team or a new island is a new entry in the one place that lists them; if adding it needs an edit elsewhere, the
   interface is missing something: extend the interface, do not add a branch.
9. **One pipeline, few declared facts.** Every team goes through the same steps (session, verdict, recap, night); what
   differs between teams is a short list of facts about the team. A special case is stated as a new fact in that list.
10. **Pure logic apart from I/O**, in small files that say what they are, with their tests beside them.

**Before a change is called done**, review the whole diff once more, as a reviewer would, and fix what it finds:
modularity (every piece in its one place, nothing written twice) and simplification with the behaviour unchanged
(reuse before rewriting, drop the copy, the dead branch, the unused parameter; prefer the shorter plain version). Say in
the report what this review changed, or that it found nothing.

Style: as mm-new. TypeScript strict, ES modules with `.js` import suffixes, exact dependency versions, no lifecycle
scripts, tests beside the code, short comments that say why.
