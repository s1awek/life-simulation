// K6, K7, K10, K11 on a full meadow: two seeds, 12 000 ticks each (200 s of meadow time)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../../src/v2/sim/world.js';

const TICKS = 12000;

for (const seed of [1, 2]) {
  test(`full meadow, seed ${seed}: hunts, grazing, no stuck animals, herd size kept`, () => {
    const w = new World({ seed });
    const runs = new Map(); // creature id -> { age of last stuck check, consecutive count }
    let worstRun = 0;
    w.onStuck = (c) => {
      const r = runs.get(c.id);
      const run = r && c.age - r.age === 120 ? r.run + 1 : 1;
      runs.set(c.id, { age: c.age, run });
      if (run > worstRun) worstRun = run;
    };

    let reentered = 0;
    let tooClose = 0;
    let misplaced = 0;
    let exhaustedSeen = false;
    let under = 0;
    let underN = 0;

    for (let t = 1; t <= TICKS; t++) {
      w.step();
      if (w.stats.reentered > reentered) {
        reentered = w.stats.reentered;
        const back = w.creatures[w.creatures.length - 1];
        for (const p of w.creatures) {
          if (p.species === 'predator' && Math.hypot(p.x - back.x, p.y - back.y) < w.cfg.respawnClearance) tooClose++;
        }
      }
      if (!exhaustedSeen) exhaustedSeen = w.creatures.some((c) => c.species === 'predator' && c.exhausted);
      if (t % 100 === 0) {
        const { prey, waiting } = w.counts();
        assert.equal(prey + waiting, w.cfg.preyCount, `herd size at tick ${t}`);
        for (const c of w.creatures) {
          const r = c.cfg.radius;
          if (w.terrain.inRock(c.x, c.y, r - 1)) misplaced++;
          if (c.x < r - 1e-6 || c.x > w.width - r + 1e-6 || c.y < r - 1e-6 || c.y > w.height - r + 1e-6) misplaced++;
        }
      }
      if (t > 2000 && t % 200 === 0) {
        for (const c of w.creatures) {
          if (c.species !== 'prey' || c.fear > 0.2) continue;
          const i = w.grass.index(c.x, c.y);
          if (i < 0) continue;
          under += w.grass.K[i];
          underN++;
        }
      }
    }

    const success = w.stats.caught / w.stats.chases;
    assert.ok(w.stats.chases > 30, `${w.stats.chases} hunts`);
    assert.ok(success >= 0.1 && success <= 0.6, `hunt success ${(success * 100).toFixed(1)}%`);
    assert.ok(worstRun <= 3, `an animal stayed stuck for ${worstRun} checks in a row`);
    assert.equal(misplaced, 0, 'animals inside rocks or outside the meadow');
    assert.ok(reentered > 0, 'caught prey re-entered');
    assert.equal(tooClose, 0, 're-entry next to a predator');
    assert.ok(exhaustedSeen, 'some predator ran out of stamina');
    // Fertility, not standing grass: the grass under a grazing animal is eaten down by definition
    const meanK = w.grass.K.reduce((a, k) => a + k, 0) / w.grass.K.length;
    assert.ok(under / underN > meanK + 0.05, `meadow fertility under calm prey ${(under / underN).toFixed(2)} vs whole meadow ${meanK.toFixed(2)}`);
  });
}
