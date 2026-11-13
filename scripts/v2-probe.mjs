// Headless measurement of the v2 meadow, used for tuning and as the self-test
// behind the acceptance criteria. Usage:
//   node scripts/v2-probe.mjs [ticks=20000] [seeds=1,2,3]
import { World } from '../src/v2/sim/world.js';

const TICKS = parseInt(process.argv[2] || '20000', 10);
const SEEDS = (process.argv[3] || '1,2,3').split(',').map(Number);

for (const seed of SEEDS) {
  const w = new World({ seed });
  const acc = {
    samples: 0, preyGrass: 0, fieldGrass: 0, preyK: 0, hunger: 0, fear: 0, fleeing: 0, preyExhausted: 0,
    preySpeed: 0, predEating: 0, predChasing: 0, predExhausted: 0, predSpeed: 0, preyN: 0, predN: 0,
  };
  const t0 = Date.now();
  for (let t = 1; t <= TICKS; t++) {
    w.step();
    if (t % 25 !== 0 || t < 1000) continue;
    acc.samples++;
    acc.fieldGrass += w.grass.mean();
    for (const c of w.creatures) {
      if (c.species === 'prey') {
        acc.preyN++;
        acc.preyGrass += w.grass.at(c.x, c.y);
        const gi = w.grass.index(c.x, c.y);
        if (gi >= 0) acc.preyK += w.grass.K[gi];
        acc.hunger += c.hunger;
        acc.fear += c.fear;
        if (c.fear > 0.3) acc.fleeing++;
        if (c.exhausted) acc.preyExhausted++;
        acc.preySpeed += c.speed;
      } else {
        acc.predN++;
        if (c.eating > 0) acc.predEating++;
        if (c.chasing) acc.predChasing++;
        if (c.exhausted) acc.predExhausted++;
        acc.predSpeed += c.speed;
      }
    }
  }
  const dt = (Date.now() - t0) / 1000;
  let meanK = 0;
  for (const k of w.grass.K) meanK += k;
  meanK /= w.grass.K.length;
  const s = w.stats;
  const pct = (a, b) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
  console.log(`seed ${seed}: ${TICKS} ticks in ${dt.toFixed(1)}s (${Math.round(TICKS / dt)} ticks/s), grass cover ${(w.grass.coverage() * 100).toFixed(0)}%`);
  console.log(`  hunts: chases=${s.chases} caught=${s.caught} success=${pct(s.caught, s.chases)} per predator per 10k ticks=${((s.caught / w.cfg.predatorCount) * (10000 / TICKS)).toFixed(1)} stuck=${s.stuck}`);
  console.log(`  prey: meadow fertility underfoot ${(acc.preyK / acc.preyN).toFixed(2)} vs map ${meanK.toFixed(2)}, grass underfoot ${(acc.preyGrass / acc.preyN).toFixed(2)} vs field ${(acc.fieldGrass / acc.samples).toFixed(2)}, hunger ${(acc.hunger / acc.preyN).toFixed(2)}, fear ${(acc.fear / acc.preyN).toFixed(2)}, fleeing ${pct(acc.fleeing, acc.preyN)}, exhausted ${pct(acc.preyExhausted, acc.preyN)}, speed ${(acc.preySpeed / acc.preyN).toFixed(2)}`);
  console.log(`  predators: eating ${pct(acc.predEating, acc.predN)}, chasing ${pct(acc.predChasing, acc.predN)}, exhausted ${pct(acc.predExhausted, acc.predN)}, speed ${(acc.predSpeed / acc.predN).toFixed(2)}`);
}
