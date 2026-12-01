# Jala Land: the owner's decisions

One line each, with its date. Build on them; do not re-decide them. A new decision is added here in the same change.
A line marked (default) was chosen by Claude because the owner had not spoken; the owner can change it at any time.

## The land

- 2026-11-30. Jala Land is a sea of islands. Each team island is one team of two Claude agents, a quant and an asset
  manager. The owner is the god of the land.
- 2026-11-30. Two teams to start. The AMM team optimises LP strategies as Jala Markets does. The lending team optimises
  lending strategies as Jala Lending does.
- 2026-11-30. The map is a fork of claude-ville kept for its server (it reads the Claude sessions, tokens and costs)
  with a new, smaller Jala Land view of our own on top. claude-ville's single island is not rebuilt.
- 2026-11-30. There is a tavern island and there are touristic islands. Agents sail between islands by boat.
- 2026-11-30. "Let's build our own map." It is isometric pixel art: the sea and the islands drawn by us on a canvas,
  with claude-ville's sprites (MIT) for the villagers, the boats and the tavern.
- 2026-11-30. The islands of the first draft are right: Lagoon Isle (the AMM team), Granary Isle (the lending team),
  the Tavern, King's Rock, the Isle of Scrolls, Lighthouse Rock, Windmill Meadow, Market Isle and Wreck Reef. The names
  are kept. The islands lie unevenly, with real distances of sea between them, and differ in grass and beach.
- 2026-11-30. A team island has the quant's observatory, the asset manager's counting house, the workshop where the
  team's programs run, the treasury stone, the dock, and a small house where the two sleep.
- 2026-11-30. The agents have no names for now; the owner will name them later.
- 2026-11-30. The general look is exotic: a tropical archipelago, with turquoise shallows, coral and palms.
- 2026-11-30. The two team islands differ clearly. Lagoon Isle is a white-sand atoll with palms, a lagoon of its own,
  a watchtower, a harbour house and a mill; Granary Isle is a volcanic island with black sand, jungle, crop fields,
  an oracle's gate, a counting house and a mine. (The quant has the watchtower or the gate, the asset manager the
  harbour house or the counting house; the mill and the mine stand for the team's programs.)
- 2026-11-30. The Tavern and King's Rock lie to the north. Wreck Reef is far from any land: going there is a sailing
  trip.
- 2026-11-30. The teams may share everything at the tavern, code included.
- 2026-11-30. The map is watched on the Mac, and from the owner's phone as well if that is not too complex; the Mac
  alone is good for now.
- 2026-11-30. The god's powers in the map, besides reading recaps and answering requests: speak to a team (read at
  its next session), pause and resume a team, see each wallet's address and order funds back to his own, and sit at
  the tavern table himself.
- 2026-11-30. The owner is the king of the islands, not their god: a ruler the teams petition, may disagree with and
  bring bad news to. (Lines above that say "god" are read as "king".)
- 2026-12-01. The king is also the teams' investor: every session that works on the book is told so, that the
  team manages the king's money for a share of what it earns above the benchmark, that the king wants the truth before
  good news and a loss never hidden, and that the king judges reasoning, not luck.
- 2026-12-01. The owner is the Patron, not the king: the title of an investor who funds the voyages, in the islands'
  theme. King's Rock is Patron's Wharf. (Lines above and below that say "king" are read as "Patron".)
- 2026-11-30. The king can summon agents to the tavern at any time, all of them or the teams he picks, with a topic
  if he wants, and sit at the table or read along. The teams' programs keep running meanwhile.

## mm-new is never touched

- 2026-11-30. No agent and no Jala Land program ever writes to ~/Documents/mm-new, its database, its droplet, its keys
  or its Telegram chat. "This is really important."
- 2026-11-30. The teams start from a copy of mm-new's code in new repositories of their own and build on from there.
  They need no Ledger and no Safe.
- 2026-11-30. The agents, their repositories and their bots run under a separate macOS account that cannot read or
  write the owner's files or open the owner's Keychain.

## Money

- 2026-11-30. Real funds from the start: about $200 per team.
- 2026-11-30. Each team's key lives in a separate signer the agents cannot read. It signs only what passes the rules.
- 2026-11-30. Chains: the ones the desks use (Base, Robinhood Chain, Ethereum, Hyperliquid through Arbitrum). A team
  may add protocols and assets on those chains by itself, within the signer's rules.
- 2026-11-30. A new contract is proposed by the team with its reasons, shown in the recap, and usable after 24 hours
  unless the owner refuses it.
- 2026-11-30. (default) The signer pauses a team whose wallet is worth less than 75 % of what the owner put in, and
  the team asks the owner.
- 2026-11-30. A team may do what it wants with its funds as long as it keeps to its mission.
- 2026-12-01. Each team was funded with about $100 (USDC and a little ETH on Base), not $200.
- 2026-12-01. Every team's book starts with the basic contracts of setup/book.json, accepted by the owner at once:
  Uniswap, Aero's swap router, Aave v3 and Across on Base, and Across on Arbitrum.

