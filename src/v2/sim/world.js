import { WORLD_DEFAULTS, GRASS, PREY, SPECIES } from './config.js';
import { createRng } from './rng.js';
import { generateTerrain, createTerrain } from './terrain.js';
import { GrassField } from './grass.js';
import { SpatialGrid } from './spatial.js';
import { Creature } from './creature.js';
import { perceive } from './perception.js';
import { think } from './brain.js';
import { TAU } from './math.js';

/**
 * The meadow. Everything that changes over time happens inside step(), one
 * tick at a time, so a world replays identically at any simulation speed.
 */
export class World {
  /**
   * @param {object} opts - overrides of WORLD_DEFAULTS plus:
   *   seed, terrain ({rocks, bushes} to place by hand), grass ('map'|'full'|'none'),
   *   populate (false = start empty, for tests)
   */
  constructor(opts = {}) {
    const cfg = { ...WORLD_DEFAULTS, ...opts };
    this.cfg = cfg;
    this.seed = opts.seed ?? 1;
    this.rng = createRng(this.seed);
    this.width = cfg.width;
    this.height = cfg.height;
    this.terrain = opts.terrain
      ? createTerrain(this.width, this.height, opts.terrain.rocks, opts.terrain.bushes)
      : generateTerrain(this.width, this.height, cfg, this.rng);
    this.grass = new GrassField(this.width, this.height, GRASS, this.rng, this.terrain, opts.grass ?? 'map');
    this.grid = new SpatialGrid(this.width, this.height, cfg.gridCell);

    this.creatures = [];
    this.newborn = [];
    this.anyDead = false;
    this.nextId = 1;
    this.tick = 0;
    const perSpecies = () => ({ prey: 0, predator: 0 });
    this.stats = { chases: 0, caught: 0, stuck: 0, born: perSpecies(), starved: perSpecies(), old: perSpecies() };
    this.marks = []; // catch and starvation sites, for the renderer
    this.history = []; // [tick, prey, predators] once per historyEvery ticks
    this.extinct = { prey: null, predator: null }; // tick a species died out

    if (cfg.populate !== false) {
      // Founders of mixed ages, so they do not all grow old at once
      for (let i = 0; i < cfg.preyCount; i++) this.spawn('prey', { age: Math.floor(this.rng.range(0, PREY.life.span * 0.5)) });
      for (let i = 0; i < cfg.predatorCount; i++) {
        this.spawn('predator', { age: Math.floor(this.rng.range(0, SPECIES.predator.life.span * 0.5)) });
      }
    }
    this.record();
  }

  add(species, x, y, angle = this.rng.next() * TAU, opts = {}) {
    const c = new Creature(this, species, x, y, angle, opts);
    this.creatures.push(c);
    return c;
  }

  spawn(species, opts = {}) {
    const { x, y } = this.freeSpot();
    return this.add(species, x, y, this.rng.next() * TAU, opts);
  }

  /** Random spot outside rocks. */
  freeSpot() {
    for (let i = 0; i < 60; i++) {
      const x = this.rng.range(20, this.width - 20);
      const y = this.rng.range(20, this.height - 20);
      if (!this.terrain.inRock(x, y, 12)) return { x, y };
    }
    return { x: this.width / 2, y: this.height / 2 };
  }

  die(c, cause) {
    c.alive = false;
    c.cause = cause;
    this.anyDead = true;
    if (cause === 'caught') this.stats.caught++;
    else this.stats[cause][c.species]++;
    if (cause !== 'old') this.marks.push({ x: c.x, y: c.y, tick: this.tick, kind: cause });
  }

  /** Is another adult of the same species within radius r? (Grid positions are from the start of the tick.) */
  adultNear(c, r) {
    let found = false;
    this.grid.query(c.x, c.y, r, (o) => {
      if (found || o === c || o.species !== c.species || !o.alive || !o.adult) return;
      if ((o.x - c.x) ** 2 + (o.y - c.y) ** 2 < r * r) found = true;
    });
    return found;
  }

