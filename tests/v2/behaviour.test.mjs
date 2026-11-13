// K3-K5 and K11: fleeing, hunting, satiation, stamina, the re-entry rule
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PREY, PREDATOR } from '../../src/v2/sim/config.js';
import { emptyWorld, deg } from './helpers.mjs';

test('a prey that sees a predator runs until it is out of sight (K3)', () => {
  // Flight distance is the edge of the prey's own sight: once the predator is
  // out of view the alarm fades, so the test asks for the peak distance
  let away = 0;
  const trials = 40;
  for (let i = 0; i < trials; i++) {
    const w = emptyWorld({ seed: 100 + i });
    const prey = w.add('prey', 800, 500, 0, { hunger: 0.1 });
    // predator somewhere in the front 240 degrees, 70 px away, standing still
    const a = deg(-120 + (240 * i) / (trials - 1));
    const px = 800 + Math.cos(a) * 70;
    const py = 500 + Math.sin(a) * 70;
    w.add('predator', px, py, a + Math.PI, { frozen: true });
    let peak = 0;
    for (let t = 0; t < 75; t++) {
      w.step();
      peak = Math.max(peak, Math.hypot(prey.x - px, prey.y - py));
    }
    if (peak >= PREY.eyes.range) away++;
  }
  assert.ok(away / trials >= 0.9, `${away}/${trials} prey got out of sight within 1.25 s`);
});

test('alarm spreads to neighbours that cannot see the predator, weaker with each hop (K3)', () => {
  const w = emptyWorld();
  // predator 80 px in front of `seer`; hop1 and hop2 are beyond prey sight range (120 px) from it
  w.add('predator', 480, 500, 0, { frozen: true });
  const seer = w.add('prey', 560, 500, Math.PI, { hunger: 0.1 });
  const hop1 = w.add('prey', 605, 520, Math.PI, { hunger: 0.1 });
  const hop2 = w.add('prey', 650, 540, Math.PI, { hunger: 0.1 });
  w.advance(4);
  assert.ok(seer.fear > 0.9, `seer fear ${seer.fear.toFixed(2)}`);
  assert.equal(hop1.predVis, 0, 'hop1 does not see the predator');
  assert.equal(hop2.predVis, 0, 'hop2 does not see the predator');
  assert.ok(hop1.fear > 0.1 && hop1.fear < seer.fear, `hop1 fear ${hop1.fear.toFixed(2)}`);
  assert.ok(hop2.fear > 0 && hop2.fear < hop1.fear, `hop2 fear ${hop2.fear.toFixed(2)}`);
});

test('a frightened prey heads for a nearby bush (K3)', () => {
  let reached = 0;
  for (let i = 0; i < 12; i++) {
    const w = emptyWorld({ seed: 300 + i, bushes: [{ x: 700, y: 400, r: 30 }] });
    // fear without a visible predator (adrenaline only), so cover is the strongest pull
    const prey = w.add('prey', 700, 520, deg(-60 - i * 5), { hunger: 0.1, fear: 1 });
    w.advance(150);
    if (prey.inBush || Math.hypot(prey.x - 700, prey.y - 400) < 45) reached++;
  }
  assert.ok(reached >= 9, `${reached}/12 reached the bush`);
});

test('a hungry predator turns to visible prey and catches it (K4)', () => {
  const w = emptyWorld();
  const pred = w.add('predator', 300, 300, deg(20), { hunger: 0.9 });
  w.add('prey', 450, 330, 0, { frozen: true });
  let t = 0;
  while (w.stats.caught === 0 && t < 600) {
    w.step();
    t++;
  }
  assert.equal(w.stats.caught, 1, 'caught within 10 s');
  assert.ok(pred.eating > 0, 'eating after the catch');
});

test('a full predator ignores prey, then hunger returns gradually (K4)', () => {
  const w = emptyWorld();
  const pred = w.add('predator', 300, 300, 0, { hunger: 0.9 });
  w.add('prey', 330, 300, 0, { frozen: true });
  w.advance(60);
  assert.equal(w.stats.caught, 1);
  // a second prey right under its nose while it eats and digests
  w.add('prey', pred.x + 12, pred.y, 0, { frozen: true });
  w.advance(PREDATOR.eatTicks + 300);
  assert.equal(w.stats.caught, 1, 'no second catch while eating or full');
  assert.ok(pred.hunger > 0 && pred.hunger < PREDATOR.huntFrom + 0.05, `hunger ${pred.hunger.toFixed(2)} returns slowly`);
  // once hungry again it takes the prey
  w.advance(Math.ceil((PREDATOR.huntFull - pred.hunger) / PREDATOR.hungerRate) + 200);
  assert.equal(w.stats.caught, 2, 'hunts again when hungry');
});

test('predators are faster in a sprint, prey last longer and turn tighter (K5)', () => {
  assert.ok(PREDATOR.sprint > PREY.sprint);
  assert.ok(PREY.stamina.drain < PREDATOR.stamina.drain);
  assert.ok(PREY.maxTurn > PREDATOR.maxTurn);
});

test('a long sprint exhausts an animal and it slows to a walk until rested (K5)', () => {
  const w = emptyWorld();
  const pred = w.add('predator', 100, 500, 0, { hunger: 1 });
  // a decoy just out of reach that runs at the predator's pace: the chase never ends
  const decoy = w.add('prey', 200, 500, 0, { frozen: true });
  let episodes = 0;
  let since = -1; // tick the current exhaustion began
  let maxSpeedAfter = 0;
  for (let t = 0; t < 900; t++) {
    decoy.x = Math.min(1500, pred.x + 90);
    decoy.y = pred.y;
    w.step();
    if (pred.exhausted && since < 0) {
      since = t;
      episodes++;
    } else if (!pred.exhausted) since = -1;
    // allow 30 ticks to brake from a sprint
    if (since >= 0 && t > since + 30) maxSpeedAfter = Math.max(maxSpeedAfter, pred.speed);
  }
  assert.ok(episodes > 0, 'got exhausted');
  assert.ok(maxSpeedAfter <= PREDATOR.cruise + 1e-9, `walks while exhausted (max ${maxSpeedAfter.toFixed(2)})`);
});

test('a caught prey re-enters later, far from every predator (K11)', () => {
  const w = emptyWorld({ grass: 'map' });
  w.add('predator', 300, 300, 0, { hunger: 0.9 });
  w.add('predator', 1300, 700, 0, { frozen: true });
  w.add('prey', 330, 300, 0, { frozen: true });
  w.advance(60);
  assert.equal(w.stats.caught, 1);
  assert.equal(w.counts().prey, 0);
  assert.equal(w.counts().waiting, 1);
  w.advance(w.cfg.respawnDelay);
  const back = w.creatures.find((c) => c.species === 'prey');
  assert.ok(back, 're-entered');
  for (const p of w.creatures.filter((c) => c.species === 'predator')) {
    assert.ok(Math.hypot(p.x - back.x, p.y - back.y) >= w.cfg.respawnClearance - 40, 'far from predators');
  }
});
