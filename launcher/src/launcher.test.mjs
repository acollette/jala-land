import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, appendFile, readdir, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { islandOf, islandsOfKind, spotFor, agentsOf, deciderOf, crossingMs } from '../../land/index.mjs';
import { pathsOf } from './config.mjs';
import { readLedger } from './ledger.mjs';
import { programFiles } from './program.mjs';
import { createLauncher } from './launcher.mjs';
import { called, islandName } from './prompts.mjs';
import { makeWorld, testFacts } from './testing.mjs';

// The tests name nobody: the two teams, their agents and the islands are whatever the land's facts say.
const F = testFacts(), [AMM, LEND] = F.teams.map((t) => t.id), firstOf = (team) => agentsOf(F, team)[0].id, deciderIn = (team) => deciderOf(F, team).id, VISIT = islandsOfKind(F, 'visit')[0].id;

const MIN = 60000;
const mkdirAndWrite = async (file, text) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, text); };
const order = (w, o) => appendFile(path.join(w.landDir, 'orders.jsonl'), `${JSON.stringify({ id: `o-${String(w.clock.t).padStart(13, '0')}-${String(w.orders = (w.orders ?? 0) + 1).padStart(4, '0')}`, time: new Date(w.clock.t).toISOString(), ...o })}\n`);
/** Move the clock, tick, let the sessions that started end, and read the state as written: it must be valid. */
async function step(w, launcher, t) {
  w.clock.t = t;
  await launcher.tick();
  await launcher.settled();
  return w.written();
}
/** Tick minute by minute until nothing more starts and `done` holds. */
async function until(w, launcher, done, limit = 120) {
  for (let k = 0; k < limit; k++) { const state = await step(w, launcher, w.clock.t + MIN); if (done(state)) return state; }
  throw new Error(`never happened; the launcher said:\n${w.lines.join('\n')}`);
}
const places = (state, facts, teamId) => agentsOf(facts, teamId).map((a) => { const w = state.agents[a.id].where; return w.kind === 'at' ? `${w.island}/${w.spot}` : `to ${w.to.island}`; });

