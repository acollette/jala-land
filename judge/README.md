# The judge

The judge is the owner's program that says what each team's wallet is worth and whether each day beat the team's
benchmark. It reads the chain itself, with the owner's code, and the teams cannot change it. It runs under the owner's
account, next to the signer.

## What it does

Every hour, and at every close of the day, the judge reads each team's wallet on every chain of the land's facts:

- the gas coin and every token the frozen registry knows on that chain;
- Aave v3 supplies and debts, where the registry names Aave's pool (Base);
- Uniswap v3 and v4 range positions, where the registry names their contracts (Base), each counted as the tokens an
  exit would return now plus the fees it is owed.

Each token is priced the way the desks price it, with the frozen copy of their code: Chainlink feeds and Hyperliquid's
mids, a stock token at its multiplier. A dollar stablecoin is priced at its market price, not at par: USDC, USDT and
USDe from Chainlink's feeds on Base (`src/market.ts`). If anything held cannot be read or priced, the wallet's value is
null and `problems` says why; it is never a smaller number.

It then writes three things:

- `judge.json` in the land's folder, whole and atomically (land/README.md gives its form): each team's address, pause,
  value, what the owner put in, positions, 14 days of hourly values, the benchmark, the signer's last 20 sends, and the
  problems.
- `verdicts.jsonl` in the land's folder: at each close, the day's line; at the close of the weekday `life.weekEndsOn`,
  the week's line; and every hour the day's running figures with a null verdict.
- its own state in `~/.jala-land-owner/judge/state.json`: the hourly readings of the last 15 days, the owner's flows,
  and how far the chain's logs have been searched.

When a team's value falls under 75 % of what the owner put in, the judge asks the signer to pause it, once, with the
reason. If the owner resumes the team while it is still under the line, the judge leaves it alone until the value has
been above the line again.

A signer that does not answer is not a reason to stop: the teams are then reported with null figures and a problem
that says so. The judge stops only when its configuration, rpc.json or the land's facts cannot be read.

## The frozen copy

`seeds/frozen/` is a copy of the desks' code made by `sh seeds/copy.sh frozen seeds/frozen`, which reads mm-new the
same read-only way as the seeds. It holds the registry (chains, assets, price sources, protocol contracts),
`@mm/chain` (clients, balances, prices, logs), the return maths of `packages/nav` (`returns.ts`) and the
concentrated-liquidity maths of `markets/math` (`cl.ts`). `src/frozen.ts` is the only file of the judge that imports
it. The rest of `packages/nav` was left out because it needs the desks' database, hedge venues and bridges, and the
protocol adapters because they need the signing package; the judge reads positions itself (`src/positions.ts`), with
the registry's contracts and the frozen maths.

## How the owner starts it

Once, in this folder: `pnpm install`. Then, from his own session:

```
pnpm start          # a reading now, then every hour and at every close, until Ctrl-C
pnpm once           # one reading, written, and out
pnpm status         # what the last readings said
```

Each takes `--land <dir>` (default `/Users/Shared/jala-land/land`) and `--owner-dir <dir>` (default
`~/.jala-land-owner`): `pnpm once --land /some/folder`. There is no launchd job yet.

## Its configuration

The judge needs no configuration of its own. It reads the RPC addresses from `~/.jala-land-owner/rpc.json`, shared
with the signer (`{ "<chain name>": "<url>" }`); a chain of the land without an address there is not valued, and every
team says so. It asks the signer for the owner's address (`GET /v1/owner/address`) at each reading, with the owner's
token from `~/.jala-land-owner/signer/tokens/owner.token`, where setup/signer.sh writes it. Without that address the
owner's flows are unknown: what he put in is null and the hour is not valued, and the search for flows resumes from
the same block once the signer answers.

`~/.jala-land-owner/judge/config.json` is optional. `config.example.json` shows its three fields, each with its default
left out:

- `signer.url`: `http://127.0.0.1:9470` by default. Only a loopback address is accepted, since the owner's token goes
  with every request.
- `signer.tokenFile`: another file holding the owner's token, readable by the owner alone.
- `watchFrom`: when the chain's logs start to be searched for the owner's flows and the wallet's v4 positions, as a
  date (`2026-12-01`, midnight UTC) or an ISO time with its zone. By default it is the moment the judge first ran,
  which its state keeps; so the judge is started before the owner first funds a wallet, or this is set a little
  before that funding.