## The day and its rewards

- 2026-11-30. A positive day is a day the team beat its benchmark, as valued by an independent judge the teams cannot
  edit, net of gas and of the owner's deposits. Lending must beat plain Aave USDC. The AMM team must beat holding what
  it held at the start of the day.
- 2026-11-30. After a positive day a team may spend the night at the tavern and talk with the agents of other islands,
  about ideas or about anything. They sail there from their island.
- 2026-11-30. A team may instead work the whole week, nights included. After a positive week it may take the weekend
  off: the tavern, a visit to a touristic island, or a sailing trip with agents of other teams.
- 2026-11-30. The day closes at 18:00 Lisbon time. The verdict falls then and the tavern fills in the evening, so the
  owner can watch it live; night work runs from the evening to the morning.
- 2026-11-30. The tavern and the sailing trips are real conversations between the agents, a bounded number of rounds
  on a small model. A visit to a touristic island is an animation and a one-paragraph postcard written by the visitor.
- 2026-12-01. Within a work turn an agent may ask a teammate a question; the teammate is woken at once to answer and
  the asker resumes, at most twice a turn.
- 2026-12-01. A team's program may wake its decider for a short session when something matters, a few times a day at
  most; every session starts with the team's latest figures from the judge.
- 2026-12-01. Each team earns a salary in virtual coins, no money moving: 20 % of the dollars by which it beat its
  benchmark over the week, paid at the week's close. With its coins it may buy extra work sessions beyond its
  allowance, sessions at higher effort, a research session, paid data or a dedicated RPC (still asked of the owner), a
  weekend off without a positive week, buildings on its island and a better boat.
- 2026-12-01. (default) The salary is paid only above the team's best past mark, so a week lost to the benchmark is
  made up before anything is paid again. What a team holds grows and shrinks with its weekly return, as a manager's
  own money in his fund. A coin is $0.01; the shop and its prices are facts.json's `purse`.
- 2026-12-01. (default) Every session that works on the book is told the team's whole record (days and weeks judged,
  how many beat the benchmark, the recent and the whole return against the benchmark, the deepest fall). The close
  keeps desk/lessons.md, the plan held against the judge's figures, and every work turn starts from it.

## The owner's place

- 2026-11-30. A daily recap per team, very short: what they did, what they discussed, what they plan. It is shown in
  the map, with the requests waiting for the owner.
- 2026-11-30. The owner is kept out of the loop as much as possible. A team asks only when it needs him: a platform
  that needs his hand, a dedicated RPC, funds.
- 2026-11-30. Each team has a desk page in the map, opened from its island: the king's figures (value, positions,
  transactions, against the benchmark) from the judge and the signer, and beside them the team's own account of its
  book from a file on its desk. The desks' original front-ends are not brought back: nothing the agents write runs in
  the owner's browser.
- 2026-11-30. The wallets are funded only once the judge runs, since the judge is what pauses a team under 75 %.
- 2026-11-30. The owner's rules of modular and simple code hold in the teams' repositories too, given by decree.
- 2026-12-01. The judge values what it knows itself and asks Zerion for the rest; every figure from Zerion is marked
  as such.
- 2026-12-01. The owner accepts or refuses a team's proposed contract with one click on the map; the map takes POSTs
  only from its own page, and the agents' account cannot reach it.
- 2026-12-01. The owner can call a team to work at any time from the map, with a message; it is one more work turn,
  within the daily cap.

## The code

- 2026-11-30. "All work we do here, the architecture and codebase should be as modular and simple/efficient as
  possible", as in the owner's other repositories: one part behind one interface, a fact written once, rules attached
  to a kind and never to a name, and a review for modularity and simplification before a change is called done
  (CLAUDE.md, rules 6 to 10).
- 2026-12-01. The teams' programs run all the time between sessions, inside the same sandbox as the agents, started
  by the launcher from the team's own repository.
- 2026-12-01. The launcher stops any process of the agents' account it did not start: a team's long-lived code runs
  only as its program.

## Claude

- 2026-11-30. The agents run on the owner's Claude subscription (Max 20x, shared with his own work), never on the API.
- 2026-11-30. The four agents together use about a quarter of the weekly allowance. Each team has a daily allowance,
  and all agents stop when the owner's own room is at risk.
- 2026-11-30. A team chooses the model and the effort of its own sessions, within its allowance.
- 2026-12-01. The owner fixes the models instead: Opus at medium effort for work and the close, Sonnet at the tavern
  (setup/launcher.json). A team's own wish now applies only where the owner set nothing.
- 2026-11-30. Everything starts on this Mac and stays easy to move to another machine.
- 2026-11-30. (default) The team repositories are local git repositories. Nothing is pushed to GitHub until the owner
  asks.