test('a day of two teams: the work turns in order, the close, the desk picked up, wishes, the allowance, a pause, a night at the tavern', async (t) => {
  const DAY = '2026-12-01';
  const closeOf = (tonight, extra = {}) => ({ when: 'the close of', cost: 0.3, result: 'Closed.', write: { [`desk/recap/${DAY}.md`]: '# Recap\n\n## Did\nRead the code and ran the checks.\n\n## Discussed\nWhere to start.\n\n## Plan\nA first position, dry.\n', 'desk/next.json': JSON.stringify({ model: 'opus', effort: 'high', tonight, note: '' }), ...extra } });
  const w = await makeWorld(t, {
    config: { dailyCapUsd: 6 },
    wishes: { [AMM]: { model: 'opus', effort: 'high', tonight: 'work', note: '' }, [LEND]: { model: 'gpt-9', effort: 'high', tonight: 'work', note: '' } },
    rules: {
      [AMM]: [
        closeOf('tavern', { 'desk/petitions/001-router.md': 'contract: allow the new router on Base.\nIt saves a hop.\n', 'desk/petitions/002-node.md': '`rpc` A dedicated node for the bot.\n', 'desk/view.json': JSON.stringify({ updatedAt: '2026-12-01T17:30:00Z', summary: 'In range all day.', positions: [], watching: ['the gas'] }) }),
        { when: 'take home', result: 'We compared gas costs.\nThe quant will measure the hedge.\nNothing else.\nA fourth line that is not kept.', cost: 0.02 },
        { when: 'It is your turn', name: firstOf(AMM), result: 'The quant speaks.', cost: 0.02 }, { when: 'It is your turn', result: 'The manager answers.', cost: 0.02 },
        { when: 'work turn', cost: 0.5, record: true },
      ],
      [LEND]: [closeOf('work'), { when: 'work turn', cost: 2.4 }],
    },
  });
  const { facts, config } = w, [amm, lend] = facts.teams, quant = (team) => agentsOf(facts, team.id)[0].id, manager = (team) => deciderOf(facts, team.id).id;
  const home = (team) => islandOf(facts, team.island), house = (team) => `${team.island}/${spotFor(home(team), 'rest')}`, hub = islandsOfKind(facts, 'tavern')[0], table = `${hub.id}/${spotFor(hub, 'table')}`;
  // The first team has its signer token; the second has none yet.
  await mkdir(pathsOf(config).signerTokens, { recursive: true });
  await writeFile(path.join(pathsOf(config).signerTokens, `${amm.id}.token`), `${'s'.repeat(64)}\n`, { mode: 0o600 });
  const launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  const ledger = () => readLedger(pathsOf(config).ledger), kinds = async (team) => (await ledger()).filter((e) => e.team === team.id).map((e) => `${e.agent} ${e.kind}`);

  // Before the first turn: an empty land, everyone at home, nothing invented, nobody at work.
  let state = await step(w, launcher, w.at(DAY, 8, 50));
  assert.equal(state.simulated, false);
  assert.deepEqual([places(state, facts, amm.id), places(state, facts, lend.id)], [[house(amm), house(amm)], [house(lend), house(lend)]]);
  assert.deepEqual(await ledger(), []);
  for (const a of Object.values(state.agents)) assert.deepEqual([a.activity, a.session], [null, null]);

  // 09:00: the first of each roster works, at its own work spot; when it stops it is at the house again, and the second works.
  w.clock.t = w.at(DAY, 9, 0);
  await launcher.tick();
  state = await w.written();
  for (const team of [amm, lend]) {
    const a = state.agents[quant(team)];
    assert.deepEqual([a.where.island, home(team).spots[a.where.spot].role, a.activity?.tool ?? null, typeof a.session], [team.island, a.role, null, 'string']);
    assert.equal(places(state, facts, team.id)[1], house(team));
  }
  await launcher.settled();
  state = await w.written();
  for (const team of [amm, lend]) assert.equal(state.agents[quant(team)].activity, null);
  state = await step(w, launcher, w.at(DAY, 9, 1));
  state = await step(w, launcher, w.at(DAY, 9, 2));
  assert.deepEqual(await kinds(amm), [`${quant(amm)} work`, `${manager(amm)} work`]);
  assert.deepEqual(await kinds(lend), [`${quant(lend)} work`, `${manager(lend)} work`]);
  assert.deepEqual(places(state, facts, amm.id), [house(amm), house(amm)]);
  await step(w, launcher, w.at(DAY, 9, 30)); // a turn is given once
  assert.equal((await ledger()).length, 4);

  // The wish of the first team is on the list and granted; the second asked for a model nobody knows and got the default.
  const first = (await ledger()).find((e) => e.agent === quant(amm)), third = (await ledger()).find((e) => e.agent === quant(lend));
  assert.deepEqual([first.model, first.effort, first.capUsd, first.costUsd, first.subtype, first.isError, first.numTurns, first.inputTokens], ['opus', 'high', 2.5, 0.5, 'success', false, 3, 1200]);
  assert.deepEqual([third.team, third.model, third.effort, third.day, third.slot], [lend.id, 'sonnet', 'medium', DAY, `day@${DAY}/09:00`]);
  const said = JSON.parse((await readFile(path.join(w.repo(amm.id), '.fake-claude.log'), 'utf8')).split('\n')[0]);
  const flag = (name) => said.argv[said.argv.indexOf(name) + 1];
  assert.deepEqual([flag('--model'), flag('--effort'), flag('--max-budget-usd'), flag('--permission-mode'), flag('--output-format'), flag('--name')], ['opus', 'high', '2.5', 'dontAsk', 'stream-json', quant(amm)]);
  assert.equal(flag('--append-system-prompt-file'), path.join(w.repo(amm.id), 'roles', `${facts.agents[0].role}.md`));
  assert.equal(flag('--settings'), pathsOf(config).settings);
  assert.equal(said.cwd.endsWith(path.join('teams', amm.id)), true);
  assert.deepEqual(Object.keys(said.env).filter((k) => k !== '__CF_USER_TEXT_ENCODING').sort(), ['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', 'HOME', 'JALA_SIGNER_BEARER', 'JALA_SIGNER_URL', 'PATH']);
  assert.deepEqual([said.env.JALA_SIGNER_URL, said.env.JALA_SIGNER_BEARER], [config.signerUrl, '(64 characters)']); // the fake writes a token's length only
  assert.ok(flag('-p').startsWith(`You are ${called(facts, quant(amm))}, of ${islandName(facts, amm.island)}. It is Tuesday 2026-12-01, 09:00`));
  assert.match(flag('-p'), /granted this session the model opus at effort high, as the team asked.*up to \$2\.50; the team has \$6\.00 left today of \$6\.00/s);

  // A paused team gets no session at all; resumed, its turn no longer fits what is left of its day, and the state says why.
  w.clock.t = w.at(DAY, 13, 55);
  await order(w, { kind: 'team.pause', team: lend.id });
  state = await step(w, launcher, w.at(DAY, 13, 56));
  assert.deepEqual([state.teams[lend.id].status, state.orders.count], ['paused', 1]);
  await step(w, launcher, w.at(DAY, 14, 0));
  state = await step(w, launcher, w.at(DAY, 14, 1));
  assert.equal((await kinds(amm)).length, 4);
  assert.equal((await kinds(lend)).length, 2);
  await order(w, { kind: 'team.resume', team: lend.id });
  state = await step(w, launcher, w.at(DAY, 15, 0));
  assert.equal((await kinds(lend)).length, 2);
  assert.match(state.teams[lend.id].note, /a session \(work\) was not started: \$1\.20 is left of today's \$6\.00, and it may cost \$2\.50/);
  assert.equal(state.teams[amm.id].note, null);

  // 18:00: the close waits for the judge. The first team's verdict falls; the second's never does, and its close comes after the wait.
  state = await step(w, launcher, w.at(DAY, 18, 0));
  assert.match(state.teams[amm.id].note, /waiting for the judge's verdict/);
  await writeFile(path.join(w.landDir, 'verdicts.jsonl'), `${JSON.stringify({ team: amm.id, day: DAY, return: 0.0042, benchmark: 0.001, verdict: 'positive' })}\n`);
  state = await step(w, launcher, w.at(DAY, 18, 2));
  assert.deepEqual(state.teams[amm.id].day, { date: DAY, return: 0.0042, benchmark: 0.001, verdict: 'positive' });
  assert.deepEqual(state.teams[lend.id].day, { date: DAY, return: null, benchmark: null, verdict: null }); // unknown, never zero
  assert.deepEqual((await kinds(amm)).slice(4), [`${manager(amm)} close`]);
  assert.equal((await kinds(lend)).length, 2);
  state = await step(w, launcher, w.at(DAY, 18, 10));
  assert.deepEqual((await kinds(lend)).slice(2), [`${manager(lend)} close`]);
  const closes = (await ledger()).filter((e) => e.kind === 'close');
  assert.deepEqual(closes.map((e) => [e.model, e.capUsd]), [['opus', 1], ['sonnet', 1]]);

  // What the close left on the desk is in the state: the recap as written, the team's view, the petitions, the wish for the night.
  assert.deepEqual(state.teams[amm.id].view, { updatedAt: '2026-12-01T17:30:00.000Z', summary: 'In range all day.', positions: [], watching: ['the gas'] });
  assert.equal(state.teams[lend.id].view, null);
  const { allowance } = state.teams[amm.id];
  assert.deepEqual([allowance.day, allowance.capUsd, Math.round(allowance.spentUsd * 100)], [DAY, 6, 230]); // four work sessions and the close
  assert.deepEqual(state.teams[amm.id].recaps, [{ day: DAY, did: 'Read the code and ran the checks.', discussed: 'Where to start.', plan: 'A first position, dry.' }]);
  const [router, node] = state.petitions;
  assert.deepEqual([router.id, router.team, router.kind, router.text, router.state], [`${amm.id}-001-router`, amm.id, 'contract', 'allow the new router on Base.', 'waiting']);
  assert.equal(Date.parse(router.usableAt) - Date.parse(router.time), facts.life.contractUsableAfterHours * 3600000);
  assert.deepEqual([node.kind, node.text, node.usableAt], ['rpc', 'A dedicated node for the bot.', null]);

  // A positive day and a wish for the tavern: the team sails there together, as long as the sea asks; the other stays.
  const sailing = state.agents[quant(amm)].where;
  assert.deepEqual([sailing.kind, sailing.to.island, sailing.with, sailing.departedAt], ['travelling', hub.id, [manager(amm)], new Date(w.at(DAY, 18, 10)).toISOString()]);
  assert.equal(Date.parse(sailing.arrivesAt) - Date.parse(sailing.departedAt), Math.floor(crossingMs(facts, amm.island, hub.id)));
  state = await step(w, launcher, w.at(DAY, 18, 11));
  assert.deepEqual(places(state, facts, lend.id), [house(lend), house(lend)]);
  assert.deepEqual([places(state, facts, amm.id), state.tavern.table, state.tavern.conversation], [[table, table], [quant(amm), manager(amm)], []]);

  // The talk opens at its hour, a line at a time, each speaker in turn; then each takes home what it keeps, and a
  // summary of three lines goes to the team's recap of the day.
  state = await step(w, launcher, w.at(DAY, 19, 0));
  assert.deepEqual(state.tavern.conversation.map((l) => [l.who, l.text]), [[quant(amm), 'The quant speaks.']]);
  state = await until(w, launcher, (s) => s.launcher.talk === null);
  const turns = facts.life.talkRounds * 2;
  assert.deepEqual(state.tavern.conversation.map((l) => l.who), Array.from({ length: turns }, (_, k) => [quant(amm), manager(amm)][k % 2]));
  assert.equal(state.tavern.conversation[1].text, 'The manager answers.');
  const talks = (await ledger()).filter((e) => e.kind === 'talk');
  assert.deepEqual([talks.length, talks[0].model, talks[0].effort, talks[0].capUsd, talks[0].slot, talks.at(-1).slot], [turns + 2, 'haiku', 'low', 0.4, `tavern@${DAY}#0`, `tavern@${DAY}/home`]);
  assert.equal(state.teams[amm.id].recaps[0].discussed, 'Where to start.\nAt the table: We compared gas costs. The quant will measure the hedge. Nothing else.');
  assert.deepEqual(places(state, facts, amm.id), [table, table]);

  // The second team asked for a night of work, and nothing is left for it. Nobody was woken twice, nothing ran in dry mode.
  state = await step(w, launcher, w.at(DAY, 22, 0));
  assert.match(state.teams[lend.id].note, /a session \(work\) was not started: \$0\.90 is left/);
  assert.equal((await kinds(lend)).length, 3);

  // The night ends: the first team sails home; in the morning a new day is on the plaques, with nothing known of it.
  state = await step(w, launcher, w.at('2026-12-02', 5, 30));
  assert.deepEqual(places(state, facts, amm.id), [`to ${amm.island}`, `to ${amm.island}`]);
  state = await step(w, launcher, w.at('2026-12-02', 7, 0));
  assert.deepEqual([places(state, facts, amm.id), state.tavern.table], [[house(amm), house(amm)], []]);
  assert.deepEqual(state.teams[amm.id].day, { date: '2026-12-02', return: null, benchmark: null, verdict: null });
  assert.equal(state.teams[lend.id].note, null);
  // Every session left its stream in the launcher's own folder, and the launcher never complained.
  assert.equal((await readdir(path.join(pathsOf(config).sessionsDir, DAY))).length, (await ledger()).length);
  assert.deepEqual(w.lines.filter((l) => /not written|failed|not read/.test(l)), []);
  await launcher.stop();
});

const prompts = async (w, teamId) => (await readFile(path.join(w.repo(teamId), '.fake-claude.log'), 'utf8')).trim().split('\n').map((l) => { const { argv } = JSON.parse(l); return { name: argv[argv.indexOf('--name') + 1], prompt: argv[argv.indexOf('-p') + 1] }; });

test('the Patron\'s orders: a summons seats the teams at once and they talk; his line is heard by the next speaker; decrees and answers reach the desks', async (t) => {
  const DAY = '2026-12-01', speak = [{ when: 'It is your turn', result: 'A line.', record: true }, { when: 'take home', result: 'One line of summary.', record: true }, { when: 'work turn', record: true }];
  const w = await makeWorld(t, { rules: { [AMM]: speak, [LEND]: speak }, start: [DAY, 8, 0] });
  const { facts, config } = w, [amm, lend] = facts.teams, hub = islandsOfKind(facts, 'tavern')[0], patron = facts.patron.id;
  await mkdirAndWrite(path.join(w.repo(amm.id), 'desk/petitions/001-gas.md'), 'funds: forty dollars of gas on Base.\n');
  const launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  let state = await step(w, launcher, w.at(DAY, 10, 0)); // the 09:00 turn is in force: the first of each roster works
  assert.deepEqual(state.petitions.map((p) => [p.id, p.kind, p.state]), [[`${amm.id}-001-gas`, 'funds', 'waiting']]);

  // A decree becomes a file on the team's desk and is read at the team's next session; a petition's answer too.
  await order(w, { kind: 'decree', team: amm.id, text: 'Hold the hedge.' });
  await order(w, { kind: 'petition.answer', petition: `${amm.id}-001-gas`, answer: 'grant' });
  await order(w, { kind: 'funds.back', team: amm.id }); // an order the launcher does not know
  await order(w, { kind: 'team.pause', team: 'nobody' });
  state = await step(w, launcher, w.at(DAY, 10, 1));
  assert.deepEqual([state.orders.count, state.petitions[0].state, state.petitions[0].by], [4, 'granted', patron]);
  assert.deepEqual(state.decrees.map((d) => [d.team, d.text]), [[amm.id, 'Hold the hedge.'], [amm.id, 'Your petition (funds: forty dollars of gas on Base.) is granted.']]);
  const files = (await readdir(path.join(w.repo(amm.id), 'desk/decrees'))).sort();
  assert.equal(files.length, 2);
  assert.match(await readFile(path.join(w.repo(amm.id), 'desk/decrees', files[0]), 'utf8'), /^# The Patron's decree of 2026-12-01 10:01\n\nHold the hedge\.\n$/);
  assert.equal(w.lines.filter((l) => /skipped: it is no order the launcher knows/.test(l)).length, 2);
  const second = (await prompts(w, amm.id)).at(-1); // the manager's turn, started at 10:01, was told of both
  assert.match(second.prompt, new RegExp(`The Patron has decreed since your team last read him: desk/decrees/${files[0]}, desk/decrees/${files[1]}\\. Read them before anything else\\.`));
  assert.ok(state.decrees.every((d) => d.readAt !== null));

  // The summons: everyone sails to the tavern at once; the talk starts only when all of them sit.
  await order(w, { kind: 'tavern.summon', topic: 'What does gas cost you a day?' });
  state = await step(w, launcher, w.at(DAY, 10, 2));
  assert.deepEqual(state.tavern.summons.teams, [amm.id, lend.id]);
  assert.ok(Object.values(state.agents).every((a) => a.where.kind === 'travelling' && a.where.to.island === hub.id));
  assert.deepEqual([state.tavern.conversation, state.launcher.talk], [[], null]);
  // The Patron speaks before anyone has arrived: the first speaker hears it.
  await order(w, { kind: 'tavern.say', text: 'Be brief.' });
  state = await step(w, launcher, w.at(DAY, 10, 3));
  const speakers = facts.agents.map((a) => a.id);
  assert.deepEqual([state.launcher.talk.kind, state.launcher.talk.speakers, state.tavern.topic], ['summons', speakers, 'What does gas cost you a day?']);
  assert.deepEqual(state.tavern.table, [...speakers, patron]);
  assert.deepEqual(state.tavern.conversation.map((l) => [l.who, l.text]), [[patron, 'Be brief.'], [speakers[0], 'A line.']]);
  const opening = (await prompts(w, amm.id)).at(-1);
  const turns = facts.life.talkRounds * speakers.length;
  assert.ok(opening.prompt.includes(`summoned by the Patron, with ${speakers.slice(1).map((id) => called(facts, id)).join(' and ')}. The topic: What does gas cost you a day?`));
  assert.ok(opening.prompt.includes(`The talk so far:\n- ${facts.patron.name}: Be brief.\n\nIt is your turn (turn 1 of ${turns}`));

  // A line said between two turns is in the conversation where it was said, and the next speaker is given it.
  await order(w, { kind: 'tavern.say', text: 'And the hedge?' });
  state = await step(w, launcher, w.at(DAY, 10, 4));
  assert.deepEqual(state.tavern.conversation.map((l) => l.who), [patron, speakers[0], patron, speakers[1]]);
  assert.ok((await prompts(w, amm.id)).at(-1).prompt.includes(`- ${called(facts, speakers[0])}: A line.\n- ${facts.patron.name}: And the hedge?\n\nIt is your turn (turn 2 of ${turns}`));

  // A team paused in the middle of the talk gets no turn; the talk goes on without it.
  await order(w, { kind: 'team.pause', team: lend.id });
  state = await step(w, launcher, w.at(DAY, 10, 5));
  state = await step(w, launcher, w.at(DAY, 10, 6));
  assert.deepEqual(state.tavern.conversation.slice(-2).map((l) => l.who), [speakers[0], speakers[1]]);
  await order(w, { kind: 'team.resume', team: lend.id });
  state = await until(w, launcher, (s) => s.launcher.talk === null);
  // The talk is over: the summons is no longer in force, each team's recap has its summary, and everyone goes back.
  assert.equal(state.tavern.summons, null);
  for (const team of [amm, lend]) assert.deepEqual(state.teams[team.id].recaps.map((r) => [r.day, r.discussed]), [[DAY, 'At the table: One line of summary.']]);
  assert.ok((await prompts(w, lend.id)).some((p) => /Write what you take home in desk\/ideas\.md/.test(p.prompt)));
  state = await step(w, launcher, w.clock.t + MIN);
  assert.ok(Object.values(state.agents).every((a) => a.where.kind === 'travelling' && a.where.to.island === state.teams[a.team].island));

  // Sent home in the middle of a talk: it ends where it is, and nobody is given another turn.
  await order(w, { kind: 'tavern.summon', teams: [amm.id] });
  state = await until(w, launcher, (s) => s.tavern.conversation.length >= 2 && s.launcher.talk?.kind === 'summons');
  assert.deepEqual(state.launcher.talk.speakers, agentsOf(facts, amm.id).map((a) => a.id));
  const before = (await readLedger(pathsOf(config).ledger)).filter((e) => e.kind === 'talk').length;
  await order(w, { kind: 'tavern.dismiss' });
  state = await step(w, launcher, w.clock.t + MIN);
  state = await step(w, launcher, w.clock.t + MIN);
  assert.deepEqual([state.launcher.talk, state.tavern.summons, state.tavern.table.includes(patron)], [null, null, false]);
  assert.equal((await readLedger(pathsOf(config).ledger)).filter((e) => e.kind === 'talk').length, before);
  await launcher.stop();
});

test('within a work turn a question goes to a teammate, who answers at once; the asker is resumed with the answer, twice a turn at most', async (t) => {
  const DAY = '2026-12-01', [quant, manager] = agentsOf(F, AMM), json = (v) => JSON.stringify(v);
  const w = await makeWorld(t, { start: [DAY, 8, 59], rules: { [AMM]: [
    { when: 'This is a work turn', name: quant.id, record: true, write: { 'desk/ask.json': json({ to: manager.role, text: 'Is the hedge on?' }) } },
    { when: 'This is a work turn', name: manager.id, record: true, write: { 'desk/ask.json': json({ to: quant.id, text: 'Which pool?' }) } },
    { when: 'A question from', name: manager.id, record: true, write: { 'desk/answer.json': json({ text: 'Yes, since noon.' }) } },
    { when: 'A question from', record: true }, // the quant answers nothing
    { when: 'The answer of', name: quant.id, record: true, write: { 'desk/ask.json': json({ to: manager.id, text: 'And the gas?' }) } }, // and asks again, each time
    { record: true },
  ] } });
  const { config } = w, launcher = await createLauncher({ config, now: w.clock.now, log: w.log }), ledger = () => readLedger(pathsOf(config).ledger);
  for (let minute = 0; minute < 12; minute++) await step(w, launcher, w.at(DAY, 9, minute));
  const ran = (await ledger()).filter((e) => e.team === AMM), turn = `day@${DAY}/09:00`;
  assert.deepEqual(ran.map((e) => [e.agent, e.kind, e.slot]), [
    [quant.id, 'work', turn],
    [manager.id, 'answer', `${turn}/ask:${quant.id}#1`], [quant.id, 'answer', `${turn}/ask:${quant.id}#1/resume`],
    [manager.id, 'answer', `${turn}/ask:${quant.id}#2`], [quant.id, 'answer', `${turn}/ask:${quant.id}#2/resume`], // its third question is not passed on
    [manager.id, 'work', turn],
    [quant.id, 'answer', `${turn}/ask:${manager.id}#1`], [manager.id, 'answer', `${turn}/ask:${manager.id}#1/resume`],
  ]);
  assert.ok(ran.every((e) => e.kind === 'work' ? e.capUsd === 2.5 : e.capUsd === 0.8));
  // Each agent keeps one session through the turn: a new one at its first, resumed after; the stranger is never resumed.
  const said = await prompts(w, AMM), argvs = (await readFile(path.join(w.repo(AMM), '.fake-claude.log'), 'utf8')).trim().split('\n').map((l) => JSON.parse(l).argv);
  const how = argvs.map((argv) => (argv.includes('--resume') ? `resume ${argv[argv.indexOf('--resume') + 1]}` : `new ${argv[argv.indexOf('--session-id') + 1]}`));
  const q = ran[0].sessionId, m = ran[1].sessionId;
  assert.deepEqual(how, [`new ${q}`, `new ${m}`, `resume ${q}`, `resume ${m}`, `resume ${q}`, `new ${ran[5].sessionId}`, `resume ${q}`, `resume ${ran[5].sessionId}`]);
  assert.ok(said[2].prompt.includes(`The answer of ${called(F, manager.id)} to your question: Yes, since noon.`) && /You may ask again in desk\/ask\.json, 1 more time this turn\./.test(said[2].prompt));
  assert.match(said[4].prompt, /You have asked as many questions as a turn allows\./);
  assert.match(said[0].prompt, /To ask a teammate/);
  // The third question was told to the quant at its next session; the manager heard there was no answer.
  assert.match(said[6].prompt, /Your last question \(desk\/ask\.json\) was not passed on: you had asked 2 questions in this turn already\.\n\nA question from .+: Which pool\?/);
  assert.ok(said[7].prompt.includes(`No answer came from ${called(F, quant.id)}`));
  // The desk keeps neither file, the other team was not touched, and every session counted.
  for (const file of ['ask.json', 'answer.json']) await assert.rejects(readFile(path.join(w.repo(AMM), 'desk', file)));
  assert.deepEqual((await ledger()).filter((e) => e.team === LEND).map((e) => e.kind), ['work', 'work']);
  assert.equal(Math.round((await w.written()).teams[AMM].allowance.spentUsd * 100), ran.length);
  await launcher.stop();
});

test('a team\'s program calls for a wake: its decider works at once, told the reason and the judge\'s figures; a restart keeps the counts', async (t) => {
  const DAY = '2026-12-01', w = await makeWorld(t, { start: [DAY, 10, 0], rules: { [AMM]: [{ record: true }] } }), { config } = w, decider = deciderIn(AMM);
  const wakeFile = path.join(w.repo(AMM), 'desk/wake.json'), call = (reason) => writeFile(wakeFile, JSON.stringify({ reason }));
  await writeFile(path.join(w.landDir, 'judge.json'), JSON.stringify({ version: 1, teams: { [AMM]: { value: 101.25, funded: 100, valuedAt: new Date(w.at(DAY, 10, 0)).toISOString() } } }));
  let launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  await step(w, launcher, w.at(DAY, 10, 0));
  await call('ETH moved 4 % in ten minutes.');
  let state = await step(w, launcher, w.at(DAY, 10, 1));
  const wakes = async () => (await readLedger(pathsOf(config).ledger)).filter((e) => e.kind === 'wake');
  assert.deepEqual((await wakes()).map((e) => [e.team, e.agent, e.slot, e.capUsd]), [[AMM, decider, `wake@${DAY}#1`, 1]]);
  await assert.rejects(readFile(wakeFile)); // taken off the desk
  const [woken] = await prompts(w, AMM);
  assert.equal(woken.name, decider);
  assert.match(woken.prompt, /The judge values your team's wallet at \$101\.25, of \$100\.00 the Patron put in \(valued 2026-12-01 10:00\)\.\nToday so far: 2026-12-01, return – against – for the benchmark/);
  assert.match(woken.prompt, /This is a wake: your team's program called you at 10:01, saying: ETH moved 4 % in ten minutes\./);
  assert.equal(state.launcher.wakes[AMM].count, 1);
  await launcher.stop();
  // Started again, the launcher still counts the wake: one within the gap is dropped, and the decider is told at its next session.
  launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  await call('Again.');
  state = await step(w, launcher, w.at(DAY, 10, 30));
  assert.equal((await wakes()).length, 1);
  await call('Out of range.');
  await step(w, launcher, w.at(DAY, 11, 5));
  assert.equal((await wakes()).length, 2);
  assert.match((await prompts(w, AMM)).at(-1).prompt, /The last wake your team's program asked for \(desk\/wake\.json, at 10:30\) was dropped: the last wake started less than 60 minutes before\.\n\nThis is a wake: your team's program called you at 11:05, saying: Out of range\./);
  await launcher.stop();
});

test('the Patron calls a team to work from the map: each of its roster works at once, his words on top; a restart keeps a call that waits', async (t) => {
  const DAY = '2026-12-01', w = await makeWorld(t, { start: [DAY, 10, 0], rules: { [AMM]: [{ record: true }], [LEND]: [{ record: true }] } }), { config } = w, roster = agentsOf(F, AMM).map((a) => a.id);
  const calls = async () => (await readLedger(pathsOf(config).ledger)).filter((e) => e.slot.startsWith('call@'));
  let launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  await order(w, { kind: 'team.pause', team: AMM });
  await order(w, { kind: 'team.call', team: AMM, text: 'Look at the hedge.' });
  let state = await step(w, launcher, w.at(DAY, 10, 1));
  assert.deepEqual([await calls(), state.launcher.calls[AMM].text], [[], 'Look at the hedge.']); // held while paused
  await launcher.stop();
  // Started again and resumed, the call that waited is the team's next turn: each of its roster, in order.
  launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  await order(w, { kind: 'team.resume', team: AMM });
  await step(w, launcher, w.at(DAY, 10, 2));
  state = await step(w, launcher, w.at(DAY, 10, 3));
  assert.deepEqual((await calls()).map((e) => [e.team, e.agent, e.kind, e.capUsd]), roster.map((id) => [AMM, id, 'work', 2.5]));
  assert.equal(state.launcher.calls[AMM], undefined);
  const said = await prompts(w, AMM);
  assert.deepEqual(said.map((p) => p.name), roster);
  for (const p of said) assert.match(p.prompt, /\n\nThe Patron called you to work now\. His words: Look at the hedge\.\n\n[\s\S]*This is a work turn/);
  assert.ok(w.lines.some((l) => l.includes(`(team.call): ${AMM} called to work`)));
  // A call without words says only that.
  await order(w, { kind: 'team.call', team: LEND });
  await step(w, launcher, w.at(DAY, 10, 4));
  assert.match((await prompts(w, LEND))[0].prompt, /\n\nThe Patron called you to work now\.\n\n/);
  await launcher.stop();
});

test('a session that hits the subscription\'s limit stops every session for the back-off; a failing session is never run again', async (t) => {
  const DAY = '2026-12-01';
  const w = await makeWorld(t, { rules: { [AMM]: [{ variant: 'rate-limit' }], [LEND]: [{ name: firstOf(LEND), variant: 'error' }, { name: deciderIn(LEND), variant: 'budget' }] }, config: { sessionsAtOnce: 1, backoffMinutes: 30 } });
  const { facts, config } = w, [amm, lend] = facts.teams, launcher = await createLauncher({ config, now: w.clock.now, log: w.log }), ledger = () => readLedger(pathsOf(config).ledger);
  let state = await step(w, launcher, w.at(DAY, 9, 0));
  assert.deepEqual((await ledger()).map((e) => [e.team, e.stop, e.isError, e.costUsd]), [[amm.id, 'rate-limit', true, 0]]);
  assert.deepEqual(state.backoff, { until: new Date(w.at(DAY, 9, 30)).toISOString(), reason: 'the subscription\'s limit was reached' });
  for (let minute = 1; minute < 30; minute += 7) state = await step(w, launcher, w.at(DAY, 9, minute));
  assert.equal((await ledger()).length, 1);
  for (const team of [amm, lend]) assert.match(state.teams[team.id].note, /every session is stopped until 09:30: the subscription's limit was reached/);
  // After the back-off the others go on, one at a time here; the turn that failed is not given again.
  state = await step(w, launcher, w.at(DAY, 9, 30));
  assert.equal(state.backoff.until, new Date(w.at(DAY, 10, 0)).toISOString()); // the second of the team hit the limit too
  state = await step(w, launcher, w.at(DAY, 10, 0));
  state = await step(w, launcher, w.at(DAY, 10, 1));
  state = await step(w, launcher, w.at(DAY, 10, 2));
  assert.deepEqual((await ledger()).map((e) => [e.agent, e.subtype, e.stop, e.costUsd]), [[firstOf(AMM), 'success', 'rate-limit', 0], [deciderIn(AMM), 'success', 'rate-limit', 0], [firstOf(LEND), 'error_during_execution', null, 0.01], [deciderIn(LEND), 'error_max_budget_usd', null, 2.5]]);
  assert.equal(state.backoff, null); // an error that is not the subscription's stops nothing
  await launcher.stop();
});

test('while a session runs the state shows what it is doing; a clean stop ends it, shows nobody at work and leaves a valid state', async (t) => {
  const DAY = '2026-12-01';
  const w = await makeWorld(t, { rules: { [AMM]: [{ variant: 'slow', stepMs: 60 }], [LEND]: [{ variant: 'slow', stepMs: 60 }] }, config: { sessions: { work: { capUsd: 2.5, minutes: 0.01 } } } });
  const { facts, config } = w, [amm, lend] = facts.teams, launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  w.clock.t = w.at(DAY, 9, 0);
  await launcher.tick();
  const seen = [];
  for (let k = 0; k < 60 && seen.at(-1) !== 'Bash: pnpm check'; k++) {
    const a = (await w.written()).agents[firstOf(LEND)].activity, doing = a && `${a.tool}: ${a.text}`;
    if (doing && doing !== seen.at(-1)) seen.push(doing);
    await new Promise((ok) => setTimeout(ok, 10));
  }
  // Just woken, then its words, then its tools as the stream gave them (the two parallel calls may be written as one).
  assert.deepEqual(seen.filter((d) => d !== 'Read: desk/handoff.md'), ['null: null', 'null: I read the desk first.', 'Bash: pnpm check']);
  // Both sessions pass their wall-clock limit (well under a second here) and are ended; their cost is unknown, and counts as the cap.
  await launcher.settled();
  const entries = await readLedger(pathsOf(config).ledger);
  assert.deepEqual(entries.map((e) => [e.team, e.stop, e.costUsd, e.subtype]).sort(), [[amm.id, 'limit', null, null], [lend.id, 'limit', null, null]]);
  // A stop while sessions run: they are ended, and the state says nobody works.
  w.clock.t = w.at(DAY, 9, 1);
  await launcher.tick();
  assert.ok(Object.values((await w.written()).agents).filter((a) => a.activity).length === 2);
  await launcher.stop();
  const state = await w.written(), after = await readLedger(pathsOf(config).ledger);
  assert.ok(Object.values(state.agents).every((a) => a.activity === null));
  assert.deepEqual(after.slice(2).map((e) => e.stop).sort(), ['stopped', 'stopped']);
  await launcher.tick(); // a stopped launcher starts nothing
  assert.equal((await readLedger(pathsOf(config).ledger)).length, 4);
});

test('a launcher that starts again goes on from the state and the ledger: no turn twice, no order twice; one session can be run alone', async (t) => {
  const DAY = '2026-12-01', w = await makeWorld(t, { start: [DAY, 9, 0] }), { facts, config } = w, [amm] = facts.teams;
  await appendFile(path.join(w.landDir, 'orders.jsonl'), `${JSON.stringify({ id: 'o-0000000000001-0000', kind: 'team.pause', team: amm.id })}\n`); // given before this land existed
  let launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  let state = await step(w, launcher, w.at(DAY, 9, 0));
  assert.equal(state.teams[amm.id].status, 'working');
  await order(w, { kind: 'decree', team: amm.id, text: 'Once.' });
  state = await step(w, launcher, w.at(DAY, 9, 1));
  state = await step(w, launcher, w.at(DAY, 9, 2));
  await launcher.stop();
  const ran = (await readLedger(pathsOf(config).ledger)).length;
  assert.deepEqual([ran, state.decrees.length, state.orders.count], [4, 1, 1]);

  launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  state = await step(w, launcher, w.at(DAY, 9, 3));
  assert.deepEqual([(await readLedger(pathsOf(config).ledger)).length, state.decrees.length, state.orders.count], [ran, 1, 1]);
  // `once`: exactly one session now, whatever the schedule says: the close is the decider's.
  const out = await launcher.once({ team: amm.id, kind: 'close' });
  const last = (await readLedger(pathsOf(config).ledger)).at(-1);
  assert.deepEqual([out.sessions.length, last.agent, last.kind, last.slot.startsWith('once@')], [1, deciderOf(facts, amm.id).id, 'close', true]);
  assert.equal((await readLedger(pathsOf(config).ledger)).length, ran + 1);
  await launcher.stop();
});

test('while the launcher runs, a team\'s program runs with the team\'s own variables, again after each of its sessions, and ends with it', async (t) => {
  const DAY = '2026-12-01', w = await makeWorld(t, { start: [DAY, 9, 0], config: { tickSeconds: 3600 } }), { config } = w, [amm, lend] = w.facts.teams;
  await mkdirAndWrite(path.join(pathsOf(config).signerTokens, `${amm.id}.token`), 'the-bearer-of-amm\n');
  const say = 'console.log(JSON.stringify({ pid: process.pid, bearer: process.env.JALA_SIGNER_BEARER ?? null, token: process.env.CLAUDE_CODE_OAUTH_TOKEN ?? null })); setInterval(() => {}, 1000)';
  await writeFile(path.join(w.repo(amm.id), 'package.json'), JSON.stringify({ scripts: { program: `node -e '${say}'` } }));
  const log = () => readFile(programFiles(config, w.repo(amm.id)).log, 'utf8').then((text) => text.split('\n'), () => []);
  const launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  await launcher.run(); // the 09:00 turn: one session for each team
  await launcher.settled();
  // Started at the start and again after amm's session; the second has said what it sees.
  const starts = (lines) => lines.filter((l) => / the launcher starts the program$/.test(l)).length;
  for (let k = 0; k < 200 && !(starts(await log()) === 2 && (await log()).at(-2).startsWith('{')); k++) await new Promise((r) => setTimeout(r, 25));
  const lines = await log(), last = JSON.parse(lines.at(-2));
  assert.equal(starts(lines), 2, lines.join('\n'));
  assert.deepEqual([last.bearer, last.token], ['the-bearer-of-amm', null]);
  let state = await w.written();
  assert.deepEqual([state.teams[amm.id].programs.running, state.teams[lend.id].programs.running], [true, null]);
  await launcher.stop();
  state = await w.written();
  assert.deepEqual([state.teams[amm.id].programs.running, state.teams[lend.id].programs.running], [false, null]);
  assert.throws(() => process.kill(last.pid, 0));
});

test('while the launcher runs, a process a team left running is stopped when a session ends, logged, and told to the team', async (t) => {
  const DAY = '2026-12-01', w = await makeWorld(t, { start: [DAY, 9, 0], rules: { [AMM]: [{ when: 'work turn', record: true }] }, config: { tickSeconds: 3600, strays: { everySeconds: 3600 } } });
  // The machine as ps and lsof would show it: the launcher, and a copy of the team's program left behind. Nothing real is signalled.
  const STRAY = 'node --import tsx markets/bot/src/program/main.ts', uid = process.getuid(), signals = [];
  const machine = [[process.pid, 1, process.pid, uid, '/', 'node src/main.mjs run'], [99001, 1, 99001, uid, w.repo(AMM), STRAY]];
  const processes = {
    run: async (command) => (command === '/bin/ps' ? machine.map((p) => `${p[0]} ${p[1]} ${p[2]} ${p[3]} ${p[5]}\n`).join('') : machine.map((p) => `p${p[0]}\nfcwd\nn${p[4]}\n`).join('')),
    signal: (pid, name) => { signals.push([pid, name]); machine.splice(machine.findIndex((p) => p[0] === pid), 1); },
    wait: async () => {},
  };
  const launcher = await createLauncher({ config: w.config, now: w.clock.now, log: w.log, processes });
  await launcher.run(); // the 09:00 turn: the first agent of each team
  await launcher.settled();
  assert.deepEqual(signals, [[99001, 'SIGTERM']]);
  assert.ok(w.lines.includes(`${AMM}: a process outside its sessions and its program was stopped: pid 99001, ${STRAY}`), w.lines.join('\n'));
  // The team's next session is told, at the top of its prompt.
  await step(w, launcher, w.at(DAY, 9, 1));
  const [first, second] = await prompts(w, AMM);
  assert.doesNotMatch(first.prompt, /was stopped/);
  assert.ok(second.prompt.includes(`A process of yours outside your sessions and your program was stopped: \`${STRAY}\`. Run long-lived things only as your program.`));
  assert.match(second.prompt, /Never leave a process running after your session: the launcher stops any process of yours that is neither a session nor the program\./);
  await launcher.stop();
});

test('a dry run invents its sessions, says so in the state, counts them apart, and never writes into a real land', async (t) => {
  const DAY = '2026-12-01', w = await makeWorld(t, { start: [DAY, 9, 0] }), { config } = w;
  const dry = await createLauncher({ config, dry: true, now: w.clock.now, log: w.log });
  const state = await step(w, dry, w.at(DAY, 9, 0));
  await dry.stop();
  assert.equal(state.simulated, true);
  assert.equal((await readLedger(pathsOf(config, { dry: true }).ledger)).length, 2);
  assert.deepEqual(await readLedger(pathsOf(config).ledger), []);
  // A real launcher does not go on from an invented land: it starts a new one.
  const real = await createLauncher({ config, now: w.clock.now, log: w.log });
  assert.equal((await w.written()).simulated, false);
  assert.ok(Object.values((await w.written()).agents).every((a) => a.session === null));
  await real.stop();
  await assert.rejects(createLauncher({ config, dry: true, now: w.clock.now, log: w.log }), /this land is real: a dry run would write invented sessions into it/);
});

test('a weekend off after a positive week: a visit is a postcard from each visitor, a sailing trip a talk among those who sail', async (t) => {
  const SAT = '2026-12-05', MON = '2026-11-30';
  const rules = [{ when: 'postcard', result: 'The archive smells of salt.' }, { when: 'It is your turn', result: 'At sea.' }, { when: 'take home', result: 'We sailed.' }];
  const w = await makeWorld(t, { rules: { [AMM]: rules, [LEND]: rules }, wishes: { [AMM]: { tonight: `visit:${VISIT}` }, [LEND]: { tonight: 'sail' } }, start: [SAT, 7, 30] });
  const { facts, config } = w, [amm, lend] = facts.teams, reef = islandsOfKind(facts, 'sail')[0];
  await writeFile(path.join(w.landDir, 'verdicts.jsonl'), [amm, lend].map((team) => JSON.stringify({ team: team.id, week: MON, return: 0.01, benchmark: 0.004, verdict: 'positive' })).join('\n'));
  const launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  let state = await step(w, launcher, w.at(SAT, 7, 30));
  assert.ok(Object.values(state.agents).every((a) => a.where.kind === 'at' && a.where.island === state.teams[a.team].island)); // not before the weekend's hour
  state = await step(w, launcher, w.at(SAT, 8, 0));
  assert.deepEqual(agentsOf(facts, amm.id).map((a) => state.agents[a.id].where.to.island), [VISIT, VISIT]);
  assert.deepEqual(agentsOf(facts, lend.id).map((a) => state.agents[a.id].where.to.island), [reef.id, reef.id]);
  state = await until(w, launcher, (s) => s.postcards.length === 2 && s.launcher.talked.length === 1);
  assert.deepEqual(state.postcards.map((p) => [p.agent, p.island, p.text]), agentsOf(facts, amm.id).map((a) => [a.id, VISIT, 'The archive smells of salt.']));
  assert.deepEqual([state.launcher.talked, state.tavern.table], [[`sail@${MON}`], []]);
  assert.equal(state.tavern.conversation.length, facts.life.talkRounds * 2);
  const entries = await readLedger(pathsOf(config).ledger);
  assert.deepEqual(entries.filter((e) => e.kind === 'postcard').map((e) => [e.model, e.capUsd]), [['haiku', 0.2], ['haiku', 0.2]]);
  assert.ok(entries.every((e) => e.kind !== 'work' && e.kind !== 'close')); // a team that is off is not woken for work
  // They stay until the weekend's return, then sail home and work again.
  state = await step(w, launcher, w.at(SAT, 18, 30));
  assert.equal(state.agents[agentsOf(facts, lend.id)[0].id].where.island, reef.id);
  state = await step(w, launcher, w.at('2026-12-06', 15, 30));
  assert.ok(Object.values(state.agents).every((a) => a.where.kind === 'travelling' && a.where.to.island === state.teams[a.team].island));
  await launcher.stop();
});

test('a team buys with its salary: the journal keeps it, the session bought runs beyond the allowance, a restart keeps the purse', async (t) => {
  const DAY = '2026-12-01', [quant, manager] = agentsOf(F, AMM).map((a) => a.id);
  const buys = JSON.stringify([{ item: 'session', for: deciderOf(F, AMM).role, note: 'a second look at the pool' }]);
  const w = await makeWorld(t, { start: [DAY, 10, 0], rules: { [AMM]: [{ name: quant, write: { 'desk/buy.json': buys }, record: true }, { record: true }] } }), { config } = w;
  // The week before beat its benchmark by 5 % on $100: $5 of excess, 20 % of it is $1, a hundred coins.
  await writeFile(path.join(w.landDir, 'verdicts.jsonl'), `${JSON.stringify({ team: AMM, week: '2026-11-23', return: 0.06, benchmark: 0.01, verdict: 'positive', startUsd: 100 })}\n`);
  let launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  await launcher.once({ team: AMM, kind: 'work', agent: quant });
  await assert.rejects(readFile(path.join(w.repo(AMM), 'desk/buy.json'))); // taken off the desk
  assert.deepEqual((await readLedger(pathsOf(config).purse)).map((l) => [l.team, l.agent, l.item, l.coins]), [[AMM, quant, 'session', 5]]);
  let state = await step(w, launcher, w.at(DAY, 10, 1));
  const bought = (await readLedger(pathsOf(config).ledger)).filter((e) => e.slot.startsWith('bought@'));
  assert.deepEqual(bought.map((e) => [e.agent, e.kind, e.bought]), [[manager, 'work', true]]);
  assert.equal(state.teams[AMM].purse.coins, 95);
  assert.equal(state.teams[AMM].allowance.spentUsd, (await readLedger(pathsOf(config).ledger)).filter((e) => !e.bought).reduce((s, e) => s + e.costUsd, 0));
  const [, second] = await prompts(w, AMM);
  assert.equal(second.name, manager);
  assert.match(second.prompt, /Your team bought this session with its coins: an extra work session\./);
  assert.match(second.prompt, /Your team's purse holds 95\.00 coins \(earned 100\.00, grown \+0\.00 with the team's return, spent 5\.00\)\./);
  assert.match(second.prompt, /it was bought with the team's coins and counts nothing against today's allowance/);
  await launcher.stop();
  // Started again, the launcher reads the journal: the purse is as it was, and the quant hears what was bought.
  launcher = await createLauncher({ config, now: w.clock.now, log: w.log });
  state = await step(w, launcher, w.at(DAY, 10, 2));
  assert.equal(state.teams[AMM].purse.coins, 95);
  assert.match(state.launcher.notices[quant].buy, /^Bought: an extra work session, for 5\.00 coins\. The purse now holds 95\.00 coins\.$/);
  await launcher.stop();
});
