import { NeuralNetwork } from '../engine/NeuralNetwork.js';
import { generateTraits, calculateTraitEffects, getTraitColor } from '../engine/Traits.js';

/**
 * Creature - AI-controlled entity that evolves
 * Now with genetic traits and predator/prey mechanics
 */
let creatureIdCounter = 0;

export class Creature {
  constructor(x, y, world, options = {}) {
    this.id = ++creatureIdCounter;
    this.x = x;
    this.y = y;
    this.world = world;

    // Genetic traits
    this.isPredator = options.isPredator ?? Math.random() < 0.2;
    this.traits = options.traits ?? generateTraits(this.isPredator);
    // Backward compat: traits from old saves lack the instinct gene
    if (typeof this.traits.instinct !== 'number' || Number.isNaN(this.traits.instinct)) {
      this.traits.instinct = 0.6;
    }

    // Calculate stats from traits
    const effects = calculateTraitEffects(this.traits);

    // Physical properties (modified by traits)
    this.radius = effects.radius;
    this.angle = Math.random() * Math.PI * 2;
    this.speed = 0;
    this.maxSpeed = effects.maxSpeed;

    // Energy and fitness
    this.energy = effects.maxEnergy * 0.8;
    this.maxEnergy = effects.maxEnergy;
    this.fitness = 0;
    this.foodEaten = 0;
    this.distanceTraveled = 0;
    this.age = 0;
    this.kills = 0;

    // Combat (for predators)
    this.attackPower = effects.attackPower;
    this.attackCooldown = 0;
    this.attackCooldownMax = effects.attackCooldown;

    // Reproduction
    this.reproCooldown = 0;

    // Obstacle avoidance: while > 0, instinct steering is suppressed so
    // a collision bounce isn't immediately overridden by the pull toward
    // a target sitting behind the rock
    this.avoidTimer = 0;
    this._lastCheckX = undefined;
    this._lastCheckY = undefined;

    // Energy costs
    this.energyCostBase = effects.energyCostBase;
    this.energyCostMove = effects.energyCostMove;

    // Visual
    this.hue = getTraitColor(this.traits, this.isPredator);
    this.isElite = false;
    this.trail = [];
    this.flashTime = 0; // For attack flash effect

    // Brain - 16 inputs now (separate predator/prey detection)
    // Inputs: 4 food sensors, 4 predator sensors, 4 prey sensors, energy, speed, sin(angle), cos(angle)
    this.brain = new NeuralNetwork(16, [20, 16], 4);
    // Outputs: thrust, turn, boost, attack

    // Sensor data
    this.sensorLength = effects.sensorLength;
    this.foodSensors = new Array(4).fill(0);
    this.predatorSensors = new Array(4).fill(0);  // NEW: Detect predators
    this.preySensors = new Array(4).fill(0);      // NEW: Detect prey
    this.nearestCreature = null;
    this.nearestPredator = null;  // NEW: Track nearest predator
    this.nearestPrey = null;      // NEW: Track nearest prey
    this.nearestFood = null;      // Nearest edible food (for instinct steering)
    this.nearestFoodDist = Infinity;
    this.nearestPredatorDist = Infinity;
  }

