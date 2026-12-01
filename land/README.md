# The land

This folder holds the facts of Jala Land and its state. Other parts meet it at five files and nowhere else:

| File | What it is | Who writes it | Who reads it |
| --- | --- | --- | --- |
| `facts.json` | what does not change by itself: the islands, the teams, the agents, the roles, the clock's settings, the hours of the land's life, the orders the Patron may give | a person | everything |
| `state.json` | what is true now: where each agent is and what it is doing, the figures, the recaps, the tavern, the petitions, the decrees | the launcher (or the simulator), whole and atomically | the map |
| `orders.jsonl` | the Patron's orders, one JSON object per line, appended | the map's server | the launcher (or the simulator) |
| `verdicts.jsonl` | the judge's word on each day and week, one JSON object per line, appended | the judge (not built yet) | the launcher |
| `judge.json` | what the chain says of each team's wallet: its value, its positions, its sends | the judge (not built yet) | the map's server (`/api/judge`), the launcher (each prompt's figures) |

The map (`world/`) never imports this folder's code, and this folder never imports the map's. The launcher is the one
part that uses this folder's code, and it does so through `index.mjs` alone: the facts, the clock, the hours of the
land's life, what a valid state is, the steps every player of the land shares, and the five files.

The files need not sit beside the code. `openLand(dir)` in `index.mjs` takes the folder that holds them: in the
deployment the data is in `/Users/Shared/jala-land/land/` (written by the `jala` account, read by the owner's map,
started with `--land` on that folder), and this folder's own copy is the simulator's.

## Start the map with the simulator

Two commands, in two terminals, from the repository's root:

```
node land/sim.mjs
node world/server.mjs
```

Then open http://127.0.0.1:4100/. Stop each with Ctrl-C. The simulator's options:

- `--day-seconds 240`: how many real seconds a land day lasts (240 is one day in four minutes).
- `--start mon-15:00`: the weekday and hour the land starts at. `fri-17:00` shows a weekend off within a few minutes.
- `--seed 1`: the same seed plays the same land.
- `--state <file>` and `--orders <file>`: other files than this folder's, for trials.
- `--force`: replace a real land whose agents have had sessions (never needed before the launcher exists).

While it runs the simulator owns `state.json`. A real land found there is kept aside as `state.json.before-sim` and
put back when the simulator stops.

## The map's server

`world/server.mjs` listens on 127.0.0.1 only (`--port`, 4100 by default). Its routes are listed at the top of the
file: `/api/facts`, `/api/land`, `/api/judge` and `/api/sessions` read; `POST /api/orders` appends one of the Patron's orders to
`orders.jsonl`. `GET /api/book` gives each team's book of contracts from the signer, and `POST /api/book/accept` and
`/api/book/refuse` (`{ team, chain, address }`) pass the Patron's answer to a proposed contract to the signer's owner
routes. For these it reads, at each request, the signer's port from `<owner-dir>/signer/config.json` and the owner's
token from `<owner-dir>/signer/tokens/owner.token` (`--owner-dir`, `~/.jala-land-owner` by default); the token goes to
the signer and nowhere else. Every POST is refused (403) unless its `Origin` is the map's own
(`http://127.0.0.1:<port>` or `http://localhost:<port>`) and it is `application/json`, so that no other page open in
the owner's browser can post to the map.

## facts.json

- `clock`: the time zone and the hour the day closes (`18:00`, `Europe/Lisbon`).
- `life`: the hours of the land's life, the same for every team and for whoever plays the land (the launcher, the
  simulator). `life.mjs` reads them.
  - `dayStartsAt`: when a day of the land begins. A day runs from one morning to the next and bears its morning's
    date: the small hours belong to the night before. Until then the closed day stays on the plaques.
  - `workTurns`: the hours of the day's work turns. At each, every agent of a team works once, in the roster's order.
  - `nightTurns`: the hours of the work turns of a night of work. An hour earlier than `dayStartsAt` is after midnight.
  - `nightEndsAt`: when a night at the tavern ends and everyone sails home.
  - `talkOpensAt`: when the evening's talk at the tavern begins, with those who sit there.
  - `talkRounds`: how many times each speaker speaks in a talk.
  - `weekEndsOn`: the last day of the week that is judged (0 is Monday): the week's verdict falls at its close.
  - `weekend`: when a team that takes the weekend off leaves (`leaves`: a weekday and an hour) and is back (`returns`).
  - `crossing`: how long the longest crossing of the sea lasts for someone watching, in seconds, and the shortest a
    crossing may be. `travel.mjs` computes every crossing from them.
  - `contractUsableAfterHours`: the delay after which a contract a team proposed is shown as usable unless the Patron
    refused it. The signer keeps the rule; this is what the land shows of it.