  /** A young one next to its parent, just behind it. */
  birth(parent, energy) {
    const r = parent.cfg.radius * 2 + 1;
    const back = parent.angle + Math.PI + this.rng.range(-0.6, 0.6);
    let x = parent.x + Math.cos(back) * r;
    let y = parent.y + Math.sin(back) * r;
    const pad = parent.cfg.radius;
    if (this.terrain.inRock(x, y, pad) || x < pad || y < pad || x > this.width - pad || y > this.height - pad) {
      x = parent.x;
      y = parent.y;
    }
    const angle = parent.angle + this.rng.gauss() * 0.5;
    this.newborn.push(new Creature(this, parent.species, x, y, angle, { energy, age: 0 }));
    this.stats.born[parent.species]++;
  }

  step() {
    this.tick++;
    this.grass.update(this.tick);
    this.grid.rebuild(this.creatures);

    // Two phases: everyone senses the same snapshot, then everyone moves
    for (const c of this.creatures) {
      if (c.frozen) continue;
      perceive(c, this);
      think(c, this);
    }
    for (const c of this.creatures) {
      if (!c.frozen) c.act(this);
    }

    this.resolveCatches();
    const died = this.anyDead;
    if (died) {
      this.creatures = this.creatures.filter((c) => c.alive);
      this.anyDead = false;
    }
    this.trackChases();
    if (this.newborn.length) {
      for (const c of this.newborn) this.creatures.push(c);
      this.newborn.length = 0;
    }
    if (died) this.checkExtinct();
    if (this.tick % this.cfg.historyEvery === 0) this.record();
    while (this.marks.length && this.tick - this.marks[0].tick > this.cfg.catchMarkTicks) this.marks.shift();
  }

  /** Population sample for the chart. */
  record() {
    const { prey, predators } = this.counts();
    this.history.push([this.tick, prey, predators]);
  }

  /** The tick a species died out; a species with no one left never comes back. */
  checkExtinct() {
    const { prey, predators } = this.counts();
    if (prey === 0 && this.extinct.prey === null) this.extinct.prey = this.tick;
    if (predators === 0 && this.extinct.predator === null) this.extinct.predator = this.tick;
  }

  advance(ticks) {
    for (let i = 0; i < ticks; i++) this.step();
  }

  resolveCatches() {
    for (const p of this.creatures) {
      if (p.species !== 'predator' || !p.alive || p.frozen || p.eating > 0 || p.drive <= 0) continue;
      const reach = p.cfg.radius + PREY.radius + 2;
      let target = null;
      let best = reach;
      // Grid positions are from the start of the tick: widen the query by a few moves
      this.grid.query(p.x, p.y, reach + 8, (o) => {
        if (o.species !== 'prey' || !o.alive) return;
        const d = Math.hypot(o.x - p.x, o.y - p.y);
        if (d < best) {
          best = d;
          target = o;
        }
      });
      if (!target) continue;

      this.die(target, 'caught');
      p.eating = p.cfg.eatTicks;
      p.energy = Math.min(1, p.energy + p.cfg.meal);
      p.drive = 0;
      p.catches++;
      if (!p.chasing) this.stats.chases++; // an ambush still counts as a hunt
      p.chasing = false;
    }
  }

  /** A chase starts when a hungry predator locks onto prey and ends on a catch, loss of sight or exhaustion. */
  trackChases() {
    for (const p of this.creatures) {
      if (p.species !== 'predator' || p.eating > 0 || p.frozen) continue;
      if (!p.chasing) {
        if (p.drive > 0.3 && p.preyVis > 0.25 && !p.exhausted) {
          p.chasing = true;
          p.lostTicks = 0;
          this.stats.chases++;
        }
      } else {
        p.lostTicks = p.preyVis > 0.02 ? 0 : p.lostTicks + 1;
        if (p.lostTicks > 50 || p.exhausted) p.chasing = false;
      }
    }
  }

  counts() {
    let prey = 0;
    let predators = 0;
    for (const c of this.creatures) {
      if (c.species === 'prey') prey++;
      else predators++;
    }
    return { prey, predators };
  }

  /** Compact fingerprint of the full state, for determinism checks. */
  fingerprint() {
    let h = this.tick;
    for (const c of this.creatures) {
      h = (h * 31 + Math.round(c.x * 100)) % 2147483647;
      h = (h * 31 + Math.round(c.y * 100)) % 2147483647;
      h = (h * 31 + Math.round(c.angle * 1000)) % 2147483647;
    }
    let g = 0;
    for (let i = 0; i < this.grass.g.length; i += 7) g += this.grass.g[i];
    return `${h}:${g.toFixed(6)}:${this.stats.caught}`;
  }
}