  /**
   * Sense the environment - detect food, predators, and prey in 4 directions
   * Single pass over foods/creatures: each entity is binned into one of the
   * 4 sector cones (front/right/back/left, 90 deg each) around the heading.
   */
  sense() {
    // Reset sensors
    this.foodSensors.fill(0);
    this.predatorSensors.fill(0);
    this.preySensors.fill(0);
    this.nearestCreature = null;
    this.nearestPredator = null;
    this.nearestPrey = null;
    this.nearestFood = null;
    this.nearestFoodDist = Infinity;
    let nearestCreatureDist = Infinity;
    let nearestPredatorDist = Infinity;
    let nearestPreyDist = Infinity;

    const sensorLen = this.sensorLength;
    const sensorLenSq = sensorLen * sensorLen;
    const TWO_PI = Math.PI * 2;
    const HALF_PI = Math.PI / 2;
    // Sector order matches sensor indices: 0=front, 1=right, 2=back, 3=left
    const closestFood = [sensorLen, sensorLen, sensorLen, sensorLen];
    const closestPredator = [sensorLen, sensorLen, sensorLen, sensorLen];
    const closestPrey = [sensorLen, sensorLen, sensorLen, sensorLen];

    const sectorOf = (dx, dy) => {
      let rel = Math.atan2(dy, dx) - this.angle;
      rel -= TWO_PI * Math.floor((rel + Math.PI) / TWO_PI); // normalize to [-PI, PI)
      return ((Math.round(rel / HALF_PI) % 4) + 4) % 4;
    };

    // Sense food (predators sense meat BUT NOT predator meat, herbivores sense plants)
    for (const food of this.world.foods) {
      if (food.consumed) continue;

      // Filter by food type AND prevent cannibalism
      if (this.isPredator && (food.type !== 'meat' || food.isPredatorMeat)) continue;
      if (!this.isPredator && food.type !== 'plant') continue;

      const dx = food.x - this.x;
      const dy = food.y - this.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > sensorLenSq) continue;

      const dist = Math.sqrt(distSq);
      if (dist < this.nearestFoodDist) {
        this.nearestFoodDist = dist;
        this.nearestFood = food;
      }
      const sector = sectorOf(dx, dy);
      if (dist < closestFood[sector]) closestFood[sector] = dist;
    }

    // Sense other creatures - SEPARATELY for predators and prey
    for (const other of this.world.creatures) {
      if (other === this || !other.isAlive()) continue;

      const dx = other.x - this.x;
      const dy = other.y - this.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > sensorLenSq) continue;

      const dist = Math.sqrt(distSq);

      // Track nearest overall creature for attack targeting
      if (dist < nearestCreatureDist) {
        nearestCreatureDist = dist;
        this.nearestCreature = other;
      }

      // Track nearest predator (for prey to avoid)
      if (other.isPredator && dist < nearestPredatorDist) {
        nearestPredatorDist = dist;
        this.nearestPredator = other;
      }

      // Track nearest prey (for predators to hunt)
      if (!other.isPredator && dist < nearestPreyDist) {
        nearestPreyDist = dist;
        this.nearestPrey = other;
      }

