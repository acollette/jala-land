import test from 'node:test';
import assert from 'node:assert/strict';
import { facts } from './facts.for-tests.mjs';
import { proposalsHtml, contractKey } from './proposals.js';
import { addressUrl } from './desk.js';

const [team, ...others] = facts.teams, [chain] = facts.chains, WAITING = `0x${'ab'.repeat(20)}`, ALLOWED = `0x${'cd'.repeat(20)}`;
const book = { teams: {
  [team.id]: { paused: false, entries: [
    { state: 'waiting', chain: chain.name, address: WAITING, label: 'A pool <b>', reason: 'We want to <script>provide</script> liquidity.', usableAt: '2026-12-02T10:05:00Z' },
    { state: 'allowed', chain: chain.name, address: ALLOWED, label: 'Router', reason: '', usableAt: null },
    { state: 'refused', chain: chain.name, address: `0x${'ef'.repeat(20)}`, label: 'Gone', reason: 'x', usableAt: null },
  ] },
  ...Object.fromEntries(others.map((t) => [t.id, { problem: 'the signer said 404: no such team' }])),
} };

test('a waiting contract shows its label, chain, linked address, reason and delay, with Accept and Refuse', () => {
  const html = proposalsHtml(book);
  assert.match(html, /A pool &lt;b&gt;/);
  assert.match(html, /&lt;script&gt;provide/);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes(`href="${addressUrl(chain.name, WAITING)}"`));
  assert.match(html, /usable by itself from Wed 2 Dec \d\d:05 unless refused/);
  assert.match(html, new RegExp(`data-act="contract-accept" data-team="${team.id}" data-chain="${chain.name}" data-address="${WAITING}"`));
  assert.match(html, /data-act="contract-refuse"/);
  // The allowed contracts are listed apart, folded; a refused one is not shown; a team without a book says why.
  assert.match(html, /<details><summary><small>[^<]*: 1 allowed contract<\/small>/);
  assert.ok(html.includes(`href="${addressUrl(chain.name, ALLOWED)}"`));
  assert.ok(!html.includes('Gone'));
  for (const t of others) assert.match(html, new RegExp(`${t.name}</b> <span class="behind">the signer said 404`));
});

test('while an answer is on its way its buttons give way; a failure and an unreadable book are said plainly', () => {
  const answering = new Set([contractKey({ team: team.id, chain: chain.name, address: WAITING.toUpperCase().replace('0X', '0x') })]);
  const html = proposalsHtml(book, { answering, problem: 'Not done: the signer does not answer' });
  assert.match(html, /answering…/);
  assert.ok(!html.includes('contract-accept'));
  assert.match(html, /^<p class="behind">Not done: the signer does not answer<\/p>/);
  assert.match(proposalsHtml(null), /Asking the signer/);
  assert.match(proposalsHtml({ problem: 'the land has no facts' }), /The signer's book cannot be read: the land has no facts/);
  assert.match(proposalsHtml({ teams: { [team.id]: { paused: false, entries: [] } } }), new RegExp(`${team.name}: no proposal waiting`));
});
