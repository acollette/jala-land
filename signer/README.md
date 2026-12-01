# The signer

The signer holds the two teams' keys and is the only program of Jala Land that signs. It runs under the owner's
account and listens on loopback. A team's program, which runs under the `jala` account and never sees a key, sends it a
call (chain, contract, call data, value). The signer checks the call against the rules, simulates it, checks where the
money would really go, and only then signs it, sends it and waits for its receipt.

One principle runs through it: an unknown figure is never zero. Whatever the signer cannot check is refused: a node
that cannot simulate, a code it cannot read, a log it cannot decode, a paused flag it cannot parse.

## The rules

A call is looked at twice.

Before the simulation, the signer looks at who is called (`policy.checkCall`).

- A contract may be called only if it is in the team's book for that chain.
- A standard token call (`approve`, `transfer`, `transferFrom`, `setApprovalForAll` and the like) may be made on any
  token. What is judged is who it approves or pays. An approval goes only to a contract of the book. A transfer goes
  only to a contract of the book, the team's own address or the owner's address.
- Plain value goes only to a contract of the book, the team's own address or the owner's address.
- A paused team is refused everything.
- Only the chains of the land that `rpc.json` gives an address are served.

After the simulation, the signer looks at every movement of value the call would cause (`policy.checkTrace`). The
movements are the ERC-20, ERC-721 and ERC-1155 transfer logs and, because the simulation is asked to trace them, every
transfer of native value at any depth.

- What leaves the team's wallet goes only to a contract of the book, the team's own address or the owner's address.
- Nobody's wallet is paid by a team's transaction, at any depth, except the team's own and the owner's. A wallet is
  an address with no code, or with an EIP-7702 delegation. This is what stops an allowed contract told to pay a
  stranger, through a swap's `recipient` or a withdrawal's `to`.
- A transfer to the zero address is a burn and pays nobody.

The book of a team changes in three ways.

- A team proposes a contract with a reason of at least a sentence. It becomes usable 24 hours later unless the owner
  refuses it. Proposing again buys no time, and a refused contract stays refused. Only an address that has code can be
  proposed.
- The owner accepts a contract, which makes it usable at once and lifts a refusal.
- The owner refuses a contract, whether it was waiting or already allowed.

The owner can also pause and resume a team, and order funds back. A withdrawal is a plain transfer of a token or of
native value that the signer builds itself, towards the owner's address in the configuration and nowhere else. It
passes the same two looks, and it works for a paused team.

Each team's calls are served one at a time, so two transactions never take the same nonce. The gas limit is the node's
estimate plus 30 %. Every request is written to the team's journal with its verdict, its reason and its hash if a
transaction left.

## The routes

The server binds 127.0.0.1 only. Bodies and answers are JSON, and amounts are decimal strings. Every request carries
`Authorization: Bearer <token>`. A team's token acts for that team only. The owner's token does the owner's actions
and may read a team's address and book, but does not send as a team.

| Route | Who | Body | Answer |
| --- | --- | --- | --- |
| `GET /v1/:team/address` | team, owner | | `{ team, address }` |
| `GET /v1/:team/book` | team, owner | | `{ team, paused, entries }`, each entry with its `state` and, when waiting, `usableAt` |
| `POST /v1/:team/send` | team | `{ chain, to, data?, value? }` | `{ hash, block }` once mined |
| `POST /v1/:team/propose` | team | `{ chain, address, label, reason }` | `{ state, usableAt? }` |
| `POST /v1/owner/accept` | owner | `{ team, chain, address, label? }` | `{ ok: true }` |
| `POST /v1/owner/refuse` | owner | `{ team, chain, address }` | `{ ok: true }` |
| `POST /v1/owner/pause` | owner | `{ team, reason? }` | `{ paused: true }` |
| `POST /v1/owner/resume` | owner | `{ team }` | `{ paused: false }` |
| `POST /v1/owner/withdraw` | owner | `{ team, chain, amount, token? }` | `{ hash, block }` once mined |
| `GET /v1/owner/journal?team=&limit=` | owner | | `{ lines }` |
| `GET /v1/owner/address` | owner | | `{ owner }`: the owner's address of the configuration |

`chain` is a chain id or the chain's name in the land's facts. Without `token`, a withdrawal is of native value.

| Status | Meaning |
| --- | --- |
| 200 | Done. For a send, the transaction is mined with success. |
| 400 | The request could not be read. |
| 401 | The token is missing or wrong. |
| 403 | `{ refused: reason }`: against the rules, or not checkable; nothing was signed. `{ error }`: this token may not do that. |
| 404 | No such route or team. |
| 413 | The body is larger than 256 KiB. |
| 502 | `{ error, hash? }`: allowed, and yet not done. With a hash the transaction left and then reverted or was not seen mined in time. |

A team's program uses `src/client.ts`, which has no dependency and is meant to be copied into the team's repository:

```ts
const send = signerSend({ url: 'http://127.0.0.1:9470', team: 'amm', token });
await runPlan(send, plan, until);
```

`send` resolves with the hash of a mined transaction, throws `SignerRefused` with the signer's reason, and throws
`SignerFailed` (with the hash, if any) for everything else.

## Where it reads what it is told

The signer reads three things, each kept where it belongs, so that no team and no chain is written twice:

- **The land's facts** (`<land>/facts.json`, the land being `/Users/Shared/jala-land/land` unless `--land <dir>`
  says otherwise): the teams it serves are the land's `teams`, and the chains are the land's `chains` (id and name).
