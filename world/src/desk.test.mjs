import test from 'node:test';
import assert from 'node:assert/strict';
import { facts } from './facts.for-tests.mjs';
import { DASH } from './format.js';
import { when, amount, short, sinceFunded, txUrl, addressUrl, judgeProblem, deskInHash, seriesChart, pointAt, headHtml, patronHtml, viewHtml, allowanceHtml } from './desk.js';

const [team] = facts.teams, [chain] = facts.chains, HASH = `0x${'ab'.repeat(32)}`, ADDRESS = `0x${'12'.repeat(20)}`;
const NOW = Date.parse('2026-12-01T12:00:00Z'), hours = (n) => new Date(NOW - n * 3600000).toISOString();
const unknownDay = { day: { date: '2026-12-01', return: null, benchmark: null, verdict: null }, week: { start: '2026-11-30', return: null, benchmark: null, verdict: null } };
const full = {
  address: ADDRESS, paused: false, valuedAt: hours(0.5), value: 210, funded: 200,
  positions: [{ chain: chain.name, protocol: 'wallet', what: 'USDC held', amount: 50, usd: 50 }, { chain: chain.name, protocol: 'aave-v3', what: 'USDC supplied', amount: 160, usd: 160 }],
  series: [{ at: hours(3), value: 205 }, { at: hours(2), value: null }, { at: hours(1), value: 208 }, { at: hours(0), value: 210 }],
  benchmark: { kind: team.benchmark, name: 'held as at the start of the day' },
  sends: [{ time: hours(1), chain: chain.name, to: ADDRESS, label: 'Aave pool', hash: HASH, ok: true, reason: null }, { time: hours(2), chain: 'moon', to: ADDRESS, label: null, hash: null, ok: false, reason: 'not on the allowed list <x>' }],
  problems: [],
};
const judgeOf = (entry) => ({ data: { version: 1, updatedAt: hours(0.5), teams: { [team.id]: entry } }, problem: null });

test('times, amounts and addresses are written short; an unknown one is a dash', () => {
  assert.equal(when('2026-12-01T10:05:00Z'), 'Tue 1 Dec 10:05');
  assert.equal(when('not a time'), DASH); assert.equal(when(null), DASH);
  assert.deepEqual([amount(1234.56789), amount(0.000123456789), amount(null)], ['1234.57', '0.000123457', DASH]);
  assert.equal(short(ADDRESS), '0x1212…1212');
  assert.deepEqual([Math.round(sinceFunded(210, 200) * 1e6), sinceFunded(null, 200), sinceFunded(210, null), sinceFunded(210, 0)], [50000, null, null, null]);
});