- `chains`: the chains the land's wallets live on, each with its id, the name every part uses for it (`base`,
  `ethereum`, `arbitrum`) and its block `explorer` (the map links a transaction to `<explorer>/tx/<hash>`). How each is reached (its RPC address) is not a fact of the land: it may carry a key, so it
  stays on the owner's side, in `~/.jala-land-owner/rpc.json` (`{ "<chain name>": "<url>" }`), read by the signer and
  the judge.
- `sea.size`: the side of the sea in tiles. Every position is in tiles.
- `roles`: each role an agent can have, with the word the map writes for it. The role with `decides: true` answers
  for its team: its agent closes the day and writes to the Patron.
- `teams`: for each team its id, name, short name, island, mission (`liquidity` or `lending`), benchmark, boat and
  repository. `benchmark` names the judge's yardstick for the team's day, one of the kinds the judge knows:
  `hold-start-of-day` (what the wallet held at the start of the day, left alone, valued at its end) or
  `aave-v3-usdc-base` (a dollar supplied to Aave v3 USDC on Base for the same day).
- `agents`: for each agent its id, team, role and sprite. The order of this list is the roster's order.
- `patron`: the id that names the Patron in the state and the orders (`patron`), and how he is called and drawn when he
  sits at the tavern. `formerly` lists the ids the Patron had before (he was the king until 2026-12-01): the launcher
  reads them as his in a state kept from then.
- `orders`: every kind of order and its fields (see below).
- `islands`: for each island its id, `kind`, name, position (`cx`, `cy`), radius and shape, its look (sand, green,
  trees), the `things` standing on it and its `spots`. A team island also has `plots`, the places (`[dx, dy]`) where
  the buildings a team buys stand.
- `purse`: the salary and the shop (launcher/README.md, "The purse"). `share` is the part of the dollars by which a
  team beat its benchmark over the week that it is paid (0.2), `coinUsd` what a coin stands for ($0.01), `boats` the
  team boats from the least to the best, and `shop` what a team may buy: each item has an `id`, a `kind`, a `price`
  in coins and a `name` in words. The kind says what buying it does: `session` (a session of the launcher's kind
  `session`, at `effort` if given, `perDay` at most), `petition` (a petition of the kind `petition` to the Patron, paid
  back if he refuses it), `weekend` (the week's weekend off without a positive week), `build` (the image `img`, drawn
  at the island's plot number `plot`, with its anchor `a` and `scale`) and `boat` (the team sails `boat` from then on).

An island's `kind` says what it is for: `team` (a team's home), `tavern`, `patron`, `visit` (a touristic island) or
`sail` (reached by the ship only, on a sailing trip). A spot's `use` says what it is for: `work` (with the `role` it is
kept for), `programs`, `meeting`, `rest`, `table`, `visit`. A thing may declare `works` (the animation that shows the
team's programs running), `fire` (lit when someone is on the island) or `glow` (a light at night).

No code names an island, a team or an agent. A third team is one entry in `teams`, its agents in `agents` and its
island in `islands`; a new touristic island is one entry in `islands`.

## state.json

One JSON document. `state.mjs` holds the check every writer runs (`validateState`) and the empty land (`emptyLand`).

- `version` is 1. `simulated` is true when anything in the state is invented. `updatedAt` is when it was written.
- `clock` has the `timezone`, `dayClosesAt`, a `speed` and an `epoch`. With `epoch: null` the land's time is the real
  time. Otherwise the land's time is `epoch.land + (now - epoch.real) × speed`; a speed of 0 is a stopped clock.
  Every other time in the state is a time of the land.
- `teams[id]` has the team's `name`, `island`, `status` (`working` or `paused`), `day` and `week`,
  `programs.running` (true, false or null), `repository` and `recaps`. The wallet and its value are not here: they
  are the judge's (`judge.json`).
  - `day` is `{ date, return, benchmark, verdict }` and `week` is `{ start, return, benchmark, verdict }`. A return
    is a fraction: 0.0042 is +0.42 %. A verdict is `positive`, `negative` or null. `day` is the day in progress, or,
    between the close and the judge's first valuation of the next day, the day just closed with its verdict.
  - `programs.running` is true while the team's program runs, false while it is down (it crashed and waits to start
    again, or the launcher is stopped), null when the team declares no program or nothing is known of it. The
    launcher's supervisor writes it (launcher/README.md, "The teams' programs").
  - Every figure may be null. Null means unknown and is shown as "–", never as zero.
  - `recaps` is a list of `{ day, did, discussed, plan }`, oldest first. A recap may also list the summaries of the
    day's `talks`; they are already written into `discussed`.
  - `note` (optional) is a short text or null: why the team is not being woken now (nothing is left of its
    allowance, it waits for the verdict), as the launcher says it.
  - `view` (optional) is the team's own view of its book, as below under "A team's own view", or null.
  - `allowance` (optional) is `{ day, spentUsd, capUsd }`: what the team's sessions of the land's day `day` count
    for (an unknown cost counts as its cap), and the day's allowance, in dollars. Absent or null: unknown.
  - `purse` (optional) is the team's coins, worked out by the launcher (launcher/README.md, "The purse"): `coins`
    (what it holds), `earned`, `grown` (by the team's weekly return), `spent`, `shortUsd` (dollars of excess still
    to make up before the next pay), `lastPay` (`{ week, coins }` or null), `builds` (the shop's ids, in the order
    bought), `boat` (the shop's id, or null for the facts' boat), `passes` (the Mondays of the weeks whose weekend off
    it bought) and `recent` (its last purchases, `{ time, item, coins, note }`, a refund with negative coins). Absent
    or null: unknown.