      const sector = sectorOf(dx, dy);
      if (other.isPredator) {
        if (dist < closestPredator[sector]) closestPredator[sector] = dist;
      } else {
        if (dist < closestPrey[sector]) closestPrey[sector] = dist;
      }
    }

    for (let i = 0; i < 4; i++) {
      this.foodSensors[i] = 1 - closestFood[i] / sensorLen;
      this.predatorSensors[i] = 1 - closestPredator[i] / sensorLen;
      this.preySensors[i] = 1 - closestPrey[i] / sensorLen;
    }

    this.nearestPredatorDist = nearestPredatorDist;
  }

  /**
   * Innate steering layer blended with the neural network output.
   * Random/untrained brains wander aimlessly; instinct pulls creatures
   * toward what they can eat and prey away from nearby predators, so
   * behavior looks purposeful from generation 1. Strength is the
   * evolvable `instinct` trait, so evolution can tune or override it.
   */
  applyInstinct() {
    const instinct = this.traits.instinct;
    if (instinct <= 0 || this.avoidTimer > 0) return;

    let target = null;
    let flee = false;

    if (this.isPredator) {
      // Chase nearest prey; otherwise head for carrion
      target = this.nearestPrey || this.nearestFood;
    } else {
      // Fleeing a close predator overrides food seeking
      if (this.nearestPredator && this.nearestPredatorDist < this.sensorLength * 0.55) {
        target = this.nearestPredator;
        flee = true;
      } else {
        target = this.nearestFood;
      }
    }

    if (!target) return;

    let desired = Math.atan2(target.y - this.y, target.x - this.x);
    if (flee) desired += Math.PI;

    let err = desired - this.angle;
    err -= Math.PI * 2 * Math.floor((err + Math.PI) / (Math.PI * 2)); // normalize to [-PI, PI)

    const maxTurn = 0.15 * instinct;
    this.angle += Math.max(-maxTurn, Math.min(maxTurn, err));

    // Gentle forward pull when roughly facing the target (or fleeing)
    if ((flee || Math.abs(err) < Math.PI / 2) && this.speed < this.maxSpeed * 0.6) {
      this.speed += 0.12 * instinct;
    }
  }

  /**
   * Think - process inputs through neural network
   */
  think() {
    const inputs = [
      ...this.foodSensors,              // 4 food sensors
      ...this.predatorSensors,          // 4 predator sensors (NEW)
      ...this.preySensors,              // 4 prey sensors (NEW)
      this.energy / this.maxEnergy,     // normalized energy
      this.speed / this.maxSpeed,       // normalized speed
      Math.sin(this.angle),             // heading sin
      Math.cos(this.angle)              // heading cos
    ];

    const outputs = this.brain.forward(inputs);
    return outputs;
  }

  /**
   * Act - apply neural network outputs
   */
  act(outputs) {
    // Output 0: forward/backward thrust (-1 to 1)
    const thrust = outputs[0] * 0.5;
    this.speed += thrust;
    this.speed = Math.max(-this.maxSpeed * 0.5, Math.min(this.maxSpeed, this.speed));

    // Output 1: turning (-1 to 1)
    const turnRate = outputs[1] * 0.15;
    this.angle += turnRate;

    // Keep angle bounded - an unbounded angle degrades float precision
    // and used to make angle-normalization loops in sense() spin for
    // hundreds of iterations late in a generation (visible as a freeze)
    if (this.angle > Math.PI || this.angle < -Math.PI) {
      this.angle -= Math.PI * 2 * Math.round(this.angle / (Math.PI * 2));
    }

    // Output 2: boost (0 to 1) - uses more energy
    if (outputs[2] > 0.5) {
      this.speed *= 1.3;
      this.energy -= 0.3 * this.traits.metabolism;
    }

    // Output 3: attack (only for predators)
    // OR auto-attack when very close to prey (makes hunting more visible)
    if (this.isPredator && this.attackCooldown <= 0) {
      const shouldAttack = outputs[3] > 0.5;
      const nearPrey = this.nearestCreature &&
        !this.nearestCreature.isPredator &&
        this.nearestCreature.isAlive();

      if (nearPrey) {
        const dx = this.nearestCreature.x - this.x;
        const dy = this.nearestCreature.y - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const closeEnough = dist < this.radius + this.nearestCreature.radius + 20;

        // Auto-attack if close, or attack if neural network wants to
        if (closeEnough || shouldAttack) {
          this.tryAttack();
        }
      }
    }

    // Apply friction
    this.speed *= 0.98;
  }

  /**
   * Try to attack nearest creature (predators only)
   * Called when neural network signals attack OR automatically when very close
   */
  tryAttack() {
    if (!this.nearestCreature || this.nearestCreature.isPredator) return;

    const prey = this.nearestCreature;
    const dx = prey.x - this.x;
    const dy = prey.y - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    // Attack range based on size
    const attackRange = this.radius + prey.radius + 15;

    if (dist < attackRange) {
      // Successful attack!
      const damage = this.attackPower;
      prey.energy -= damage;

      // Attacking has an energy cost - keeps auto-attack from being free
      this.energy -= 1.5;

      this.attackCooldown = this.attackCooldownMax;
      this.flashTime = 15;

      // If prey dies, gain energy and fitness
      if (prey.energy <= 0) {
        // Enhanced energy gain: 80% of prey's max energy (was 60%)
        this.energy = Math.min(this.maxEnergy, this.energy + prey.maxEnergy * 0.8);

        // Enhanced fitness rewards for successful hunting
        // Base kill bonus: 150 (was 80)
        // Prey fitness bonus: 50% (was 30%)
        // Per-kill bonus: 20 for each successful kill
        this.fitness += 150 + prey.fitness * 0.5 + (this.kills * 20);
        this.kills++;

        // Log the kill
        if (this.world.evolutionLog) {
          this.world.evolutionLog.logKill(this, prey);
          this.world.evolutionLog.logDeath(prey, 'hunted');
        }

        // Spawn meat where prey died (track if it's from predator AND if from hunt)
        this.world.spawnMeat(prey.x, prey.y, prey.isPredator, true); // fromHunt = true
      }
    }
  }

  /**
   * Update creature state
   */
  update() {
    this.age++;
    if (this.attackCooldown > 0) this.attackCooldown--;
    if (this.flashTime > 0) this.flashTime--;
    if (this.reproCooldown > 0) this.reproCooldown--;

    // Sense, think, act
    this.sense();
    const outputs = this.think();
    this.act(outputs);
    this.applyInstinct();

    // Store trail
    if (this.age % 3 === 0) {
      this.trail.push({ x: this.x, y: this.y });
      if (this.trail.length > 20) this.trail.shift();
    }

    // Move
    const prevX = this.x;
    const prevY = this.y;

    this.x += Math.cos(this.angle) * this.speed;
    this.y += Math.sin(this.angle) * this.speed;

    // Check obstacle collisions - push out away from the rock's center.
    // Rocks overlap into concave pockets; a plain position rollback plus
    // instinct pulling back toward a target behind the rock used to trap
    // creatures in those pockets indefinitely.
    for (const obstacle of this.world.obstacles) {
      if (obstacle.contains(this.x, this.y)) {
        const cx = obstacle.x + obstacle.width / 2;
        const cy = obstacle.y + obstacle.height / 2;
        let ox = this.x - cx;
        let oy = this.y - cy;
        const od = Math.sqrt(ox * ox + oy * oy) || 1;
        ox /= od;
        oy /= od;

        // Place just outside the rock edge and head outward
        const clearDist = obstacle.radius + 3;
        this.x = cx + ox * clearDist;
        this.y = cy + oy * clearDist;
        this.angle = Math.atan2(oy, ox) + (Math.random() - 0.5) * 0.8;
        this.speed = Math.max(0.5, this.speed * 0.5);

        // Give the bounce time to work before instinct takes over again
        this.avoidTimer = 25;
        break;
      }
    }

    if (this.avoidTimer > 0) this.avoidTimer--;

    // Stuck detector: if the creature barely moved over the last 120
    // ticks (e.g. wedged between overlapping rocks), hop it free
    if (this.age % 120 === 0) {
      if (this._lastCheckX !== undefined) {
        const sdx = this.x - this._lastCheckX;
        const sdy = this.y - this._lastCheckY;
        if (sdx * sdx + sdy * sdy < 100) {
          this.unstick();
        }
      }
      this._lastCheckX = this.x;
      this._lastCheckY = this.y;
    }

    // Track distance
    const dx = this.x - prevX;
    const dy = this.y - prevY;
    this.distanceTraveled += Math.sqrt(dx * dx + dy * dy);

    // Wrap around world edges (modulo handles positions far outside
    // the bounds, e.g. after the world shrinks on window resize)
    const w = this.world.width;
    const h = this.world.height;
    if (this.x < 0 || this.x > w) this.x = ((this.x % w) + w) % w;
    if (this.y < 0 || this.y > h) this.y = ((this.y % h) + h) % h;

    // Energy cost for living and moving
    this.energy -= this.energyCostBase + Math.abs(this.speed) * this.energyCostMove;

    // Check for food collision
    for (const food of this.world.foods) {
      if (food.consumed) continue;

      // Filter by food type AND prevent cannibalism
      if (this.isPredator && food.type !== 'meat') continue;
      if (this.isPredator && food.isPredatorMeat) continue; // Can't eat predator meat
      if (!this.isPredator && food.type !== 'plant') continue;

      const dx = food.x - this.x;
      const dy = food.y - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < this.radius + food.radius) {
        this.energy = Math.min(this.maxEnergy, this.energy + food.energy);
        this.foodEaten++;
        this.fitness += food.energy;
        food.consumed = true;
      }
    }

    // Bonus fitness for surviving
    this.fitness += 0.01;
  }

  /**
   * Hop to a nearby free spot when wedged between obstacles
   */
  unstick() {
    for (let attempt = 0; attempt < 10; attempt++) {
      const dist = 40 + Math.random() * 60;
      const dir = Math.random() * Math.PI * 2;
      const w = this.world.width;
      const h = this.world.height;
      const nx = ((this.x + Math.cos(dir) * dist) % w + w) % w;
      const ny = ((this.y + Math.sin(dir) * dist) % h + h) % h;
      let blocked = false;
      for (const o of this.world.obstacles) {
        if (o.contains(nx, ny)) { blocked = true; break; }
      }
      if (!blocked) {
        this.x = nx;
        this.y = ny;
        this.angle = dir;
        this.avoidTimer = 15;
        return;
      }
    }
  }

  /**
   * Check if creature is alive
   */
  isAlive() {
    return this.energy > 0;
  }

  /**
   * Draw the creature
   */
  draw(ctx, time) {
    const pulse = 1 + Math.sin(time * 0.005) * 0.1;
    const sizeMod = this.traits.size;

    // Draw trail
    if (this.trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(this.trail[0].x, this.trail[0].y);
      for (let i = 1; i < this.trail.length; i++) {
        ctx.lineTo(this.trail[i].x, this.trail[i].y);
      }
      ctx.strokeStyle = `hsla(${this.hue}, 70%, 50%, 0.3)`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Flash effect when attacking
    const flashMod = this.flashTime > 0 ? 1.5 : 1;
    const flashAlpha = this.flashTime > 0 ? 0.8 : 0.6;

    // Glow effect
    const glowRadius = this.radius * 2.5 * pulse * flashMod;
    const gradient = ctx.createRadialGradient(
      this.x, this.y, 0,
      this.x, this.y, glowRadius
    );

    const alpha = this.energy / this.maxEnergy;
    gradient.addColorStop(0, `hsla(${this.hue}, 80%, 60%, ${alpha * flashAlpha})`);
    gradient.addColorStop(0.5, `hsla(${this.hue}, 70%, 50%, ${alpha * 0.2})`);
    gradient.addColorStop(1, `hsla(${this.hue}, 60%, 40%, 0)`);

    ctx.beginPath();
    ctx.arc(this.x, this.y, glowRadius, 0, Math.PI * 2);
    ctx.fillStyle = gradient;
    ctx.fill();

    // Body
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.radius * pulse, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${this.hue}, 70%, 50%)`;
    ctx.fill();

    // Predator indicator (spikes/teeth)
    if (this.isPredator) {
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);

      // Draw spikes
      for (let i = 0; i < 4; i++) {
        const spikeAngle = (i / 4) * Math.PI * 2;
        const spikeX = Math.cos(spikeAngle) * this.radius * 1.2;
        const spikeY = Math.sin(spikeAngle) * this.radius * 1.2;
        ctx.beginPath();
        ctx.arc(spikeX, spikeY, 3 * sizeMod, 0, Math.PI * 2);
        ctx.fillStyle = `hsl(${this.hue}, 90%, 40%)`;
        ctx.fill();
      }
      ctx.restore();
    }

    // Elite crown indicator
    if (this.isElite) {
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius * pulse + 4, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffd700';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Direction indicator (eye/nose)
    const eyeX = this.x + Math.cos(this.angle) * this.radius * 0.7;
    const eyeY = this.y + Math.sin(this.angle) * this.radius * 0.7;
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, 4 * sizeMod, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();

    // Pupil for predators
    if (this.isPredator) {
      ctx.beginPath();
      ctx.arc(eyeX, eyeY, 2 * sizeMod, 0, Math.PI * 2);
      ctx.fillStyle = '#000';
      ctx.fill();
    }

    // Energy bar
    const barWidth = this.radius * 2;
    const barHeight = 3;
    const barY = this.y - this.radius - 8;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(this.x - barWidth / 2, barY, barWidth, barHeight);

    ctx.fillStyle = this.energy > 30 ? (this.isPredator ? '#ef4444' : '#4ade80') : '#fbbf24';
    ctx.fillRect(this.x - barWidth / 2, barY, barWidth * (this.energy / this.maxEnergy), barHeight);
  }

  /**
   * Draw sensor rays (debug)
   */
  drawSensors(ctx) {
    const directions = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    const foodColors = ['#4ade80', '#4ade80', '#4ade80', '#4ade80'];
    const predatorColors = ['#ef4444', '#ef4444', '#ef4444', '#ef4444'];  // Red for predators
    const preyColors = ['#06b6d4', '#06b6d4', '#06b6d4', '#06b6d4'];      // Cyan for prey

    for (let i = 0; i < 4; i++) {
      const sensorAngle = this.angle + directions[i];

      // Food sensors
      const foodEndX = this.x + Math.cos(sensorAngle) * this.sensorLength * this.foodSensors[i];
      const foodEndY = this.y + Math.sin(sensorAngle) * this.sensorLength * this.foodSensors[i];
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(foodEndX, foodEndY);
      ctx.strokeStyle = foodColors[i];
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.5;
      ctx.stroke();

      // Predator sensors
      const predatorEndX = this.x + Math.cos(sensorAngle) * this.sensorLength * this.predatorSensors[i];
      const predatorEndY = this.y + Math.sin(sensorAngle) * this.sensorLength * this.predatorSensors[i];
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(predatorEndX, predatorEndY);
      ctx.strokeStyle = predatorColors[i];
      ctx.lineWidth = 2;
      ctx.stroke();

      // Prey sensors
      const preyEndX = this.x + Math.cos(sensorAngle) * this.sensorLength * this.preySensors[i];
      const preyEndY = this.y + Math.sin(sensorAngle) * this.sensorLength * this.preySensors[i];
      ctx.beginPath();
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(preyEndX, preyEndY);
      ctx.strokeStyle = preyColors[i];
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.globalAlpha = 1;
    }
  }

  /**
   * Serialize creature to JSON object
   */
  toJSON() {
    return {
      id: this.id,
      x: this.x,
      y: this.y,
      isPredator: this.isPredator,
      traits: this.traits,
      stats: {
        fitness: this.fitness,
        energy: this.energy,
        age: this.age,
        kills: this.kills,
        foodEaten: this.foodEaten,
        distanceTraveled: this.distanceTraveled
      },
      brain: this.brain.toJSON()
    };
  }

  /**
   * Deserialize creature from JSON object
   */
  static fromJSON(data, world) {
    const creature = new Creature(data.x, data.y, world, {
      isPredator: data.isPredator,
      traits: data.traits
    });

    // Restore stats
    creature.id = data.id;
    creature.fitness = data.stats.fitness;
    creature.energy = data.stats.energy;
    creature.age = data.stats.age;
    creature.kills = data.stats.kills;
    creature.foodEaten = data.stats.foodEaten;
    creature.distanceTraveled = data.stats.distanceTraveled;

    // Restore brain
    creature.brain = NeuralNetwork.fromJSON(data.brain);

    // Ensure ID counter doesn't conflict
    if (data.id > creatureIdCounter) {
      creatureIdCounter = data.id;
    }

    return creature;
  }
}