If Base's public endpoint refuses the judge's log searches, a keyed Base endpoint replaces it in
`~/.jala-land-owner/rpc.json`, and nothing else changes.

## The return and the benchmarks

The day of date D runs from the close of D−1 to the close of D (`clock.dayClosesAt` in `clock.timezone`). Each close
stands for the valued reading nearest to it, within an hour on either side; in normal running that is the reading
taken at the close itself.

The return is the desks' own formula (frozen `packages/nav/src/returns.ts`, `dayReturn`): Modified Dietz,

```
r = (V1 − V0 − F) / (V0 + Σ wᵢ·Fᵢ),   wᵢ = (T1 − tᵢ) / (T1 − T0)
```

where V0 and V1 are the values at the day's two ends, Fᵢ the owner's flows in dollars at their times tᵢ, and F their
sum. When a flow falls inside the day, the return is chained over the hourly readings around it, so that a large
deposit late in the day does not distort it. Gas paid by the team is a loss like any other. A flow is valued at the
price of the first reading that prices its token.

The benchmark is a rule attached to the kind facts.json names for the team, never to the team:

- `hold-start-of-day`: the tokens the wallet held at the day's start, every position counted as its tokens then and
  a debt against its token, valued at the day's end prices, against their value at the start.
- `aave-v3-usdc-base`: the growth over the day of Aave v3's normalized income of USDC on Base, read with every
  reading.

The verdict is `positive` when the return beats the benchmark's, `negative` otherwise, and null when either is
unknown. The week runs from the close of the same weekday a week before (or, if that close was not read, of the last
close before it that was, up to a week further back) to the close of `life.weekEndsOn`, with the same formula and the
same rule over that span. A close the judge missed while it was stopped is judged at its next reading from the
readings it kept; if no reading stood near the close, the line is written without figures.

## The owner's flows

`funded` is what the owner put in minus what he took out, each flow in dollars when it was found. The judge sees:

- a token's Transfer, of any token of the registry, from the owner's address (as the signer gives it) to the wallet (a deposit) or from the
  wallet to the owner (a withdrawal);
- a native send to the owner that the signer journalled as mined (a withdrawal of the gas coin, or a team paying the
  owner);
- native coin that arrived while the wallet sent nothing: between two readings its balance rose and its nonce did not
  move, so the money came from outside. At the first reading of a wallet that has never sent anything, all its coin
  came from outside.

## What it does not see

- A native deposit made in an hour when the wallet also sent a transaction: it is counted as the team's gain. The
  owner should send the gas coin before the team starts trading, or in a quiet hour.
- Native coin already in a wallet that had sent transactions before the judge's first reading.
- A deposit or withdrawal of a token the registry does not know (such a token is not valued either: the value is
  then null).
- Anything sent to the wallet by someone else than the owner, apart from native coin while the wallet is quiet, which
  is counted as a deposit.
- Aave on Ethereum and Arbitrum, and Uniswap off Base: the frozen registry names their contracts on Base (and Robinhood
  Chain, which is not a chain of the land). Positions held there are not seen, and the value is short by them.
- Hyperliquid: the frozen NAV reads the desks' hedge account through their venue code, which the judge does not carry.
  Money sent there is gone from the value until it comes back.
- Other protocols: Morpho, Pendle, Aerodrome, Metric and the rest are not read. A position in one of them is missing
  from the value, except where it leaves a token of the registry in the wallet.
- Tokens on a chain without an address in rpc.json, and chains the frozen registry does not know.

## Working on it

`pnpm check` runs the typecheck and the tests. The tests use a fake node (`src/testkit.ts`) and a fake signer in
temporary folders: no network, no key, nothing under the home folder. `pnpm install` also links the frozen copy's two
packages to viem (their `node_modules`, which git ignores).

| File | What it is |
| --- | --- |
| `main.ts` | the command: run, once, status |
| `tick.ts` | one reading of the land, start to finish |
| `config.ts`, `land.ts`, `state.ts` | the configuration and the facts; judge.json and verdicts.jsonl; the judge's state |
| `signer.ts` | the client of the signer |
| `chain.ts`, `scan.ts`, `value.ts`, `positions.ts`, `abis.ts` | the chains read: clients, logs, the wallet, the positions |
| `frozen.ts` | the one way into the frozen copy |
| `holdings.ts`, `lp.ts`, `market.ts`, `flows.ts`, `benchmarks.ts`, `periods.ts`, `calendar.ts`, `pause.ts`, `report.ts` | pure logic, each with its tests |
