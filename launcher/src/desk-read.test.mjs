import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyLand, validateState, VIEW_SHAPE } from '../../land/index.mjs';
import { testFacts } from './testing.mjs';
import { parseWish, parseRecap, parsePetition, parseView, parseAsk, parseAnswer, parseWake, parseBuys, mergeRecaps, addTalkSummary, mergePetitions, decreeFile, decreePath, NO_WISH, ASK_MAX, WAKE_MAX, BUY_NOTE_MAX } from './desk-read.mjs';

const facts = testFacts(), T = Date.parse('2026-12-01T18:05:00Z'), [team] = facts.teams.map((t) => t.id);

test('a wish is what next.json says; one that cannot be read asks for nothing', () => {
  assert.deepEqual(parseWish('{ "model": "sonnet", "effort": "medium", "tonight": "work", "note": "" }'), { model: 'sonnet', effort: 'medium', tonight: 'work', note: '' });
  assert.deepEqual(parseWish('{ "model": "opus", "tonight": " visit:scrolls ", "note": 7 }'), { model: 'opus', effort: null, tonight: 'visit:scrolls', note: '' });
  for (const bad of ['', '{ half', 'null', '"tavern"', '[]']) assert.deepEqual(parseWish(bad), NO_WISH, bad);
  assert.equal(NO_WISH.tonight, 'rest');
});

test('a team\'s view is what view.json says, cut to the land\'s sizes; one that is not as described is null as a whole', () => {
  const position = { chain: 'base', protocol: 'aave-v3', what: 'USDC supplied', note: 'the rate holds' };
  const good = { updatedAt: '2026-12-01T10:00:00+01:00', summary: 'Supplied on Base.', positions: [position], watching: ['the utilisation'], extra: 'dropped' };
  const view = parseView(JSON.stringify(good));
  assert.deepEqual(view, { updatedAt: '2026-12-01T09:00:00.000Z', summary: 'Supplied on Base.', positions: [position], watching: ['the utilisation'] });
  const state = emptyLand(facts, T);
  state.teams[team].view = view;
  assert.deepEqual(validateState(state, facts), []);
  const long = parseView(JSON.stringify({ ...good, summary: 's'.repeat(1000), positions: Array(20).fill({ ...position, note: 'n'.repeat(500) }), watching: Array(9).fill('w'.repeat(500)) }));
  assert.deepEqual([long.summary.length, long.positions.length, long.positions[0].note.length, long.watching.length, long.watching[0].length], [VIEW_SHAPE.summary, VIEW_SHAPE.positions, VIEW_SHAPE.text, VIEW_SHAPE.watching, VIEW_SHAPE.text]);
  state.teams[team].view = long;
  assert.deepEqual(validateState(state, facts), []);
  const bad = [{ ...good, updatedAt: 'yesterday' }, { ...good, summary: 3 }, { ...good, positions: [{ chain: 'base' }] }, { ...good, positions: [position, null] }, { ...good, watching: [1] }, { ...good, watching: undefined }];
  for (const b of bad) assert.equal(parseView(JSON.stringify(b)), null, JSON.stringify(b));
  for (const b of ['', '{ half', 'null', '[]', '"view"']) assert.equal(parseView(b), null, b);
});

test('a question is { to, text } and an answer { text }, cut to their length; anything else is null', () => {
  assert.deepEqual(parseAsk('{ "to": " asset-manager ", "text": "Is the hedge on?", "more": 1 }'), { to: 'asset-manager', text: 'Is the hedge on?' });
  assert.equal(parseAsk(JSON.stringify({ to: 'q', text: 'x'.repeat(5000) })).text.length, ASK_MAX);
  for (const bad of ['', '{ half', 'null', '[]', '"ask"', '{ "to": "q" }', '{ "to": "", "text": "a" }', '{ "to": "q", "text": "  " }', '{ "to": 3, "text": "a" }']) assert.equal(parseAsk(bad), null, bad);
  assert.equal(parseAnswer('{ "text": " Yes, since noon. " }'), 'Yes, since noon.');
  assert.equal(parseAnswer(JSON.stringify({ text: 'y'.repeat(5000) })).length, ASK_MAX);
  for (const bad of [null, '', '{ half', '{ "text": 1 }', '{ "answer": "yes" }', '[]']) assert.equal(parseAnswer(bad), null, String(bad));
});

test('a purchase is { item, for, note } or a list of them, the note cut to its length; anything else is null as a whole', () => {
  assert.deepEqual(parseBuys('{ "item": " session ", "note": "a second look" }'), [{ item: 'session', for: null, note: 'a second look' }]);
  assert.deepEqual(parseBuys(JSON.stringify([{ item: 'research', for: 'quant' }, { item: 'fountain', note: 'n'.repeat(5000) }])).map((b) => [b.item, b.for, b.note.length]), [['research', 'quant', 0], ['fountain', null, BUY_NOTE_MAX]]);
  for (const bad of [null, '', '{ half', '[]', '{ "item": 1 }', '{ "item": "  " }', '[{ "item": "session" }, { "for": "quant" }]', '{ "item": "session", "note": 3 }']) assert.equal(parseBuys(bad), null, String(bad));
});

test('a call for a wake is { reason }, cut to its length; anything else is null', () => {
  assert.equal(parseWake('{ "reason": " Out of range. " }'), 'Out of range.');
  assert.equal(parseWake(JSON.stringify({ reason: 'r'.repeat(5000) })).length, WAKE_MAX);
  for (const bad of [null, '', '{ half', '{ "reason": 1 }', '{ "reason": "  " }', '{ "text": "wake" }', '["x"]']) assert.equal(parseWake(bad), null, String(bad));
});

