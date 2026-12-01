# The launcher

The launcher wakes the agents of Jala Land in turns, counts what they spend, runs their conversations and writes the
state the map shows. It runs in the `jala` account, one launcher at a time. An agent is a `claude -p` session in its
team's repository; the launcher is the only thing that starts one.

It meets the rest of the land at three places and nowhere else:

- **the land** (`land/index.mjs`): it reads the facts, the Patron's orders and the judge's two files (`verdicts.jsonl`,
  `judge.json`) from the land's data folder and writes `state.json` there, whole and atomically. It cannot be reached over the network; the owner's side
  sees it only through these files.
- **a team's repository**: it runs the team's sessions and the team's program there, reads the team's desk
  (`desk/next.json`, `desk/view.json`, `desk/recap/`, `desk/petitions/`), takes `desk/ask.json`,
  `desk/answer.json`, `desk/wake.json` and `desk/buy.json` off it once read, writes the Patron's decrees to `desk/decrees/` and the program's log to
  `logs/program/`.
- **its own private folder** (`~/.jala-land`): the subscription token, each team's signer token, its configuration,
  its ledger, the purses' journal, the settings it gives every session and every program, and the stream of every
  session. The agents cannot read it.

Nothing in it knows a team, an agent, an island or a role by its name. A third team is one entry in the land's
`facts.json` (with its agents and its island) and a repository at the path that entry gives.

## Commands

```
node launcher/src/main.mjs doctor                  is this account ready? Run it first, in the jala account.
node launcher/src/main.mjs doctor --free           the same without the one real session
node launcher/src/main.mjs once <team> <kind>      exactly one session now (kind: work or close), for a first trial
node launcher/src/main.mjs run                     the loop; Ctrl-C stops it cleanly
node launcher/src/main.mjs status                  what each team did today, spent, has left; what is due next
```

- Every command takes `--config <file>`. Without it the configuration is `config.json` in the launcher's private
  folder as the defaults place it (`/Users/Jala/.jala-land/launcher/config.json`), and the defaults where that file
  does not exist.
- `run` and `once` take `--dry`: everything is decided and the state is written, but each session is an invented one
  (`src/fake-claude.mjs`, which calls no model). A dry run marks the state `simulated`, counts its sessions in a
  ledger of its own, and refuses to write into a land that is real. A real launcher that finds an invented land
  starts a new one.
- `once` takes `--agent <id>`. Without it a work turn is the first agent's of the team's roster and the close is the
  decider's. A session run alone is in no turn: it is not told how to ask a teammate, and a question it leaves is not
  passed on.
- `run` and `once` first run the checks that cost nothing (the wall, the token, no API key, srt, the land's folder,
  the teams' repositories) and refuse to start if one fails. Only `doctor` runs the real `claude` outside of sessions.
- A stop (SIGINT or SIGTERM) ends the running sessions and the teams' programs, shows nobody at work and leaves a
  valid state. A session
  that was ended this way is not run again: its turn is spent.

## The day

The land runs on the real time, in the land's time zone. The hours are facts of the land (`life` in `facts.json`),
the same for every team. A day of the land runs from one morning (`dayStartsAt`) to the next.

1. **Work turns**, at each hour of `workTurns`: each agent of the team works once, in the roster's order (the quant,
   then the asset manager), one session each, with the questions between them answered within the turn (below). A
   turn nobody could take before the next one strikes is gone, and a turn or a close whose hour struck before the
   launcher first ran this land is not owed. An agent stands at its role's work spot while its session runs and at
   the house otherwise.
2. **The close**, after `clock.dayClosesAt`: the launcher waits for the judge's verdict in `verdicts.jsonl`, at most
   `verdictWaitMinutes`; with no verdict the day has none. Then one session of the team's decider writes
   `desk/recap/<day>.md` and `desk/next.json`, and keeps `desk/lessons.md`: the day's plan held against the judge's
   figures, a lesson added, a lesson the figures proved wrong struck, thirty lines at most. Every work turn starts
   from it, with `desk/handoff.md` and `desk/plan.md`.
