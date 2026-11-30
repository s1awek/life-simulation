/**
 * All tunables of the v2 meadow in one place. Units: pixels and ticks
 * (60 ticks = one second at 1x). Speeds are pixels per tick.
 */
const deg = (d) => (d * Math.PI) / 180;

export const WORLD_DEFAULTS = {
  width: 1600,
  height: 1000,
  preyCount: 140,
  predatorCount: 8,
  rockCount: 8,
  bushClusters: 8,
  catchMarkTicks: 360,
  gridCell: 64,
  historyEvery: 60, // population sample for the chart, once per meadow second
};

export const GRASS = {
  cell: 10,
  growth: 0.0002, // logistic growth rate per tick
  seed: 0.00002, // regrowth from bare soil (seeds blowing in)
  biteHalf: 0.25, // a bite is half as big where the grass stands this high (sparse grass is slow to eat)
  blobs: 15, // fertile meadows in the fertility map
  floor: 0.04,
  stride: 4, // each tick regrows every 4th row, at 4x the rate
};

/** Motor command m: 0 = stop, 1 = cruise (free), 2 = flat-out sprint (costs stamina). */
export const PREY = {
  radius: 4.5,
  cruise: 0.7,
  sprint: 2.45,
  accel: 0.09,
  maxTurn: 0.17,
  turnGain: 0.32,
  turnSpeedPenalty: 0.12, // turning gets harder with speed; prey are nimble
  stamina: { drain: 1 / 480, recover: 1 / 520, resumeAt: 0.3 },
  // Two side eyes: offset of each eye's axis from the heading and half its field.
  // 60 + 92 = 152 deg each side -> about 300 deg in total, a blind spot behind,
  // and the fields overlap in front so a threat ahead is still seen clearly.
  eyes: { offset: deg(60), halfFov: deg(92), range: 120, falloff: 1 },
  touch: { offset: deg(90), halfFov: deg(135) },
  peerRange: 85,
  herdSpacing: 30, // neighbours closer than this no longer pull
  crowdRange: 13,
  grassReach: 90,
  bareBelow: 0.35, // grass in reach below this counts as bare ground (a hungry prey walks on)
  leaveHerd: [0.55, 0.9], // hunger at which the herd stops pulling (from, gone)
  whiskers: { angle: deg(32), range: 30 },
  // Hearing: a charging predator is heard all around, blind spot included,
  // but only feeds fear (no direction); it keeps a fleeing prey running
  hearing: { range: 75 },
  // Energy 0..1 (hunger = 1 - energy). Drain per tick = basal * (1 + run * (speed / cruise)^2):
  // a sprint costs several times a walk. Grass eaten converts one to one.
  energy: { basal: 1 / 1000, run: 0.15, start: [0.45, 0.8] },
  biteMax: 0.0025, // most grass per tick, on lush grass and standing still
  fullAt: 0.04, // below this hunger the prey stops grazing
  fearGrazeCost: 0.6, // share of grazing lost at full fear (1 = a frightened prey never eats)
  // Life in ticks: adult from `maturity`, dies of old age at span +- spread
  life: { maturity: 3000, span: 10800, spread: 0.25 },
  // One young at a time: needs energy >= at, pays `cost`, the young starts with `child`
  birth: { at: 0.8, cost: 0.45, child: 0.35, every: 3000, calmBelow: 0.2 },
  weak: { below: 0.3, sprint: 0.7 }, // below this energy the sprint shrinks, to 70% of its extra speed at zero
  // Alarm from how strongly a predator is seen or heard: [starts, full].
  // With range 120 that puts the flight distance at roughly 100 px.
  alarm: [0.02, 0.3],
  fearDecay: 0.993, // adrenaline half-life ~100 ticks
  contagion: 0.65, // fear caught from a startled neighbour, weaker each hop
  baseDrive: 0.75,
  fearDrive: 1.4, // at full fear the prey runs flat out
  // Wander: slow drift of heading (rad/tick) and pace; zig: fast swerves in
  // panic (protean escape), scaled by fear, which a turning-limited hunter overshoots
  noise: { theta: 0.03, turn: 0.018, drive: 0.12 },
  zig: { theta: 0.15, turn: 0.09 },
};

export const PREDATOR = {
  radius: 7,
  cruise: 0.65,
  sprint: 2.85,
  accel: 0.075,
  maxTurn: 0.1,
  turnGain: 0.28,
  turnSpeedPenalty: 0.22, // a sprinting predator turns wide
  stamina: { drain: 1 / 170, recover: 1 / 650, resumeAt: 0.55 },
  // Forward-facing eyes: 22 + 40 = 62 deg each side -> about 124 deg, long range.
  eyes: { offset: deg(22), halfFov: deg(40), range: 240, falloff: 2 },
  rivalRange: 160,
  whiskers: { angle: deg(28), range: 42 },
  energy: { basal: 0.00015, run: 0.15, start: [0.5, 0.9] },
  meal: 0.6, // energy from one prey
  eatTicks: 200,
  life: { maturity: 4800, span: 21600, spread: 0.25 },
  birth: { at: 0.8, cost: 0.5, child: 0.4, every: 4800, territory: 300 },
  huntFrom: 0.3, // hunger below this: no interest in prey
  huntFull: 0.7, // hunger above this: full hunting drive
  restDrive: 0.3,
  patrolDrive: 0.75,
  bushSlow: 0.5, // predators push through bushes at half speed
  concealRange: 20, // prey inside a bush are visible only this close
  noise: { theta: 0.03, turn: 0.012, drive: 0.1 },
};

export const SPECIES = { prey: PREY, predator: PREDATOR };