test('a transaction is linked to its chain\'s explorer as the facts give it, and only a real hash is', () => {
  assert.equal(txUrl(chain.name, HASH), `${chain.explorer}/tx/${HASH}`);
  for (const c of facts.chains) assert.match(c.explorer, /^https:\/\//, c.name);
  assert.equal(txUrl('moon', HASH), null);
  assert.equal(txUrl(chain.name, '0x12'), null);
  assert.equal(txUrl(chain.name, `${HASH}"><script>`), null);
  assert.equal(addressUrl(chain.name, ADDRESS), `${chain.explorer}/address/${ADDRESS}`);
  assert.deepEqual([addressUrl('moon', ADDRESS), addressUrl(chain.name, '0x12'), addressUrl(chain.name, `${ADDRESS}"><script>`)], [null, null, null]);
});

test('the address opens a desk by its team; anything else opens none', () => {
  assert.equal(deskInHash(`#desk=${team.id}`), team.id);
  assert.deepEqual([deskInHash(''), deskInHash('#panel=x'), deskInHash('#desk='), deskInHash('#desk=%E0%A4%A')], [null, null, null, null]);
  assert.match(judgeProblem(503), /judge is not running/);
});

test('the chart draws known hours as lines, an unknown hour as a gap, the money put in as a level', () => {
  const chart = seriesChart(full.series, full.funded);
  assert.equal((chart.svg.match(/<polyline/g) ?? []).length, 2); // 205 alone, then 208 to 210
  assert.match(chart.svg, /class="funded"/);
  assert.ok(chart.bottom < 200 && chart.top > 210);
  assert.equal(pointAt(chart.points, 1).value, 210);
  assert.equal(pointAt(chart.points, 0).value, 205);
  assert.equal(seriesChart([{ at: hours(1), value: null }], 200), null);
  assert.equal(seriesChart(undefined, null), null);
  assert.doesNotMatch(seriesChart(full.series, null).svg, /funded/);
});

test('the Patron\'s figures: every field shown, a refusal with its reason, the hash linked, and nothing from the file unescaped', () => {
  const html = patronHtml(team.id, { name: team.name, ...unknownDay }, judgeOf(full), NOW);
  for (const piece of ['$210.00', '$200.00', '+5.00 %', 'held as at the start of the day', 'not paused', ADDRESS, 'Aave pool', `${chain.explorer}/tx/${HASH}`, 'refused: not on the allowed list &lt;x&gt;', 'USDC supplied', '$160.00']) assert.ok(html.includes(piece), piece);
  assert.ok(html.indexOf(`${chain.name} · aave-v3`) < html.indexOf(`${chain.name} · wallet`)); // by chain, then protocol
  assert.doesNotMatch(html, /<x>/);
  assert.doesNotMatch(html, /nothing new from the judge/);
  assert.match(patronHtml(team.id, null, judgeOf(full), NOW + 5 * 3600000), /nothing new from the judge for 5 hours/);
});

test('a position valued by Zerion says so, and the others do not', () => {
  const vault = { chain: chain.name, protocol: 'morpho', what: 'USDC deposit', amount: 40, usd: 39.98, source: 'zerion' };
  const html = patronHtml(team.id, null, judgeOf({ ...full, positions: [...full.positions, vault], fromZerion: 1 }), NOW);
  assert.match(html, /1 of them valued by Zerion/);
  assert.match(html, /USDC deposit <span class="tag">valued by Zerion<\/span>/);
  assert.equal((html.match(/valued by Zerion<\/span>/g) ?? []).length, 1);
  assert.doesNotMatch(patronHtml(team.id, null, judgeOf(full), NOW), /Zerion/);
});

test('an unknown figure is a dash, never zero; no judge, or no word of this team, is said plainly', () => {
  const empty = { address: null, paused: null, valuedAt: null, value: null, funded: null, positions: [], series: [], benchmark: { kind: team.benchmark, name: 'x' }, sends: [], problems: ['the RPC did not answer'] };
  const html = patronHtml(team.id, { name: team.name, ...unknownDay }, judgeOf(empty), NOW);
  assert.doesNotMatch(html, /\$0\.00|\+0\.00/);
  assert.ok((html.match(new RegExp(DASH, 'g')) ?? []).length >= 8);
  for (const piece of ['the RPC did not answer', 'No hour has been valued yet', 'found no position', 'sent nothing']) assert.ok(html.includes(piece), piece);
  assert.match(patronHtml(team.id, null, { data: null, problem: judgeProblem(503) }, NOW), /class="notice">The judge is not running/);
  assert.match(patronHtml(team.id, { name: team.name }, { data: { version: 1, teams: {} }, problem: null }, NOW), /says nothing of/);
  assert.doesNotMatch(patronHtml(team.id, null, judgeOf({ ...empty, positions: 'oops', sends: [null, 3], series: {} }), NOW), /undefined|NaN/);
});

test('the team\'s view is marked as its own, with its date; its allowance is what it spent of the cap', () => {
  const view = { updatedAt: '2026-12-01T09:00:00.000Z', summary: 'In range <b>all</b> day.', positions: [{ chain: 'base', protocol: 'uniswap-v3', what: 'WETH/USDC', note: 'wide' }], watching: ['gas'] };
  const html = viewHtml({ view });
  for (const piece of ['Tue 1 Dec 09:00', 'not checked by the judge', 'In range &lt;b&gt;all&lt;/b&gt; day.', 'uniswap-v3', 'wide', 'gas']) assert.ok(html.includes(piece), piece);
  assert.match(viewHtml({ view: null }), /no desk\/view\.json/);
  assert.match(viewHtml(null), /no desk\/view\.json/);
  assert.match(allowanceHtml({ allowance: { day: '2026-12-01', spentUsd: 2.3, capUsd: 15 }, note: 'waiting' }), /\$2\.30 spent of \$15\.00 on 2026-12-01[\s\S]*width:15\.3%[\s\S]*waiting/);
  assert.match(allowanceHtml({}), new RegExp(`^<p>${DASH} spent of ${DASH}</p>`));
  assert.match(headHtml(team.id, { name: team.name, status: 'paused' }, true), /DESK · .+[\s\S]*paused[\s\S]*simulated/);
});