3. **The night**, from the close to `nightEndsAt`, is what `desk/next.json` asks under `tonight`: `tavern` (honoured
   only after a positive day, or on a weekend night of a positive week), `work` (the hours of `nightTurns`, like
   work turns), anything else is rest.
4. **The weekend after a positive week** (or one the team bought, "The purse" below), from `weekend.leaves` to
   `weekend.returns`: with `tonight` set to
   `visit:<island>` the team sails to that island and each agent writes a postcard (one tiny session); with `sail`
   it sails to the island the ship alone reaches and talks there with the others who sail. Such a team is not woken
   for work or for the close until it is back. Any other wish is an ordinary weekend of work.

After every session the launcher reads the team's desk: the recap files become the team's recaps in the state (the
three headings as written, each cut at 600 characters), new petition files become petitions (the first line gives
the kind and what is asked), `view.json` becomes the team's `view` (cut to the sizes land/README.md gives, or null
when it is missing or not as described there; it is read at the start too), and `next.json` gives the wishes. A paused team gets no session at all. A crossing is
written as the land computes it (`travel.mjs`), and nothing starts for an agent before it has landed.

## A question within a work turn

At the end of its work an agent may leave one question for a teammate in `desk/ask.json`:

```
{ "to": "<a teammate's id or role, as the land's facts give them>", "text": "<the question, 1,500 characters at most>" }
```

When its session has ended well, the launcher takes the file off the desk and wakes that teammate at once, before
anything else of the team: a session of kind `answer` that resumes the teammate's own last session of this turn
(`claude -p <prompt> --resume <its id>`, which keeps its id and its context), or a new one if it has had none this
turn. Its prompt gives the question and asks for a short answer in `desk/answer.json` (`{ "text": "…" }`, 1,500
characters at most) and nothing else. Then the launcher takes that file too and resumes the asker's session, also as
a session of kind `answer`, with the answer in its prompt (or that none came). The asker goes on with its work and
may ask again.

- An agent asks `askRounds` questions a turn at most. A question beyond them, one not shaped as above or that names
  nobody of the team but the asker, one left by a session that did not end well, and one left anywhere but at the end
  of the asker's own work in a work turn or a wake (at the close, at a table, while answering, in a session run alone) is not
  passed on: the file is taken away all the same, and the agent's next prompt says why.
- Every session of an exchange is a line of the ledger and counts in the allowance like any other; its slot is the
  turn's followed by `/ask:<asker>#<n>`, and `/resume` for the asker's. One that does not fit what is left of the
  team's day ends the exchange. A back-off or a pause holds it; one left from another land day is dropped.
- A night's work turns have the same; the close and the talks have none. While answering, the teammate stands at
  its work spot, as in any session.
- The exchange is in the launcher's notebook in the state (`launcher.asks`, by team; `launcher.notices` keeps what
  an agent is to be told), so a launcher that starts again goes on with one whose next session had not begun.

## A wake called by the team's program

A team's program may ask for its team to be woken when something matters (a sharp move, a position out of range, a
large loss) by writing `desk/wake.json` in its repository:

```
{ "reason": "<why, 500 characters at most>" }
```

At each tick the launcher takes the file off the desk and starts at once a short session of kind `wake` for the
team's decider (the agent that closes the day), at its work spot. Its prompt gives the reason and the time of the call,
points at the program's log, and asks it to act only if something needs it, then to leave behind what a work turn
leaves. A wake is a turn of its own for a question: the decider may ask a teammate as in a work turn (above).

- At most `wakes.perDay` wakes a team a land day, and `wakes.gapMinutes` at least between the starts of two of them.
- A wake called while one of the team's sessions runs waits for it to end. One called while the team is paused or in
  a back-off, while the decider is away from its island, beyond those bounds, that does not fit what is left of the
  team's day, not shaped as above, or while another waits, is dropped; the decider's next prompt says why.
