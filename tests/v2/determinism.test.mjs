// K8: the simulation speed changes how many ticks run per frame, never the ticks themselves
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../../src/v2/sim/world.js';

test('the same meadow at 1x and 10x passes through identical states', () => {
  const slow = new World({ seed: 5 });
  const fast = new World({ seed: 5 });
  for (let i = 0; i < 2000; i++) slow.step();
  for (let i = 0; i < 200; i++) fast.advance(10);
  assert.equal(fast.tick, slow.tick);
  assert.equal(fast.fingerprint(), slow.fingerprint());
  assert.deepEqual(fast.stats, slow.stats);
});

test('a different seed gives a different meadow', () => {
  const a = new World({ seed: 5 });
  const b = new World({ seed: 6 });
  a.advance(300);
  b.advance(300);
  assert.notEqual(a.fingerprint(), b.fingerprint());
});