- **The RPC addresses** (`~/.jala-land-owner/rpc.json`, shared with the judge): `{ "<chain name>": "<url>" }`. A
  chain of the land with no address there is not served; a name the land does not know stops the start. Every node
  must offer `eth_simulateV1` with `traceTransfers`; the signer says at its start which chains are ready and refuses
  every call on the others. `setup/rpc.example.json` holds free public nodes that passed that test on 2026-11-30.
- **Its own configuration** (`~/.jala-land-owner/signer/config.json`, from `config.example.json`): `port`, `owner`
  (the owner's address, where withdrawals go), `passphrase` (`{ "from": "keychain" }`, or
  `{ "from": "file", "path": "…" }`) and `receiptTimeoutSec`.

`--owner-dir <dir>` replaces `~/.jala-land-owner`, for trials.

## How the owner sets it up

These are instructions for the owner, under his own account. Nothing here has been done for him.

1. After `setup/handoff.sh`, run `sh setup/signer.sh 0xHisOwnAddress` (without the address, it asks). It makes
   `~/.jala-land-owner` (mode 700), copies `rpc.json` from the example if there is none, writes the configuration,
   asks for each team's passphrase (16 characters or more) and puts it in his Keychain (service `jala-land-signer`,
   account the team's id), makes each team's key with `newkey`, makes the tokens (`owner.token` and one per team,
   each from `openssl rand -hex 32`), and puts each team's token, and only its own, into the `jala` account at
   `/Users/Jala/.jala-land/signer/<team>.token` (that one step asks his password). It prints each team's address.
   Run again, it replaces nothing that exists, except his address when he gives one.
2. Back up `~/.jala-land-owner/signer/keys` and the passphrases, in two different places. The funds are lost if
   either is lost.
3. Start it from his own session, so that the Keychain opens: `cd signer && pnpm start`.
4. Put the first contracts in each book with `POST /v1/owner/accept`. With `curl`, the token goes in through the
   standard input and never on the command line, which the `jala` account can read in the list of processes:
   `{ printf 'Authorization: Bearer '; cat ~/.jala-land-owner/signer/tokens/owner.token; } | curl -H @- …`.

The launcher reads each team's token for each session and gives it, with the signer's address, in the session's
environment (`JALA_SIGNER_URL`, `JALA_SIGNER_BEARER`); see launcher/README.md.

On a machine without a Keychain, `"passphrase": { "from": "file", "path": "…" }` reads one passphrase for all teams
from a file readable by its owner alone. This is weaker: the passphrase then lies beside the keys.

## The files

All under `~/.jala-land-owner/signer/`, readable by the owner alone.

| File | What it holds |
| --- | --- |
| `config.json` | The signer's own configuration (above). |
| `keys/<team>.key.json` | The team's key, sealed with scrypt and AES-256-GCM under the passphrase, mode 0600. The address is in clear. |
| `tokens/owner.token`, `tokens/<team>.token` | One token per file, mode 0600. |
| `state/<team>.book.json` | The team's book, replaced atomically. |
| `state/<team>.paused.json` | Present while the team is paused. If it cannot be read, the team counts as paused. |
| `state/<team>.journal.jsonl` | One line per request. It never holds a key or a token. |

## What it does not protect against

- **A bad trade through a good contract.** The rules say who may be paid, never how much or at what price. A team
  could swap its whole wallet for a worthless token in a pool an attacker made on an allowed exchange. Tokens need no
  listing, so nothing in the signer stops this.
- **An allowed contract paying a contract the attacker controls.** The second look stops payments to wallets only.
  Any address with code passes as a recipient, and a contract that forwards what it receives costs little to deploy.
- **An allowed contract that is malicious, upgradable or broken.** Once in the book it is trusted with whatever the
  team approves to it or sends it. An approval has no amount limit and lasts. If the contract lets others spend what
  was approved to it, the funds leave in a transaction the signer never sees.
- **A proposal nobody read.** After 24 hours a proposed contract is usable whether or not the owner looked at it. An
  agent that was misled can propose an attacker's contract with a plausible reason.
- **The gap between the simulation and the block.** The state can move in between, and a contract can behave
  differently when it is really called. Transactions go to the public mempool, with no protection from front-running.
- **A lying node.** The simulation, the code of an address and the chain id all come from the node of `rpc.json`.
- **Gas.** Every allowed transaction pays gas, and there is no limit on how many a team sends or on what they cost.
- **The 75 % stop.** The signer does not value wallets. Another program must call `pause`; until it does, nothing stops.
- **Hyperliquid orders.** They are signed messages and not on-chain transactions; the signer does not handle them yet.
  It signs no message of any kind, so permits and other off-chain signatures are not available to the teams either.
- **A stolen token.** Whoever holds a team's token can do everything that team may do. Whoever holds the owner's
  token can accept any contract into a book, which is as good as holding the funds.
- **The owner's own account.** The opened keys are in the signer's memory. A program running as the owner, or as
  root, can read them.

The rules also refuse some honest calls. A call that pays any third party's wallet is refused, for example a protocol
whose fee goes to a plain address, and so is a call that pays a contract created in the same transaction, since the
code is read before it exists. The owner can lift either by accepting the address into the book.

## Working on it

`pnpm check` runs the typecheck and the tests. One test file starts a local Anvil on a free port, with no fork, and
stops it; it is skipped if the `anvil` binary is missing. No test opens the Keychain, writes under the home directory
or reaches a real chain.