- Every work turn's prompt tells the team this, with the bounds.
- The counts, the last start and the wake that waits are in the launcher's notebook (`launcher.wakes`, by team), so a
  launcher that starts again keeps them.

## A call to work by the Patron

The Patron may call a team to work at any time from the map, with words for it or none (the order `team.call`). The
launcher runs one more work turn for that team as soon as it can: each agent of the roster in its order, a session of
kind `work` exactly as at a work hour (the same prompt, the same question to a teammate, the same leave-behind), whose
prompt has, under who and when, "The Patron called you to work now." and his words when he gave some. Its slot is
`call@<order id>`.

- It waits while a session of the team runs, and comes before the schedule's turn. It is held while the team is
  paused or every session is stopped, and starts when that is over.
- It is dropped while the team is away from its island (its weekend off, the tavern, a summons), and when a session
  of it does not fit what is left of the team's day (the next of the roster is then not woken either). Every agent of
  the team is told why at its next session, and the launcher's log says it.
- One call waits per team at most: another given while it waits gives it the new words. A call waits until the last
  of the roster has started.
- The call that waits is in the launcher's notebook (`launcher.calls`, by team), so a launcher that starts again
  keeps it.

## The judge's figures in every prompt

Every prompt of a work turn, a close, an exchange (`answer`), a wake and a research session starts, under who and
when, with three lines from the land's folder (`src/scores.mjs`): what `judge.json` says of the team's wallet (its
value, what the Patron put in, when it was valued), what `verdicts.jsonl` says of its days (today's running return and
benchmark and the verdict, and the same for the last day before that the judge wrote of), and its record: the days
and weeks judged and how many beat the benchmark, the return against the benchmark's over the last seven judged days
and since the first, compounded, and the deepest fall of the wallet's value from a high in `judge.json`'s series.
Then the team's purse (below), and who the team works for: the Patron is also its investor, whose money it manages for a
share of what it earns above the benchmark, who wants the truth before good news and judges reasoning, not luck
(`investorLine` in `src/prompts.mjs`). A file, a team or a figure that is missing or cannot be read is written "–",
never 0.
A turn at a table and a postcard are not told them.

## The purse

Each team earns a salary in coins, which are not money: nothing moves on any chain (`src/purse.mjs`; the share, the
coin and the shop are the land's facts, `purse` in `facts.json`).

- **The pay.** At each week's close the team is paid `share` of the dollars by which it beat its benchmark that week:
  the week's return less the benchmark's, times the wallet's value at the week's start (`startUsd`), all from the
  judge's line of the week. It is paid only above the team's best past mark: the excess dollars are added up week
  after week, and only what passes their highest sum so far is paid. A week the judge could not value pays nothing.
- **The growth.** At each week's close what the purse holds grows or shrinks by the team's return for the week.
- **The shop.** A session leaves `desk/buy.json`: `{ "item", "for", "note" }`, or a list of them (three at most a
  session). The launcher takes it off the desk when the session ends and buys each in turn where the purse allows: a
  `session` waits in the launcher's notebook (`launcher.bought`, by team) and starts as soon as the agent it is for
  is at home and its team has no session running, beyond the day's allowance; a `petition` goes to the Patron, and its
  coins come back if he refuses it; a `weekend` makes the week's weekend off the team's as a positive week would; a
  `build` or a `boat` is owned at once and drawn on the map. What was bought and what was not, and why, is told to
  the buyer at its next session.
- **The record.** Every purchase and every refund is a line of the purses' journal (`purse.jsonl` in the private
  folder, `purse.dry.jsonl` for a dry run). The purse is never kept: it is worked out again at every tick from the
  judge's weeks and the journal, and written in the state as each team's `purse` (land/README.md).
