# Jala Land: the plan

Read docs/decisions.md with this. The plan says how the decisions are built; it decides nothing itself.

## 1. The rules that hold everywhere

1. **mm-new is never written.** Jala Land reads it once, to make the seeds, and never again. Nothing here uses its
   database (port 5441, databases `mm` and `lend`), its `.env`, its keys (`~/.mm-desk`, Keychain services `mm-desk-*`),
   its Telegram chat, its ports (9150, 9160, 5175, 5176) or its droplet.
2. **An agent never holds a key.** The signer holds the keys and runs under an account the agents cannot read.
3. **The judge is not the team's.** The figure that decides a positive day is computed by the judge, from the chain,
   with code the teams cannot edit.
4. **An unknown figure is never zero.** A value that could not be read is null; a day that could not be valued has no
   verdict and earns nothing.
5. **The owner is asked rarely and shortly.** A request is one line with its reason, in the map.

## 2. Three accounts on the Mac

| Account | Runs | Can reach |
| --- | --- | --- |
| the owner's | mm-new and his own work; the god's services: the signer, the judge, the map | everything of his own |
| `jala` (new) | the four agents, the two team repositories, the teams' bots, the launcher | only its own home, and the signer and the judge over loopback |

The owner's Documents folder is already closed to other accounts, so `jala` cannot even read mm-new. Files are not the
only way in, though: every account on a Mac reaches every service listening on 127.0.0.1, and the live desks' local
database and the tunnels to their droplet listen there. setup/wall.sh closes that: a firewall rule (pf, by account)
lets `jala` open local connections only to the signer, the teams' own databases, the map and a range of ports kept
for the teams' programs (20000 to 29999). Its access to the internet is unchanged. The agents log in
to Claude in the `jala` account with a long-lived token (`claude setup-token`); the launcher unsets any API key before
each run so that nothing is ever billed to the API.

## 3. The parts

```
jala-land/            the god's repository (this one), in the owner's account
  docs/               the plan and the decisions
  seeds/              how the two seeds are made from mm-new, and the frozen copy the judge reads with
  signer/             holds the two keys; the rules; the only program that signs
  judge/              values each wallet at the close of the day; the benchmark; the verdict
  land/               the state of the land: where each agent is, verdicts, recaps, requests, allowances
  map/                the fork of claude-ville with the Jala Land view

/Users/jala/          the agents' account
  teams/amm/          the AMM team's repository, grown from the markets seed
  teams/lending/      the lending team's repository, grown from the lending seed
  launcher/           wakes the agents, counts their tokens, runs their meetings and their nights out
```

### The seeds

A seed is a copy of the parts of mm-new a team needs, made once by a script that only reads mm-new. It leaves out the
`.env`, the git history, the data dump, the droplet and Mac scripts, the fronts and the Ledger, Safe and role code.
Before any agent sees it, the seed is given its own database, ports and names, and its key handling is replaced by a
client of the signer. The AMM seed is `packages/` and `markets/` without the front; the lending seed is `packages/` and
`lending/` without the front.

### The signer

A small loopback service. A team's program sends it a step (chain, contract, call data, value); it checks the rules,
simulates, signs and sends. The rules:

- the contract called, and any spender or recipient inside the call, is on the team's allowed list;
- a new contract enters the list 24 hours after the team proposed it, unless the owner refused it;
- funds leave only towards the allowed contracts, the team's own address on another chain, or the owner's address;
- on Hyperliquid, orders and margin only, and a withdrawal only to the team's own wallet;
- everything stops for a team whose wallet is under 75 % of what the owner put in.

### The judge

Every hour it values each wallet across the chains with the frozen copy of the desks' NAV code, stablecoins at their
market price and not at par. At the close of the day it writes the verdict: the team's return, its benchmark's return,
positive or not. The owner's deposits and withdrawals are recorded by the signer and taken out of the return.

- Lending benchmark: the day's growth of a dollar supplied to Aave v3 USDC on Base.
- AMM benchmark: what the wallet held at the start of the day, left alone and valued at the end of the day.

### The launcher and the life of an agent

The teams' bots are ordinary programs and run all the time. An agent is a Claude session the launcher wakes:

- **Work sessions**, a few a day per team. The quant studies results and proposes; the asset manager decides and
  acts. They meet in turns the launcher runs, on notes they both keep in their repository.
- **The close.** After the verdict the asset manager writes the recap (did, discussed, plan, requests; eight lines at
  most) and says what the team does next: the tavern if the day was positive, or a night of work.
- **The tavern.** The launcher sits the agents present at one table: a conversation in turns, a bounded number of
  rounds. Each takes home what it found worth keeping. A three-line summary goes to the recap.
- **The weekend.** After a positive week a team may take it off: the tavern, a touristic island, a sailing trip with
  others. Otherwise it works.

**Allowance.** Each run is `claude -p` with a turn limit and JSON output, so the launcher knows the tokens it used.
Each team has a daily allowance; the launcher refuses a session that would pass it. All agents stop when the account's
five-hour window or its week is too full for the owner's own work. A team asks for the model and effort of its next
session in a small file; the launcher grants it within the allowance.

### The map

The fork keeps claude-ville's server and Claude adapter, pointed at the `jala` account's sessions. The Jala Land view
is new: the sea, the team islands, the tavern island, the touristic islands, the boats. An agent stands where the land
says it is (at work, at the tavern, at sea) and is lit when its session is live. Each island shows its value, its day
and its week against the benchmark. A panel per island holds the recaps; one panel holds the requests waiting for the
owner, with yes and no.

## 4. The order of the work

1. The plan and the decisions (done 2026-11-30).
2. The seeds: the copy script, then each seed standing alone with its own database, `pnpm check` green.
3. The signer and the judge, tested on forks with no real key.
4. The launcher: one team, one work session, one recap; then meetings, the tavern, allowances.
5. The map: the fork, then the Jala Land view fed by the land's state.
6. The `jala` account, the Claude login there, the two wallets made by the signer.
7. The owner funds the two addresses; the teams go live.

## 5. What the owner does by hand

- Creates the `jala` account (once, with his admin password) and logs in to Claude there.
- Sends about $200 to each team's address when step 6 is done.
- Answers the requests in the map when he wants to; a new contract passes by itself after 24 hours.