test('a recap is read by its three headings, however they are marked, and kept as written', () => {
  const expected = { day: '2026-12-01', did: 'Read the code.\nRan the checks.', discussed: 'Where to start.', plan: 'A first position, dry.' };
  assert.deepEqual(parseRecap('2026-12-01', '# Recap of the day\n\n## Did\nRead the code.\nRan the checks.\n\n## Discussed\nWhere to start.\n\n## Plan\nA first position, dry.\n'), expected);
  assert.deepEqual(parseRecap('2026-12-01', '**Did**\nRead the code.\nRan the checks.\n**Discussed**: Where to start.\n**Plan:** A first position, dry.'), expected);
  assert.deepEqual(parseRecap('2026-12-01', 'Did: Read the code.\nRan the checks.\nDiscussed - Where to start.\nPLAN\nA first position, dry.'), expected);
  // A recap without the headings is not lost; a very long one is cut to a sane length.
  assert.deepEqual(parseRecap('2026-12-01', 'We looked around.\nNothing else.'), { day: '2026-12-01', did: 'We looked around.\nNothing else.', discussed: '', plan: '' });
  const long = parseRecap('2026-12-01', `## Did\n${'x'.repeat(5000)}`);
  assert.deepEqual([long.did.length, long.did.endsWith('…')], [600, true]);
});

test('a petition\'s first line gives its kind and what is asked; a kind the land does not know is "other"', () => {
  assert.deepEqual(parsePetition('contract: allow the new router on Base.\nIt saves a hop.'), { kind: 'contract', text: 'allow the new router on Base.' });
  assert.deepEqual(parsePetition('# `rpc` A dedicated node for the bot.\n'), { kind: 'rpc', text: 'A dedicated node for the bot.' });
  assert.deepEqual(parsePetition('\n\n**Funds** — forty dollars of gas.'), { kind: 'funds', text: 'forty dollars of gas.' });
  assert.deepEqual(parsePetition('Kind: platform. An account on the exchange.'), { kind: 'platform', text: 'An account on the exchange.' });
  assert.deepEqual(parsePetition('We would like a holiday.'), { kind: 'other', text: 'We would like a holiday.' });
  assert.deepEqual(parsePetition(''), { kind: 'other', text: '' });
});

test('recaps enter the state by their day, replaced when rewritten, oldest first; a talk\'s summary is added to its day and survives', () => {
  const state = emptyLand(facts, T), t = state.teams[team];
  mergeRecaps(t, [{ day: '2026-12-01', did: 'a', discussed: 'b', plan: 'c' }, { day: '2026-11-30', did: 'x', discussed: '', plan: 'z' }]);
  assert.deepEqual(t.recaps.map((r) => r.day), ['2026-11-30', '2026-12-01']);
  addTalkSummary(t, '2026-12-01', 'One.\n\nTwo.\nThree.\nFour.');
  addTalkSummary(t, '2026-12-01', 'Later, with the Patron.');
  addTalkSummary(t, '2026-12-02', 'Before any recap.');
  addTalkSummary(t, '2026-12-02', '  \n ');
  assert.equal(t.recaps[1].discussed, 'b\nAt the table: One. Two. Three.\nAt the table: Later, with the Patron.');
  assert.deepEqual(t.recaps[2], { day: '2026-12-02', did: '', discussed: 'At the table: Before any recap.', plan: '', talks: ['Before any recap.'] });
  // The desk's file read again, or rewritten: the day's talks are still told.
  mergeRecaps(t, [{ day: '2026-12-01', did: 'a2', discussed: 'b2', plan: 'c2' }, { day: '2026-12-02', did: 'd', discussed: '', plan: 'p' }]);
  assert.equal(t.recaps[1].discussed, 'b2\nAt the table: One. Two. Three.\nAt the table: Later, with the Patron.');
  assert.deepEqual([t.recaps[2].did, t.recaps[2].discussed], ['d', 'At the table: Before any recap.']);
  mergeRecaps(t, Array.from({ length: 40 }, (_, k) => ({ day: `2027-01-${String(k + 1).padStart(2, '0')}`, did: '', discussed: '', plan: '' })));
  assert.deepEqual([t.recaps.length, t.recaps.at(-1).day], [30, '2027-01-40']);
  assert.deepEqual(validateState(state, facts), []);
});

test('a petition file becomes a petition once, waiting for the Patron; a contract has its delay', () => {
  const state = emptyLand(facts, T), files = [{ name: '001-router.md', markdown: 'contract: the router' }, { name: '002-gas.md', markdown: 'funds: gas' }];
  mergePetitions(state, facts, team, files, T);
  mergePetitions(state, facts, team, [...files, { name: '003-x.md', markdown: 'other: x' }], T + 1000);
  assert.deepEqual(state.petitions.map((p) => [p.id, p.kind, p.text, p.state, p.time]), [[`${team}-001-router`, 'contract', 'the router', 'waiting', new Date(T).toISOString()], [`${team}-002-gas`, 'funds', 'gas', 'waiting', new Date(T).toISOString()], [`${team}-003-x`, 'other', 'x', 'waiting', new Date(T + 1000).toISOString()]]);
  assert.equal(state.petitions[0].usableAt, new Date(T + facts.life.contractUsableAfterHours * 3600000).toISOString());
  assert.deepEqual(validateState(state, facts), []);
});

test('a decree is a small file named by its order', () => {
  assert.equal(decreeFile({ text: ' Hold the hedge. \n' }, '2026-12-01 10:00'), '# The Patron\'s decree of 2026-12-01 10:00\n\nHold the hedge.\n');
  assert.equal(decreePath({ id: 'o-1796000000000-0001' }), 'desk/decrees/o-1796000000000-0001.md');
  assert.equal(decreePath({ id: '../../etc/passwd' }), 'desk/decrees/.._.._etc_passwd.md'); // an id never leads out of the folder
});