- Every prompt that works on the book tells the purse; a work turn, a close and a research session also tell how the
  salary is paid and what the shop sells. A `research` session is a long one, bought, that builds the team's tools and
  sends no transaction.

## The teams' programs

A team's program is its bot: an ordinary program that runs all the time, between its sessions too. A team declares
it in its own repository, as the script `program` of its `package.json` (for instance `"program": "tsx
markets/bot/src/main.ts"`); a repository without that script has no program. The launcher knows no program by name.

- `run` starts each team's program when it starts, and again each time one of the team's sessions ends, so that it
  runs the code the session left. `once` starts none, and neither does a dry run (its sessions are invented, its
  programs would be real).
- A program is `pnpm run --silent program` in the team's repository, inside srt (`@anthropic-ai/sandbox-runtime`,
  the launcher's one dependency, pinned in its lockfile), in a process group of its own: the end of a session never
  ends it, and the launcher's stop ends it with all it started.
- Its sandbox is the sessions' (`src/settings.mjs` makes both from the same keys): it cannot read the private folder,
  it writes in its team's repository and nowhere else, it reaches the hosts of `settings.allowedDomains` and the local
  ports the wall lets through. Its environment is a session's without the subscription token: `HOME`, `PATH`,
  `sessionEnv`, `JALA_SIGNER_URL` and the team's own `JALA_SIGNER_BEARER`; srt adds the proxy's variables and a
  `TMPDIR` inside the repository (`logs/program/tmp`).
- What it writes goes to `logs/program/output.log` in the repository, with a line from the launcher at each start
  and each end. Past `program.logBytes` the log becomes `output.log.1` and a new one begins. Both seeds' `.gitignore`
  ignore `logs/`, so the log is never committed.
- A program that ends by itself is started again after `program.retrySeconds.first` seconds, a wait that doubles up
  to `.max`; one that had run for `.max` or longer starts from `.first` again.
- The state's `programs.running` of the team says it: true while it runs, false while it is down, null when the
  team declares no program. A work turn's prompt tells the agent the same, and where the log is.

## Strays

A team's long-lived code runs only as its program. Anything else of the agents' account that the launcher did not
start is a stray, and `run` stops it (`src/strays.mjs` chooses, `src/sweep.mjs` lists and signals): every
`strays.everySeconds`, and right after each session ends, before the team's program is started again.

- The launcher lists the machine's processes (`ps -axww -o pid=,ppid=,pgid=,uid=,command=`) and the working folder
  of each of the account's (`lsof -a -u <uid> -d cwd -Fn`), itself, outside any sandbox.
- A stray is a process of the account whose working folder is a team's repository or lies in one, or whose command
  names a path in one; and that is not the launcher, nor one of its ancestors, nor one it started (its descendants by
  the chain of parents: the sessions, the programs and all they run), nor in the process group of a session or a
  program that runs. The rule is positive: macOS's own processes of the account (distnoted, lsd, cfprefsd, trustd,
  mdworker, mdbulkimport...) run from `/System` or `/usr` with `/` as their folder and are never chosen.