- `agents[id]` has the agent's `team`, `role`, `name` (or null: the map then writes its team and role), `sprite`,
  `session` (the id of its Claude session, the running one or the last, or null) and `where`.
  - `activity` (optional) is what the agent's live session is doing: `{ tool, text, at }`, or null when no session
    of its runs. `tool` is the tool in use or null, `text` what the tool is busy with or the agent's last words (or
    null), `at` when the launcher last saw the session alive (it is stamped again at least every minute while the
    session runs, so an activity older than two minutes is a stale one). A state whose agents carry `activity` is
    one whose writer follows the sessions itself; the simulator's states do not carry it.
  - At a spot: `{ kind: "at", island, spot }`, the spot being one of the island's in the facts.
  - Crossing: `{ kind: "travelling", from, to, with, departedAt, arrivesAt }`, where `from` and `to` are
    `{ island, spot }` and `with` lists the agents on the same boat.
- `tavern` has `table` (the agents seated, and `"patron"` if the Patron sits), `topic`, `summons` (null, or
  `{ teams, topic, time }`) and `conversation`, a list of `{ who, text, time }` where `who` is an agent or `"patron"`.
- `petitions` is a list of `{ id, team, kind, text, time, usableAt, state }`. The kind is `contract`, `rpc`, `funds`,
  `platform` or `other`; the state is `waiting`, `granted` or `refused`. A contract has `usableAt`: when it becomes
  usable unless the Patron refuses it.
- `decrees` is a list of `{ id, team, text, time, readAt }`; `readAt` is null until the team has read it.
- `postcards` is a list of `{ agent, island, text, time }`: what a visitor wrote from a touristic island.
- `orders` is `{ lastCarriedOut, count }`: the id of the last order carried out, so that the map can say an order
  was done.
- `backoff` (optional) is null, or `{ until, reason }` while every session is stopped (the subscription's limit was
  reached, or the login was refused).
- `sim` is the simulator's own notebook, and `launcher` the launcher's (the talk in progress, the talks already
  held). Nothing else reads them.

Anything the simulator invents also carries `simulated: true` on itself: a team, a recap, a line of conversation, a
petition, a postcard. A dry run of the launcher marks the state as a whole.

## verdicts.jsonl

