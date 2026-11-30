# v2: a meadow that sees (Braitenberg ecosystem)

Branch `v2-ecosystem`. A new core next to the original app: `index.html` (neural networks and
evolution) is untouched, the new page is `v2.html`. Status markers: `[measured]` = reproduced by a
script or test named next to it, `[decision]` = chosen, not derived, `[hypothesis]` = not checked yet.

```
npm run dev        # then open http://localhost:5173/v2.html  (?seed=N replays a meadow)
npm test           # node:test, about 12 s
node scripts/v2-probe.mjs 20000 1,2,3   # headless measurement, one line block per seed
```

## Why a new core

Headless measurement of the original simulation (13.11.2026, 3000x2000 world, 60 000 ticks, two runs
per speed) `[measured]`:

| | speed 1x (default) | speed 10x |
|---|---|---|
| mean predators | 14-21 | 16-19 |
| mean prey | 168-169 | 34 |
| animals added by the extinction rescue | 13-24 (all predators) | 139-171 |
| animals added by the generation top-up | 0 | 937-951 |

- The ecosystem was held up by counters, not by the food chain: at 1x a hard population cap sets the prey
  count, at 10x the generation top-up adds about 950 animals per 60 000 ticks.
- The speed slider changed the ecology: plants regrew per rendered frame (max 3), not per tick, so at 10x
  grass regrew ten times slower in simulation time.
- One population cap shared by both species blocked predator births whenever prey filled it.
- Sight went through rocks, the predator chased at full range while prey fled only from 55% of it, both
  species had the same speed formula and nobody tired.
- "Movement without sense" `[hypothesis]`: 744 random weights give a fixed but chaotic input-to-turn
  mapping that the steering instinct keeps correcting. Would be settled by a run with the network zeroed.

## Step 1: movement only

Scope `[decision]`: Braitenberg brains, grass as a field, a few predators. No energy, starvation, births
or evolution yet; a caught prey re-enters after 5 s at a spot at least 260 px from every predator, so the
herd keeps its size and the page says so.

### Files

- `src/v2/sim/` - the simulation, no DOM. `world.js` (tick loop, catches, chase stats, re-entry),
  `creature.js` (motors to motion, stamina, grazing, collisions), `perception.js` (eyes, hearing,
  touch, the shared `sight()` predicate), `brain.js` (wires to motors), `wiring.js` (the wiring tables),
  `grass.js` (biomass field), `terrain.js` (rocks, bushes, line of sight), `config.js` (every tunable).
- `src/v2/ui/` - Canvas2D renderer, live wiring diagram, palette. `src/v2/main.js` - fixed-timestep loop,
  controls, inspector. `v2.html`, `src/v2/style.css`.
- `tests/v2/` - determinism, perception, behaviour, long run. `scripts/v2-probe.mjs` - measurement.

### The brain

Each eye feeds a channel into the two flippers. A stronger left flipper turns the animal right.
Wire kinds follow Braitenberg: uncrossed excitatory = fear (turns away), crossed excitatory = aggression
(turns toward and speeds up), uncrossed inhibitory = love (turns toward and slows down, stops at the source),
crossed inhibitory = explorer (turns away, slows near it). `both` feeds both flippers equally (pure
speed change). Internal states never steer, they only scale wires (`mod`).

| Prey channel | wiring | role |
|---|---|---|
| predator | same, + | fear |
| startled herd (peers' fear, per eye) | same, + | fear: the herd turns away from the side where neighbours are most alarmed |
| grass ahead | same, -, x hunger x calm | love |
| grass underfoot | both, -, x hunger x calm | stop to graze |
| bush | cross, +, x fear | aggression: a frightened prey runs into cover |
| inside a bush | both, -, x fear | stop: hide |
| herd | same, -, x calm | love |
| too close (touch) | same, + | fear: personal space |
| rock or edge (whiskers) | cross, - | explorer |

| Predator channel | wiring | role |
|---|---|---|
| prey | cross, +, x hunger | aggression |
| other predator | same, + | fear: rivals spread out |
| rock or edge | cross, - | explorer |

Each animal's wire strengths vary +-15% around the species table (bold and cautious prey, keen and lazy
hunters).

### Decisions that matter

- **Turn comes from the unclamped motor difference** `[measured]`. Motors are clamped to 0..2 for speed,
  but a sprinting animal saturated both flippers at 2 and lost all steering: prey ran straight into
  predators and hunts succeeded 86-98% of the time. Computing the turn from `L - R` before the clamp was
  the decisive fix.
- **Flight is close to all-or-nothing**: alarm = smoothstep over max(sight, hearing). A predator inside
  flight distance gives full alarm, one at the edge of sight barely registers. Prey run until the predator
  is out of their sight (120 px), then the fear fades (`fearDecay`).
- **Hearing**: non-directional, fear only, and only for predators moving above cruise speed. A stalking
  predator is silent, a sprinting one is heard from any side within 75 px.
- **Contagion weakens per hop**: a prey takes 0.65 x a visible neighbour's fear x closeness.
- **Herd pull grows with distance** and is zero inside 30 px: without that, pairs of prey orbited each
  other and counted as stuck.
- **Noise**: slow Ornstein-Uhlenbeck drift of heading and pace plus a fast zig-zag scaled by fear (protean
  escape). Per-motor noise made animals circle.
- **Grazing**: bite = biteMax x g / (g + 0.25), capped by bite rate, not by appetite, so thin grass cannot
  feed a hungry prey and it moves on. Logistic regrowth runs inside the tick.
- **Asymmetry** `[decision]`: predator sprint 2.85 vs prey 2.45; predator stamina lasts about 170 ticks of
  full sprint and recovers slowly, prey about 480; prey turn tighter. Predators see 240 px in a narrow
  cone, prey 120 px almost all around (blind spot straight behind). Predators move at half speed in
  bushes and see a prey inside a bush only within 20 px.