- Each is sent SIGTERM, and SIGKILL if it is still there with the same command 5 seconds later. The launcher's log
  says its pid, its command and its team; every agent of the team is told at the top of its next session ("A process
  of yours outside your sessions and your program was stopped: ..."), and a work turn's prompt says that the launcher
  stops any process left running.
- `once` and a dry run sweep nothing: they start no program, and what runs of the teams is not theirs to stop.

## The allowance

Every session that was started is one line of the ledger: when, the team, the agent, the kind, the turn it was, the
model and effort granted, its cap, and what Claude Code reported (`subtype`, `is_error`, turns, duration,
`total_cost_usd`, the four token counts, `modelUsage`). A figure the session did not report is null.

- Each team has `dailyCapUsd` a day of the land, in dollars of Claude Code's own list-price estimate, and each kind
  of session a cap passed as `--max-budget-usd`. A session whose cap does not fit what is left of the team's day is
  not started, and the team's `note` in the state says why. A session that ended without reporting its cost counts
  as its whole cap. The state's `allowance` of each team (`{ day, spentUsd, capUsd }`) says what the land's day has
  counted so far, for the map's desk page.
- A session the team bought with its coins (above) is started whatever is left of the day, at the effort it was bought
  with; its line in the ledger says `bought: true`, and it counts nothing against the day's allowance.
- The team's wish for a model and an effort (`desk/next.json`) is granted when both are on the configuration's
  lists; otherwise the default is used. A turn at a table and a postcard always run on their own small model. Every
  prompt says what was granted and what is left.
- A session that ends on the subscription's limit, on a refused login, or because `claude` could not be started stops
  every session for `backoffMinutes`; the state's `backoff` says so. A session that failed is never run again.

## Conversations

A night at the tavern, a sailing trip and a summons by the Patron are one mechanism. The talk opens when its speakers,
two at least, have all arrived (and, for the tavern's night, not before `talkOpensAt`). The speakers take turns for
`talkRounds` rounds; a turn is one small session of the speaker in its own repository, whose prompt carries the
topic and the talk so far and whose answer is its line, added to the state's conversation as it comes. At the end
each speaker gets one last turn to write what it takes home in `desk/ideas.md`; its answer is a summary of three
lines, and one per team is added under "Discussed" in the team's recap of the day. A talk ends at the night's end
(a sailing trip, at the weekend's return) even if its rounds are not done.

## The Patron's orders

Read from `orders.jsonl`, each carried out once (the state keeps the id of the last one):

| order | what the launcher does |
| --- | --- |
| `decree` | an entry in the state and a file in the team's `desk/decrees/`; every prompt names the decrees the team has not read, and they are marked read when a session that was shown them ends well |
| `team.pause`, `team.resume` | the team gets no session while paused; its agents stay where they are |
| `team.call` | one more work turn for the team as soon as it can, with the Patron's words (above, "A call to work by the Patron") |
| `tavern.summon` | the named teams (all of them if none is named) sail to the tavern at once, an agent in a session when its session ends; they talk on the Patron's topic; a talk in progress ends first |
| `tavern.say` | the Patron's line enters the conversation where it was said and the next speaker is given it; he sits at the table; the talk lasts until someone has answered |
| `tavern.dismiss` | the talk ends where it is, the summons too, and tonight's table stays empty |
| `petition.answer` | the petition's state changes and the team is told by a decree; for a `contract` the answer is only recorded (the signer is the owner's) |

An order of another kind, or one that names nothing known, is skipped and logged.

## Configuration

`config.example.json` states every key with its default; a configuration file gives only what differs.

| key | what it is |
| --- | --- |
| `home`, `path` | the account's home and the only `PATH` a session gets |
| `claude` | the program that runs a session, found on `path` |
| `landDir` | the land's data folder: `facts.json`, `state.json`, `orders.jsonl`, `verdicts.jsonl`, `judge.json` |
| `privateDir` | the folder the agents must never read: `claude-token`, `signer/<team>.token` (each team's signer token, put there by the owner's `setup/signer.sh`), and `launcher/` (configuration, ledger, lock, settings, `programs/<team>.json` with each program's srt settings, `sessions/<day>/` with each session's stream) |
| `tickSeconds` | how often the launcher looks at the clock, the orders and the verdicts |
| `sessionsAtOnce` | how many sessions may run at the same time (never two of one team) |
| `activityWriteMs` | the least time between two writes of the state while sessions run |
| `dailyCapUsd` | each team's allowance for a day of the land |
| `models`, `efforts` | what a team may ask for in `desk/next.json` |
| `defaultModel`, `defaultEffort` | what a session gets when the wish is not on the lists |
| `sessions.<kind>` | for `work`, `close`, `talk` (a turn at a table), `postcard`, `answer` (both sides of a question within a work turn), `wake` (a wake called by the team's program) and `research` (a long session a team bought): `capUsd`, `minutes` (the wall-clock limit after which the session is ended), and optionally the `model` and `effort` that kind always runs on |
| `askRounds` | how many questions an agent may ask its teammates in one work turn (0: none) |
| `wakes` | `perDay`, how many wakes a team's program may call a land day (0: none), and `gapMinutes`, the least time between the starts of two |
| `verdictWaitMinutes` | how long the close waits for the judge |
| `backoffMinutes` | how long every session stops after the subscription's limit or a refused login |
| `sessionEnv` | more variables for every session; `{team}` in a value is the team's id. An API key, the subscription token and the signer's two variables are refused here |
| `signerUrl` | where the signer listens, given to every session as `JALA_SIGNER_URL` (`http://127.0.0.1:9470`) |
| `wall.closed`, `wall.open` | local ports that must be closed to this account, and ports that are its own |
| `wall.selfTestPort` | also prove the wall is up: this port, which the wall keeps closed and the launcher opens itself for the test, must be closed to it (null: no such test) |
| `settings.allow` | the permissions every session has without asking |
| `settings.sandbox` | `enabled` and `allowUnsandboxedCommands` |
| `settings.allowedDomains` | the hosts a session's commands may reach |
| `program` | the teams' programs: the `script` of `package.json` that is a team's program, the `folder` of the repository its log and temporary files go to, `logBytes` (the log's bound), `retrySeconds` (`first` and `max`, the wait after a crash), and `srt` (null: the one installed with the launcher; the tests name a stand-in) |
| `strays` | `everySeconds`, how often the account's strays are stopped, besides after each session (null: they never are) |
| `doctor` | the one real session of the doctor: its `model`, `effort`, `capUsd`, `minutes`, the allowed `domain` it tries, the `loopbackPort` it tries |

The team repositories are not in the configuration: each is the `repository` of its team in the land's facts.

The settings file given to every session with `--settings` is generated from these keys (`src/settings.mjs`):
`permissions.allow` from `settings.allow`; `permissions.deny` with `Read` and `Edit` of the private folder;
`permissions.blockWritesOutsideWorkingDirectories`, always on, so that an agent's file tools write in its team's
repository and nowhere else; `sandbox.enabled`, `sandbox.allowUnsandboxedCommands`; `sandbox.filesystem.denyRead`
with the private folder; `sandbox.network.allowedDomains`; `sandbox.network.allowLocalBinding`, always on, so that a
team's programs reach their database and the signer (which local ports they reach is the wall's to say).

A program's srt settings come from the same keys and the same function's walls: `filesystem.denyRead` with the
private folder, `filesystem.allowWrite` with the team's repository alone (srt allows no write that is not named,
where Claude Code allows the session's own folder), `network.allowedDomains`, `network.allowLocalBinding`. srt
requires `denyWrite` and `deniedDomains`, which are empty. Nothing of the session's sandbox is left out: its
permission rules are about Claude Code's own tools, which a program does not have.

A session's environment is only `HOME`, `PATH`, `CLAUDE_CODE_OAUTH_TOKEN` (read from the token file for each
session), `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, `sessionEnv`, and the signer's two variables (`src/signer.mjs`):
`JALA_SIGNER_URL`, from `signerUrl`, and `JALA_SIGNER_BEARER`, the content of `<privateDir>/signer/<team>.token` read
for each session, the team's own and no other's. A team whose file is missing gets no `JALA_SIGNER_BEARER` and cannot
sign. The token is passed in the environment, not as a file, because the sandbox keeps a session from reading the
private folder, and a file a session could read, the other team's session (the same account) could read too.

## The doctor

One line per check; it exits non-zero when a check that must pass fails.

- The wall: each port of `wall.closed` is closed to this account; the wall is up (`wall.selfTestPort`). Ports of
  `wall.open` are reported, since a refusal looks the same whether the wall closes a port or nothing listens.
- The token file exists, with mode 600, and is not empty. No API key is in the environment. srt is installed.
- The land's folder is writable and its `facts.json` readable.
- Each team's repository exists, is a git repository and has the role file of each of its agents.
- Reported only: whether each team's signer token is there.
- Then one tiny real session on `doctor.model`, in a temporary folder, with the launcher's settings. Each answer is
  read from a file a hook or a command wrote, not from the model's words:
  - a `SessionStart` hook given through `--settings` does not see `CLAUDE_CODE_OAUTH_TOKEN` (and, by running at all,
    shows that the settings file is applied in print mode);
  - a command the agent runs does not see it either, cannot read the token file, and cannot write outside its
    working folder;
  - a command the agent runs does see `JALA_SIGNER_URL` and `JALA_SIGNER_BEARER` as the launcher gives them, so that
    the scrub of credentials does not take them away; the token is a harmless text here, never a real one;
  - a command reaches `doctor.domain`;
  - the Write tool cannot write outside the working folder;
  - reported only: whether a command reaches `127.0.0.1:<doctor.loopbackPort>` from inside the sandbox.

- Then the same commands as a team's program: a temporary repository whose `program` script runs them, started as
  the launcher starts a program (srt, pnpm, the program's environment with the same harmless signer token). It must
  have run to its end; it must not see `CLAUDE_CODE_OAUTH_TOKEN`, must see the signer's two variables, must not read
  the token file or write outside its folder, and must reach `doctor.domain`; the loopback port is reported.

None of the behaviours of that session or of that program is known until the doctor has run in the `jala` account.

## The files

- `src/main.mjs`: the command line. `src/launcher.mjs`: the effects around the tick (files, processes, timers).
- `src/tick.mjs`: one tick and the end of a session, pure: what should happen now. `src/schedule.mjs`: what a team
  should be doing at an instant. `src/conversation.mjs`: a talk's steps, and the notebook. `src/ask.mjs`: a question
  within a work turn, its steps. `src/wake.mjs`: a wake called by a team's program, its steps. `src/call.mjs`: a call
  to work by the Patron, its steps. `src/orders.mjs`: the Patron's orders.
- `src/session.mjs`: one `claude -p` process. `src/stream.mjs`: its stream-json output folded into figures and
  activity, pure. `src/settings.mjs`: the settings file. `src/prompts.mjs`: what an agent is told, pure.
  `src/scores.mjs`: the team's figures from the judge, and its record, in words, pure. `src/purse.mjs`: the salary,
  the purse and the shop, pure.
- `src/ledger.mjs`, `src/allowance.mjs`: what was spent, what is granted. `src/desk.mjs`, `src/desk-read.mjs`: a
  team's desk on the disk, and what its files mean.
- `src/signer.mjs`: what a session is given to reach the signer.
- `src/program.mjs`: what a team's program is and how it is started, pure. `src/supervisor.mjs`: the programs'
  processes, their restarts and their logs.
- `src/strays.mjs`: which processes of the account are strays, and what the team is told, pure. `src/sweep.mjs`:
  listing and signalling them.
- `src/config.mjs`, `src/lock.mjs`, `src/land-start.mjs`, `src/status.mjs`, `src/when.mjs`, `src/checks.mjs`,
  `src/doctor.mjs`.
- `src/fake-claude.mjs`: the stand-in for `claude` that `--dry` and the tests run. `src/fake-srt.mjs`: the stand-in
  for srt that the tests run (it runs the program with no sandbox at all). `src/testing.mjs`: a whole land
  in a temporary folder, for the tests.
- `src/*.test.mjs`: `node --test` in this folder runs them. They never run the real `claude`, nor srt.
- `package.json`, `pnpm-lock.yaml`: srt, installed in the jala account by `setup/jala-install.sh`
  (`pnpm install --frozen-lockfile`); `setup/handoff.sh` hands the launcher over without its `node_modules`.