Written by the judge only (an owner's file: the jala account cannot change it). Each line
is `{ team, day, return, benchmark, verdict, startUsd }` for a day (`day` is its date) or `{ team, week, return,
benchmark, verdict, startUsd }` for a week (`week` is its Monday). A return is a fraction, a verdict `positive`,
`negative` or null, `startUsd` the wallet's value at the period's start (the base on which the salary turns the
week's excess return into dollars), or null. The
last line for a team and a period holds, so the judge may write the day's figures every hour with a null verdict
and the verdict at the close. Until a line exists everything is null: a day that could not be valued has no verdict
and earns nothing.

The day the verdict of date D judges runs from the close of the day before (D−1 at `clock.dayClosesAt`) to the close
of D. The week of Monday M runs from the close of the Friday before (or of the last day before M that was judged) to
the close of the day `life.weekEndsOn`; its line is written at that close.

## judge.json

Written by the judge only, whole and atomically (a temporary file, then a rename), at least every hour. What the
chain says of each team's wallet, valued by the owner's code; the map's desk pages show it as the Patron's figures.
A figure that could not be read is null, never zero, and `problems` says why.

```
{
  "version": 1,
  "updatedAt": ISO time,
  "teams": {
    "<team id>": {
      "address": "0x…" | null,              the wallet, as the signer gives it; null before it exists
      "paused": true | false | null,        as the signer says
      "valuedAt": ISO time | null,
      "value": number | null,               the wallet's whole value, in dollars
      "funded": number | null,              what the owner put in minus what he took out, in dollars
      "positions": [ { "chain", "protocol", "what", "amount": number|null, "usd": number|null, "source": "judge"|"zerion" } ],
      "fromZerion": number,                 how many of the positions are valued by Zerion
      "series": [ { "at": ISO time, "value": number|null } ],   hourly, the last 14 days, oldest first
      "benchmark": { "kind": facts' benchmark, "name": in words },   its figures are in verdicts.jsonl
      "sends": [ { "time", "chain", "to", "label": text|null, "hash": "0x…"|null, "ok": true|false, "reason": text|null } ],
                                            the last 20 the signer journalled for the team, newest first
      "problems": [ text ]                  why a figure above is null; empty when all is known
    }
  }
}
```

`chain` is the chain's name as the signer's configuration names it (`base`, `ethereum`, `arbitrum`, …); `protocol`
is `wallet` for what is simply held, otherwise the protocol's short name (`aave-v3`, `uniswap-v3`, …); `what` says
the position in a few words (`USDC supplied`, `WETH/USDC 0.05 % range 3100–3500`). `source` is `judge` for a position
the judge read from the chain and priced itself, and `zerion` for one it could not value itself: seen by Zerion's API
(then `protocol` is Zerion's dapp id, `other` when it names none, and `what` its token and kind, `USDC deposit`), or
read by the judge but priced with Zerion's price of a token the judge has no price for.

## A team's own view (desk/view.json)

Each team keeps `desk/view.json` in its repository: what it says of its own book, shown in its desk page beside the
judge's figures and marked as the team's. The launcher reads it after every session and puts it in the state as
`teams[id].view`, cut to these sizes (`VIEW_SHAPE` in `state.mjs`), or null when the file is missing or not as below
(every field is required, and every text is plain text):

```
{
  "updatedAt": ISO time,
  "summary": text, 300 characters at most,
  "positions": [ { "chain", "protocol", "what", "note": text } ],    12 at most, each text 160 characters at most
  "watching": [ text ]                                                5 at most, 160 characters each
}
```

## orders.jsonl

Each line is `{ id, time, kind, ...fields }`. Ids sort in the order the orders were given. The kinds and their
fields are declared in `facts.json` under `orders`, and the map's server refuses anything else:

| kind | fields | what the launcher does |
| --- | --- | --- |
| `petition.answer` | `petition`, `answer` (`grant` or `refuse`) | changes the petition's state |
| `decree` | `team`, `text` | records the decree; the team reads it at its next session |
| `team.pause`, `team.resume` | `team` | stops the team's agents where they are, or lets them go on |
| `team.call` | `team`, `text` (optional, 600 characters at most) | one more work turn for the team as soon as it can, the Patron's words at the top of each prompt |
| `tavern.summon` | `teams` (optional: all), `topic` (optional) | sends those teams to the tavern at once |
| `tavern.dismiss` | | sends everyone home |
| `tavern.say` | `text` | adds the Patron's line to the conversation; he sits at the table |

## The files of this folder

- `facts.json`, `state.json`, `orders.jsonl`, `verdicts.jsonl`, `judge.json`: the files above (`orders.jsonl`
  appears with the first order, the judge's two with the judge). In the shared land folder the sticky bit keeps each
  file to its maker: the jala account writes `state.json` and nothing else there. The state and the orders of this folder are the simulator's.
- `index.mjs`: the one way in for the launcher (above).
- `facts.mjs`: reads `facts.json` and finds an island by its kind, a spot by its use, a team's agents, who decides.
- `clock.mjs`: the land's time, and dates in the land's time zone. Pure.
- `life.mjs`: the hours of the land's life, and the day an instant belongs to. Pure.
- `state.mjs`: what a valid state is, and the empty land. Pure.
- `travel.mjs`: how agents move over a state: who crosses together, how long a crossing lasts, the landing. Pure.
- `petitions.mjs`, `orders.mjs`: a petition's life, and the Patron's orders that change only the record (an answer, a
  decree, a pause, a resume), carried out the same way by the launcher and the simulator. Pure.
- `verdicts.mjs`: the judge's last word on a day or a week, and a team's days or weeks in order, from the lines of
  `verdicts.jsonl`. Pure.
- `store.mjs`: reads and writes the files; the state is written to a temporary file, then renamed.
- `sim-core.mjs`: the simulated days as pure steps over a state. `sim-words.mjs`: what it invents.
- `sim.mjs`: the simulator's command: the clock, the files, the orders.
- `*.test.mjs`: `node --test` in this folder runs them.

## What the simulator decides by itself

The hours it shares with the launcher are facts (`life`, above): when the day starts, when the night ends, the
week and the weekend, the rounds of a talk, how long a crossing lasts. The rest are its own choices, not the owner's
decisions, and the launcher does not keep them: the second agent of a team looks in on the programs from 11:00 to
12:00 and the team meets at the treasury from 14:00 to 15:00; the talk begins when someone sits; the sailing trip
gathers at the tavern and takes the first agent of each team that is off; the first week is scripted so that every
scene is seen.
