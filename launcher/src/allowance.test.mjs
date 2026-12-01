import test from 'node:test';
import assert from 'node:assert/strict';
import { makeConfig } from './config.mjs';
import { grant, usd } from './allowance.mjs';

const config = makeConfig();

test('a wish on the list is granted; anything else gets the default pair', () => {
  assert.deepEqual(grant({ config, kind: 'work', wish: { model: 'opus', effort: 'high' }, left: 15 }), { ok: true, capUsd: 2.5, minutes: 30, asked: { model: 'opus', effort: 'high' }, asAsked: true, model: 'opus', effort: 'high', bought: false });
  for (const wish of [{ model: 'gpt-9', effort: 'high' }, { model: 'opus', effort: 'extreme' }, { model: null, effort: null }, {}, undefined]) {
    const g = grant({ config, kind: 'close', wish, left: 15 });
    assert.deepEqual([g.ok, g.model, g.effort, g.asAsked, g.capUsd], [true, 'sonnet', 'medium', false, 1]);
  }
  for (const model of config.models) assert.equal(grant({ config, kind: 'work', wish: { model, effort: 'low' }, left: 15 }).model, model);
});

test('a kind with a model of its own does not take the team\'s wish', () => {
  for (const kind of ['talk', 'postcard']) {
    const g = grant({ config, kind, wish: { model: 'fable', effort: 'high' }, left: 15 });
    assert.deepEqual([g.model, g.effort, g.asked, g.asAsked, g.capUsd], ['haiku', 'low', null, false, config.sessions[kind].capUsd]);
  }
});

test('a session that would not fit what is left of the day is not started, and the reason is said', () => {
  assert.equal(grant({ config, kind: 'work', wish: {}, left: 2.5 }).ok, true);
  assert.deepEqual(grant({ config, kind: 'work', wish: {}, left: 2.49 }), { ok: false, reason: '$2.49 is left of today\'s $15.00, and it may cost $2.50' });
  assert.match(grant({ config, kind: 'talk', wish: {}, left: -1 }).reason, /^\$0\.00 is left/);
  assert.match(grant({ config, kind: 'dance', wish: {}, left: 15 }).reason, /no session of kind "dance"/);
  assert.equal(usd(0.4), '$0.40');
});

test('a session bought with the team\'s coins is beyond the day\'s allowance, at the effort it was bought with', () => {
  const g = grant({ config, kind: 'work', wish: {}, left: 0, bought: { effort: 'high' } });
  assert.deepEqual([g.ok, g.bought, g.effort, g.capUsd], [true, true, 'high', 2.5]);
  assert.deepEqual([grant({ config, kind: 'research', wish: {}, left: 0, bought: { effort: null } }).effort, grant({ config, kind: 'research', wish: {}, left: 0 }).ok], ['medium', false]);
});
