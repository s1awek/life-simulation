import { SPECIES } from './config.js';
import { WIRING } from './wiring.js';
import { clamp, normAngle, smoothstep } from './math.js';

const CHANNELS = {
  prey: ['predator', 'alarm', 'grass', 'taste', 'bare', 'cover', 'hide', 'peers', 'crowd', 'obstacle'],
  predator: ['prey', 'rival', 'obstacle'],
};

export class Creature {
  /**
   * @param {object} opts - energy (or hunger = 1 - energy), age, fear, stamina,
   *   frozen (test hook: never thinks or moves)
   */
  constructor(world, species, x, y, angle, opts = {}) {
    const rng = world.rng;
    this.id = world.nextId++;
    this.species = species;
    this.cfg = SPECIES[species];
    this.wiring = WIRING[species];
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.speed = 0;
    this.alive = true;
    this.cause = null; // 'caught' | 'starved' | 'old', once dead
    this.frozen = !!opts.frozen;
    this.age = opts.age ?? 0;
    const life = this.cfg.life;
    this.lifespan = Math.round(life.span * (1 + life.spread * (2 * rng.next() - 1)));
    this.lastBirth = -Infinity;
    this.young = 0; // offspring count

    this.stamina = opts.stamina ?? 1;
    this.exhausted = false;
    this.energy = opts.energy ?? (opts.hunger != null ? 1 - opts.hunger : rng.range(...this.cfg.energy.start));
    this.fear = opts.fear ?? 0;
    this.nextFear = this.fear;
    this.drive = 0;
    this.eating = 0;
    this.inBush = world.terrain.inBush(x, y);

    // Personality: each connection's strength varies +-15% around the species
    // wiring (bold vs cautious prey, keen vs lazy hunters); handedness picks
    // the side to turn when a stimulus is dead ahead
    this.gains = this.wiring.map(() => clamp(1 + rng.gauss() * 0.15, 0.6, 1.4));
    this.handed = rng.next() < 0.5 ? -1 : 1;
    this.noiseTurn = 0;
    this.noiseDrive = 0;
    this.zig = 0;

    this.sensors = {};
    for (const ch of CHANNELS[species]) this.sensors[ch] = [0, 0];
    this.contrib = this.wiring.map(() => [0, 0]);
    this.motorL = 0;
    this.motorR = 0;
    this.turnCmd = 0;
    this.predVis = 0;
    this.predHeard = 0;
    this.peerFear = 0;
    this.preyVis = 0;

    this.chasing = false;
    this.lostTicks = 0;
    this.catches = 0;
    this.stuckX = x;
    this.stuckY = y;
  }

  /** Hunger is the brain's view of the energy reserve. */
  get hunger() {
    return 1 - this.energy;
  }

  get adult() {
    return this.age >= this.cfg.life.maturity;
  }

