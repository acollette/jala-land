/**
 * One reading of the land, the judge's only step: read every team's wallet, find the owner's flows since the last
 * reading, ask the 75 % pause where it is due, write the closed days' (and weeks') verdicts and the day's running
 * figures, then judge.json and the state. What the judge cannot value itself it asks of Zerion, when the owner gave a
 * key (gaps.ts). A team the signer does not name is reported empty; nothing stops the judge but a configuration it
 * cannot read.
 */
import { existsSync } from 'node:fs';
import type { Address } from 'viem';
import { kindOf, type Mark } from './benchmarks.js';
import { brief } from './brief.js';
import { addDays, dayOf, endsWeek, lastClosed, mondayOf } from './calendar.js';
import { blockAtTime, clientsFor, servedChains } from './chain.js';
import { filesOf, parseRpc, privateFile, readConfig, readJson, type Places } from './config.js';
import { addFlows, fundedOf, journalFlows, nativeInflow, ownerFlows, priceFlows, type Unpriced } from './flows.js';
import { ASSET_LIST, CHAINS, readPrices, type ChainKey, type Clients } from './frozen.js';
import { fillGaps, type Fill } from './gaps.js';
import { appendVerdicts, readFacts, writeJudge } from './land.js';
import { priceable, withUnpriced } from './market.js';
import { pauseStep } from './pause.js';
import { dayFigures, runningFigures, weekFigures, type Figures, type History } from './periods.js';
import { emptyReport, seriesOf, sendsOf, type TeamReport } from './report.js';
import { transferMoves, v4Received } from './scan.js';
import { signerClient } from './signer.js';
import { KEEP_MS, freshTeam, prune, readState, writeState, type Kept } from './state.js';
import { readMark, readWallet } from './value.js';
import { zerionClient, type Zerion } from './zerion.js';

export interface Deps {
  places: Places;
  now?: () => number;
  /** For the signer and the price sources reached over HTTP. */
  fetcher?: typeof fetch;
  /** The chains' clients (tests: a fake node). */
  clients?: (rpc: Record<string, string>, chains: readonly ChainKey[]) => Clients;
}

export interface Done { at: number; teams: Record<string, { value: number | null; funded: number | null; problems: number }>; lines: number }

const line = (team: string, period: 'day' | 'week', date: string, f: Figures) => ({ team, [period]: date, return: f.return, benchmark: f.benchmark, verdict: f.verdict, startUsd: f.startUsd });
const markKey = (m: Mark): string => `${m.protocol}:${m.chain}:${m.asset}`;

