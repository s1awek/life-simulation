// K1 and K2: range, field of view, rocks and bushes decide what an animal can see
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sight, perceive } from '../../src/v2/sim/perception.js';
import { PREY, PREDATOR } from '../../src/v2/sim/config.js';
import { emptyWorld, deg } from './helpers.mjs';

test('a rock between hunter and prey hides the prey', () => {
  const open = emptyWorld();
  const p1 = open.add('predator', 200, 300, 0);
  const q1 = open.add('prey', 380, 300, 0);
  assert.ok(sight(p1, q1, open), 'visible in the open');

  const rocky = emptyWorld({ rocks: [{ x: 290, y: 300, r: 30 }] });
  const p2 = rocky.add('predator', 200, 300, 0);
  const q2 = rocky.add('prey', 380, 300, 0);
  assert.equal(sight(p2, q2, rocky), null, 'hidden behind the rock');
});

test('prey see almost all around but not straight behind', () => {
  const w = emptyWorld();
  const prey = w.add('prey', 500, 500, 0);
  const at = (a, d = 60) => w.add('predator', 500 + Math.cos(a) * d, 500 + Math.sin(a) * d, 0);
  assert.ok(sight(prey, at(0), w), 'ahead');
  assert.ok(sight(prey, at(deg(90)), w), 'side');
  assert.ok(sight(prey, at(deg(140)), w), 'behind the side');
  assert.equal(sight(prey, at(deg(180)), w), null, 'straight behind');
  const field = (PREY.eyes.offset + PREY.eyes.halfFov) * 2;
  assert.ok(field > deg(280) && field < deg(330), `prey field ${Math.round((field * 180) / Math.PI)} deg`);
});

test('predators see a narrow cone ahead', () => {
  const w = emptyWorld();
  const pred = w.add('predator', 500, 500, 0);
  const at = (a, d = 120) => w.add('prey', 500 + Math.cos(a) * d, 500 + Math.sin(a) * d, 0);
  assert.ok(sight(pred, at(0), w), 'ahead');
  assert.ok(sight(pred, at(deg(45)), w), 'ahead to the side');
  assert.equal(sight(pred, at(deg(90)), w), null, 'beside');
  assert.equal(sight(pred, at(deg(180)), w), null, 'behind');
  const field = (PREDATOR.eyes.offset + PREDATOR.eyes.halfFov) * 2;
  assert.ok(field < deg(150), 'predator field is narrow');
});

test('prey see near, predators see far', () => {
  assert.ok(PREDATOR.eyes.range > PREY.eyes.range * 1.5);
  const w = emptyWorld();
  const prey = w.add('prey', 500, 500, 0);
  assert.ok(sight(prey, w.add('predator', 500 + PREY.eyes.range - 5, 500, 0), w));
  assert.equal(sight(prey, w.add('predator', 500 + PREY.eyes.range + 5, 500, 0), w), null);
  const pred = w.add('predator', 100, 100, 0);
  assert.ok(sight(pred, w.add('prey', 100 + PREDATOR.eyes.range - 5, 100, 0), w));
  assert.equal(sight(pred, w.add('prey', 100 + PREDATOR.eyes.range + 5, 100, 0), w), null);
});

test('prey inside a bush are visible only up close', () => {
  const w = emptyWorld({ bushes: [{ x: 600, y: 500, r: 30 }] });
  const hidden = w.add('prey', 600, 500, 0);
  assert.ok(hidden.inBush);
  const far = w.add('predator', 600 - 60, 500, 0);
  const near = w.add('predator', 600 - PREDATOR.concealRange + 4, 500, 0);
  assert.equal(sight(far, hidden, w), null, '60 px away: hidden');
  assert.ok(sight(near, hidden, w), 'right next to it: seen');
  const outside = w.add('prey', 900, 500, 0);
  const watcher = w.add('predator', 840, 500, 0);
  assert.ok(sight(watcher, outside, w), 'the same distance in the open: seen');
});

test('perception feeds only what is visible into the predator channel', () => {
  const w = emptyWorld({ rocks: [{ x: 560, y: 500, r: 25 }] });
  const prey = w.add('prey', 500, 500, 0);
  w.add('predator', 620, 500, Math.PI); // ahead of the prey, behind the rock
  w.grid.rebuild(w.creatures);
  perceive(prey, w);
  assert.deepEqual(prey.sensors.predator, [0, 0]);
  assert.equal(prey.predVis, 0);
});

test('predators push through bushes more slowly than prey', () => {
  assert.ok(PREDATOR.bushSlow < 1);
});
