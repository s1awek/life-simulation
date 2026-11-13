import { WORLD_DEFAULTS, GRASS, PREY } from './config.js';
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
    this.nextId = 1;
    this.tick = 0;
    this.stats = { chases: 0, caught: 0, reentered: 0, stuck: 0 };
    this.marks = []; // catch sites, for the renderer
    this.pending = []; // ticks at which caught prey re-enter

    if (cfg.populate !== false) {
      for (let i = 0; i < cfg.preyCount; i++) this.spawn('prey');
      for (let i = 0; i < cfg.predatorCount; i++) this.spawn('predator');
    }
  }

  add(species, x, y, angle = this.rng.next() * TAU, opts = {}) {
    const c = new Creature(this, species, x, y, angle, opts);
    this.creatures.push(c);
    return c;
  }

  spawn(species, clearance = 0) {
    const { x, y } = this.freeSpot(clearance);
    return this.add(species, x, y);
  }

  /** Random spot outside rocks, optionally far from every predator. */
  freeSpot(clearance = 0) {
    for (let i = 0; i < 60; i++) {
      const x = this.rng.range(20, this.width - 20);
      const y = this.rng.range(20, this.height - 20);
      if (this.terrain.inRock(x, y, 12)) continue;
      if (clearance > 0 && this.creatures.some((c) => c.species === 'predator' && Math.hypot(c.x - x, c.y - y) < clearance)) continue;
      return { x, y };
    }
    return { x: this.width / 2, y: this.height / 2 };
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
    this.trackChases();
    this.reenterPrey();
    if (this.marks.length && this.tick - this.marks[0].tick > this.cfg.catchMarkTicks) this.marks.shift();
  }

  advance(ticks) {
    for (let i = 0; i < ticks; i++) this.step();
  }

  resolveCatches() {
    let anyCaught = false;
    for (const p of this.creatures) {
      if (p.species !== 'predator' || !p.alive || p.eating > 0 || p.drive <= 0) continue;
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

      target.alive = false;
      anyCaught = true;
      p.eating = p.cfg.eatTicks;
      p.hunger = 0;
      p.drive = 0;
      p.catches++;
      if (!p.chasing) this.stats.chases++; // an ambush still counts as a hunt
      p.chasing = false;
      this.stats.caught++;
      this.marks.push({ x: target.x, y: target.y, tick: this.tick });
      this.pending.push(this.tick + this.cfg.respawnDelay);
    }
    if (anyCaught) this.creatures = this.creatures.filter((c) => c.alive);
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

  reenterPrey() {
    while (this.pending.length && this.pending[0] <= this.tick) {
      this.pending.shift();
      this.spawn('prey', this.cfg.respawnClearance);
      this.stats.reentered++;
    }
  }

  counts() {
    let prey = 0;
    let predators = 0;
    for (const c of this.creatures) {
      if (c.species === 'prey') prey++;
      else predators++;
    }
    return { prey, predators, waiting: this.pending.length };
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