export async function tick(d: Deps): Promise<Done> {
  const now = d.now ?? Date.now, files = filesOf(d.places), fetcher = d.fetcher ?? fetch;
  const facts = readFacts(d.places.landDir);
  const config = readConfig(d.places);
  const rpc = parseRpc(readJson(files.rpc, 'rpc.json'));
  const served = servedChains(facts.chains, rpc);
  const clients = (d.clients ?? clientsFor)(rpc, served.chains);
  const chainOf = (id: number) => { const k = served.chains.find((x) => CHAINS[x].id === id); return k ? { name: k, decimals: CHAINS[k].gas.decimals } : null; };
  let token: string | { error: string };
  try { token = privateFile(config.signer.tokenFile); } catch (e) { token = { error: `the owner's token cannot be read: ${brief(e)}` }; }
  const signer = signerClient({ url: config.signer.url, token, fetcher });
  const state = await readState(files.state);
  state.startedAt ??= new Date(now()).toISOString();
  const watchFrom = Date.parse(config.watchFrom ?? state.startedAt);
  // The owner's address, where his deposits come from and his withdrawals go: the signer's configuration says it.
  const owner = await signer.owner().catch((e: unknown) => ({ error: `the owner's address is not known, so neither are his flows: ${brief(e)}` }));

  // Every chain at one head for every team; the prices and the benchmarks' marks once for all of them.
  const heads: Partial<Record<ChainKey, bigint>> = {}, landProblems = [...served.problems];
  await Promise.all(served.chains.map(async (k) => {
    try { heads[k] = await clients(k).getBlockNumber({ cacheTime: 0 }); } catch (e) { landProblems.push(`${CHAINS[k].name} does not answer: ${brief(e)}`); }
  }));
  const prices = withUnpriced(ASSET_LIST, await readPrices(clients, priceable(ASSET_LIST), fetcher));
  const marks = new Map<string, number | string>();
  for (const t of facts.teams) {
    const m = kindOf(t.benchmark)?.mark;
    if (m && !marks.has(markKey(m))) marks.set(markKey(m), await readMark(clients, m).catch((e: unknown) => `the benchmark's mark could not be read: ${brief(e)}`));
  }

  // Zerion, for what the judge cannot value itself, when the owner gave a key. The error would name the key's file:
  // the sentence says what to do instead.
  let zerion: Zerion | null = null;
  try { if (existsSync(files.zerionKey)) zerion = zerionClient({ key: privateFile(files.zerionKey), fetcher }); } catch { landProblems.push('zerion.key cannot be read, or other accounts can read it (chmod 600): nothing is asked of Zerion'); }

  const reports: Record<string, TeamReport> = {}, done: Done = { at: now(), teams: {}, lines: 0 };
  for (const team of facts.teams) {
    const kind = kindOf(team.benchmark), view = await signer.view(team.id);
    if (!view.address) {
      reports[team.id] = { ...emptyReport(team.benchmark, kind, [...view.problems, 'nothing is valued without the wallet\'s address']), paused: view.paused };
      continue;
    }
    const wallet: Address = view.address, problems = [...landProblems, ...view.problems];
    const old = state.teams[team.id], ts = old && old.address.toLowerCase() === wallet.toLowerCase() ? old : freshTeam(wallet);

    // The logs since the last search (since `watchFrom` at the first): the owner's token flows and the v4 NFTs. A chain
    // not searched this hour is not valued either: a position or a flow could be missing from it.
    // Without the owner's address nothing is searched: the search resumes from the same block once it is known.
    const found: Unpriced[] = [], unsearched: string[] = typeof owner === 'string' ? [] : Object.keys(heads);
    if (typeof owner !== 'string') problems.push(owner.error);
    if (typeof owner === 'string') await Promise.all((Object.entries(heads) as [ChainKey, bigint][]).map(async ([k, head]) => {
      const client = clients(k);
      try {
        const from = ts.scanned[k] !== undefined ? BigInt(ts.scanned[k]) + 1n : await blockAtTime(client, watchFrom);
        const [moves, ids] = await Promise.all([transferMoves(client, k, wallet, owner, from, head), v4Received(client, k, wallet, from, head)]);
        found.push(...ownerFlows(moves, wallet, owner));
        ts.v4[k] = [...new Set([...(ts.v4[k] ?? []), ...ids.map(String)])];
        ts.scanned[k] = Number(head);
      } catch (e) {
        unsearched.push(k);
        problems.push(`the logs of ${CHAINS[k].name} could not be searched: ${brief(e)}`);
      }
    }));

    // Zerion's word on what the judge cannot value itself. A wallet whose last known value leaned on Zerion holds
    // something only Zerion sees: while Zerion does not answer, its value is unknown.
    let fill: Fill | undefined, zerionDown = false;
    const leaned = Boolean(ts.points.findLast((p) => p.value !== null)?.zerion?.length);
    if (zerion) {
      try { fill = fillGaps(await zerion.positions(wallet), served.chains, facts.chains.map((c) => c.name)); } catch (e) {
        zerionDown = true;
        problems.push(leaned ? `Zerion did not answer, and the last value leaned on it, so the value is not known: ${brief(e)}` : `Zerion did not answer, so anything the judge cannot value itself is left out of this hour: ${brief(e)}`);
      }
    }
    const reading = await readWallet({ clients, heads, wallet, prices, v4Ids: Object.fromEntries(Object.entries(ts.v4).map(([k, ids]) => [k, ids.map(BigInt)])), fill, now });
    for (const [k, n] of Object.entries(reading.native)) {
      const f = nativeInflow(k, ts.points.findLast((p) => p.native[k])?.native[k], n, reading.at, CHAINS[k as ChainKey].gas.decimals);
      if (f) found.push(f);
    }
    if (typeof owner === 'string') found.push(...journalFlows(view.journal, owner, chainOf));
    ts.flows = priceFlows(addFlows(ts.flows, found), reading.px);

    const mark = kind?.mark ? marks.get(markKey(kind.mark)) ?? null : null;
    if (typeof mark === 'string') problems.push(mark);
    const point: Kept = { at: reading.at, value: unsearched.length || (zerionDown && leaned) ? null : reading.value, units: reading.units, px: reading.px, mark: typeof mark === 'number' ? mark : null, zerion: reading.zerion, native: reading.native };
    ts.points = prune([...ts.points, point], now());
    const funded = typeof owner === 'string' ? fundedOf(ts.flows) : null;
    if (funded === null && typeof owner === 'string') problems.push('a flow of the owner has no price yet, so what he put in is not known');

    // An hour Zerion did not answer may leave out what only it sees: never a reason to pause.
    const p = pauseStep({ value: zerionDown ? null : point.value, funded, paused: view.paused, asked: ts.asked });
    ts.asked = p.asked;
    let paused = view.paused;
    if (p.ask) {
      try { await signer.pause(team.id, p.ask); ts.asked = true; paused = true; } catch (e) { problems.push(`the 75 % pause could not be asked: ${brief(e)}`); }
    }
    state.teams[team.id] = ts;

    const running = runningFigures({ points: ts.points, flows: ts.flows, kind }, facts.clock, dayOf(facts.clock, now()));
    reports[team.id] = {
      address: wallet, paused, valuedAt: new Date(reading.at).toISOString(), value: point.value, funded,
      positions: reading.positions, fromZerion: reading.positions.filter((x) => x.source === 'zerion').length, series: seriesOf(ts.points, now()), benchmark: { kind: team.benchmark, name: kind?.name ?? null },
      sends: sendsOf(view.journal, view.labels, (id) => facts.chains.find((c) => c.id === id)?.name ?? null),
      problems: [...new Set([...problems, ...reading.problems, ...(running?.problems ?? [])])],
    };
    done.teams[team.id] = { value: point.value, funded, problems: reports[team.id]!.problems.length };
  }

  // The days closed since the last verdict written (a close missed while the judge was stopped is judged now, from
  // the readings kept), the weeks they end, and the day in progress. At the judge's first reading nothing before it is.
  const lines: object[] = [], closed = lastClosed(facts.clock, now());
  const oldest = addDays(dayOf(facts.clock, now() - KEEP_MS), 1);
  const history = (id: string, benchmark: string): History => ({ points: state.teams[id]?.points ?? [], flows: state.teams[id]?.flows ?? [], kind: kindOf(benchmark) });
  for (let day = addDays(state.lastClosed ?? closed, 1); day <= closed; day = addDays(day, 1)) {
    if (day < oldest) continue;
    for (const t of facts.teams) {
      lines.push(line(t.id, 'day', day, dayFigures(history(t.id, t.benchmark), facts.clock, day)));
      if (endsWeek(facts.clock, day)) lines.push(line(t.id, 'week', mondayOf(day), weekFigures(history(t.id, t.benchmark), facts.clock, day)));
    }
  }
  state.lastClosed = closed;
  const today = dayOf(facts.clock, now());
  for (const t of facts.teams) {
    const f = runningFigures(history(t.id, t.benchmark), facts.clock, today);
    // At the very instant of a close the day is the one just judged: its verdict line stands.
    if (f && today !== closed) lines.push(line(t.id, 'day', today, f));
  }

  await appendVerdicts(d.places.landDir, lines);
  await writeJudge(d.places.landDir, { version: 1, updatedAt: new Date(now()).toISOString(), teams: reports });
  await writeState(files.state, state);
  done.lines = lines.length;
  return done;
}