  act(world) {
    const cfg = this.cfg;
    this.age++;
    if (this.species === 'prey') this.fear = this.nextFear;

    if (this.eating > 0) {
      this.eating--;
      this.speed = 0;
      this.stamina = Math.min(1, this.stamina + cfg.stamina.recover);
      this.energy -= cfg.energy.basal;
      this.lifeEvents(world);
      return;
    }

    // Motor command -> target speed. Above 1 the animal sprints and pays in stamina.
    let m = (this.motorL + this.motorR) / 2;
    if (this.exhausted) m = Math.min(m, 1);
    // A starving prey cannot sprint at full speed: predators take the weak
    const vigour = cfg.weak ? cfg.weak.sprint + (1 - cfg.weak.sprint) * smoothstep(0, cfg.weak.below, this.energy) : 1;
    let v = m <= 1 ? cfg.cruise * m : cfg.cruise + (cfg.sprint - cfg.cruise) * vigour * (m - 1);
    if (this.species === 'predator' && this.inBush) v *= cfg.bushSlow;
    this.speed += clamp(v - this.speed, -cfg.accel * 2, cfg.accel);

    const maxTurn = cfg.maxTurn / (1 + cfg.turnSpeedPenalty * this.speed);
    this.angle = normAngle(this.angle + clamp(this.turnCmd, -maxTurn, maxTurn));

    const st = cfg.stamina;
    if (this.speed > cfg.cruise) {
      this.stamina -= (st.drain * (this.speed - cfg.cruise)) / (cfg.sprint - cfg.cruise);
    } else {
      this.stamina += st.recover;
    }
    this.stamina = clamp(this.stamina, 0, 1);
    if (this.stamina <= 0) this.exhausted = true;
    else if (this.exhausted && this.stamina >= st.resumeAt) this.exhausted = false;

    this.x += Math.cos(this.angle) * this.speed;
    this.y += Math.sin(this.angle) * this.speed;
    this.collide(world);
    this.inBush = world.terrain.inBush(this.x, this.y);

    const pace = this.speed / cfg.cruise;
    this.energy -= cfg.energy.basal * (1 + cfg.energy.run * pace * pace);
    if (this.species === 'prey') {
      // Intake is capped by bite rate, not by appetite: on thin grass even a
      // hungry prey cannot keep up, which is what makes it look for better
      // Vigilant grazing: a wary prey still eats, a panicked one does not
      const calmEnough = 1 - cfg.fearGrazeCost * this.fear;
      const slowEnough = this.speed < cfg.cruise ? 1 : 0.25;
      const appetite = smoothstep(cfg.fullAt, cfg.fullAt * 3, this.hunger);
      const want = cfg.biteMax * appetite * calmEnough * slowEnough;
      if (want > 0) this.energy += world.grass.take(this.x, this.y, want);
    }
    this.energy = Math.min(1, this.energy);
    this.lifeEvents(world);
    if (!this.alive) return;

    // Last resort, counted in world.stats.stuck: wedged with motors running
    if (this.age % 120 === 0) {
      const moved = Math.hypot(this.x - this.stuckX, this.y - this.stuckY);
      if (moved < 4 && m > 0.45) {
        this.angle = normAngle(this.angle + this.handed * (Math.PI / 2 + world.rng.next() * (Math.PI / 2)));
        world.stats.stuck++;
        world.onStuck?.(this);
      }
      this.stuckX = this.x;
      this.stuckY = this.y;
    }
  }

  /** Starvation, old age and births: all decided by the animal's own state. */
  lifeEvents(world) {
    if (this.energy <= 0) {
      this.energy = 0;
      world.die(this, 'starved');
      return;
    }
    if (this.age >= this.lifespan) {
      world.die(this, 'old');
      return;
    }
    const b = this.cfg.birth;
    if (
      this.adult &&
      this.energy >= b.at &&
      this.age - this.lastBirth >= b.every &&
      (b.calmBelow == null || this.fear < b.calmBelow) &&
      !this.chasing &&
      // Territory, known by scent: a predator breeds only with no other adult predator nearby
      !(b.territory && world.adultNear(this, b.territory))
    ) {
      this.energy -= b.cost;
      this.lastBirth = this.age;
      this.young++;
      world.birth(this, b.child);
    }
  }

  collide(world) {
    const r = this.cfg.radius;
    for (const o of world.terrain.rocks) {
      const dx = this.x - o.x;
      const dy = this.y - o.y;
      const min = o.r + r;
      const d2 = dx * dx + dy * dy;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 1;
        this.x = o.x + (dx / d) * min;
        this.y = o.y + (dy / d) * min;
        this.speed *= 0.6;
      }
    }
    const { width, height } = world;
    if (this.x < r) {
      this.x = r;
      if (Math.cos(this.angle) < 0) this.angle = normAngle(Math.PI - this.angle);
    } else if (this.x > width - r) {
      this.x = width - r;
      if (Math.cos(this.angle) > 0) this.angle = normAngle(Math.PI - this.angle);
    }
    if (this.y < r) {
      this.y = r;
      if (Math.sin(this.angle) < 0) this.angle = normAngle(-this.angle);
    } else if (this.y > height - r) {
      this.y = height - r;
      if (Math.sin(this.angle) > 0) this.angle = normAngle(-this.angle);
    }
  }
}
