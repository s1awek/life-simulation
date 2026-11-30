// Headless population run for tuning and the balance criterion.
//   node scripts/v2-ecology.mjs <ticks> <seed> [PREY.birth.every=2400 GRASS.growth=0.00012 ...]
// Prints the population every `every` ticks and a summary line starting with "RESULT" (JSON),
// so many seeds can run in parallel and be collected: see scripts/v2-balance.mjs.
import * as config from '../src/v2/sim/config.js';
import { World } from '../src/v2/sim/world.js';

const [ticksArg, seedArg, ...overrides] = process.argv.slice(2);
const TICKS = parseInt(ticksArg || '60000', 10);
const SEED = parseInt(seedArg || '1', 10);
const quiet = overrides.includes('--quiet');
const every = 3000;

for (const o of overrides) {
  if (o.startsWith('--')) continue;
  const [path, raw] = o.split('=');
  const keys = path.split('.');
  let obj = config[keys.shift()];
  while (keys.length > 1) obj = obj[keys.shift()];
  obj[keys[0]] = Number(raw);
}

const w = new World({ seed: SEED });
const t0 = Date.now();
let maxPrey = 0;
let maxPred = 0;
let minPrey = Infinity;
let minPred = Infinity;
const line = [];
let prevSnap = [0, 0, 0, 0, 0, 0];
let predN = 0;
let predStarving = 0; // predator-ticks with energy below 0.15
for (let t = 1; t <= TICKS; t++) {
  w.step();
  const { prey, predators } = w.counts();
  if (t > 6000) {
    maxPrey = Math.max(maxPrey, prey);
    maxPred = Math.max(maxPred, predators);
    minPrey = Math.min(minPrey, prey);
    minPred = Math.min(minPred, predators);
  }
  if (t % 50 === 0) {
    for (const c of w.creatures) {
      if (c.species !== 'predator') continue;
      predN++;
      if (c.energy < 0.15) predStarving++;
    }
  }
  if (t % every === 0) {
    const st = w.stats;
    const snap = [st.born.prey, st.caught, st.starved.prey, st.old.prey, st.born.predator, st.starved.predator];
    const d = snap.map((v, i) => v - prevSnap[i]);
    prevSnap = snap;
    let grass = 0;
    for (let i = 0; i < w.grass.g.length; i++) grass += w.grass.g[i];
    line.push(`${prey}/${predators} [prey +${d[0]} c${d[1]} s${d[2]} o${d[3]} | pred +${d[4]} s${d[5]} | grass ${Math.round((100 * grass) / w.grass.g.length)}]`);
  }
  if (prey === 0 && predators === 0) break;
}
const secs = (Date.now() - t0) / 1000;
const s = w.stats;
const result = {
  seed: SEED,
  ticks: w.tick,
  survived: { prey: w.extinct.prey === null, predator: w.extinct.predator === null },
  extinct: w.extinct,
  final: w.counts(),
  range: { prey: [minPrey, maxPrey], predator: [minPred, maxPred] },
  born: s.born,
  starved: s.starved,
  old: s.old,
  caught: s.caught,
  success: s.chases ? +(s.caught / s.chases).toFixed(3) : null,
  predatorTimeStarving: predN ? +(predStarving / predN).toFixed(3) : null,
  ticksPerSec: Math.round(w.tick / secs),
};
if (!quiet) console.log(`seed ${SEED}, every ${every} ticks: prey/predators [prey born, caught, starved, old | predators born, starved | grass %]\n  ${line.join('\n  ')}`);
console.log(`RESULT ${JSON.stringify(result)}`);