- **Determinism** `[measured]`: seeded generator, everything that changes over time inside `step()`,
  fixed 60 ticks per second in the page. 1x and 10x replay identical states.

### Measurements (13.11.2026, `scripts/v2-probe.mjs 20000`, seeds 1, 2, 3) `[measured]`

| | seed 1 | seed 2 | seed 3 |
|---|---|---|---|
| hunt success | 48.0% | 38.5% | 48.4% |
| catches per predator per 10k ticks | 4.9 | 4.3 | 4.9 |
| stuck interventions in 20k ticks (140 prey + 6 predators) | 102 | 104 | 106 |
| meadow fertility under prey vs whole meadow | 0.85 vs 0.61 | 0.85 vs 0.78 | 0.73 vs 0.49 |
| grass standing | 89% | 91% | 86% |
| prey fleeing / predators exhausted | 11.9% / 17.6% | 11.7% / 22.4% | 10.2% / 16.4% |
| headless speed | 1889 ticks/s | 1818 ticks/s | 1801 ticks/s |

Stuck interventions are isolated: no animal stays stuck for more than 3 consecutive checks (6 s), asserted
in `tests/v2/longrun.test.mjs`. Of 59 catches on seed 1, 25 came from the prey's blind spot, 19 from the
side, 15 with the predator in front, 15 inside a bush.

### Tests

19 tests (`npm test`): field of view and range of both species, rocks block sight, bush concealment,
fleeing until out of sight, contagion per hop, cover seeking, hunting, satiation, exhaustion, re-entry,
1x vs 10x determinism, and two 12 000-tick full meadows (hunt success 10-60%, nobody inside a rock or off
the meadow, herd size constant, prey on fertile ground). Instrument check `[measured]`: removing the
prey's fear wire, the predator's stamina drain, or narrowing prey vision each makes 3-6 tests fail.

## Step 2: energy and births (in progress, not committed)

State on 13.11.2026: the simulation core works, tuning is not finished, tests and the page are not
updated yet (the step 1 satiation test reads `PREDATOR.hungerRate` and the re-entry test checks a
mechanism that is gone, so `npm test` is expected to fail until they are rewritten).

### What changed in the core

- Energy 0..1 replaces hunger (`hunger` is now `1 - energy`). Drain per tick = `basal x (1 + run x pace^2)`,
  so a sprint costs about three times a walk. Prey turn grass into energy one to one, a predator gets
  `meal` per catch. Zero energy = death by starvation; every animal also has a lifespan (+-25%).
- Births in `Creature.lifeEvents()`: adult, energy above `birth.at`, a minimum interval since the last
  young, prey calm, predator not chasing. The parent pays `birth.cost`, the young starts with `birth.child`
  next to the parent. No population cap, no refill, no re-entry: the world never looks at totals.
- Predator territory: a predator does not breed while another adult predator is within
  `birth.territory` px (a local, scent-like check, `World.adultNear`). This is the only brake on predator
  numbers besides food.
- Prey forage better: a hungry prey on bare ground walks on faster (`bare ground` wire, `bareBelow`), and
  the herd stops pulling a starving prey (`leaveHerd`). A frightened prey still grazes at
  `1 - fearGrazeCost x fear`. Starving prey sprint slower (`weak`), so predators take the weak.
- `World` keeps births and deaths by cause, a population history every 60 ticks and the tick of each
  extinction. `scripts/v2-ecology.mjs <ticks> <seed> [Obj.path=value ...] [--quiet]` runs one meadow
  headless and ends with a `RESULT` JSON line.

### Tuning measurements (8 seeds x 30 000 ticks each) `[measured]`

| configuration | both species alive | prey range | predator range | main prey death |
|---|---|---|---|---|
| predator basal 1/9000, meal 0.6, territory 180 | 2/8 | 0-400 | 0-42 | starvation after a predator boom |
| predator basal 0.0002, meal 0.5, territory 180 | 7/8 | 44-672 | 1-19 | starvation |
| same + bare-ground foraging | 8/8 | 75-892 | 2-19 | starvation |
| basal 0.00015, meal 0.6, territory 300, weak sprint 0.7 (current defaults) | 8/8 | 99-725 | 1-15 | starvation |

- Prey alone overshoot their grass: 140 prey grow past 500, eat the meadow down to 26% and then die of
  hunger in large numbers (seed 1). Before the foraging change, prey died on bare ground (median grass
  0.05 where they fell) while grass stood elsewhere; the change halved starvation deaths.
- Raising `GRASS.biteHalf` to 0.45 (thin grass not worth grazing) starves predators out: 1/8 and 4/8.
- Hunt success stays 44-62%; predators spend 3-12% of their time below 0.15 energy.

### Open problems

- Prey are held down by grass, not by predators: starvation kills 5-10 times more prey than predators do.
- Predator numbers drop to 1-3 on some seeds; over 200 000 ticks that risks chance extinction.
- Prey peaks of 600-900 are too many for a smooth page (headless speed falls to about 200 ticks/s).
- Candidate fixes `[hypothesis]`: lower grass production so the prey ceiling is around 300-400, a stronger
  predator numerical response when prey are many, then the 10 seeds x 200 000 ticks criterion.

## Next steps

1. Finish step 2: tuning against the criterion "both species alive after 200 000 ticks on 9 of 10 seeds",
   new tests (starvation, births, old age, population bookkeeping), the page (population chart, deaths by
   cause, extinction notice, energy in the inspector, young drawn smaller).
2. Step 3: inheritance with mutation of wire strengths.
3. Step 4: phase plot (prey vs predators) in the page.
