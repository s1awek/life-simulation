import { Creature } from './Creature.js';
import { Food } from './Food.js';
import { Obstacle } from './Obstacle.js';
import { GeneticAlgorithm } from '../engine/GeneticAlgorithm.js';
import { EvolutionLog } from '../engine/EvolutionLog.js';
import { mutateTraits } from '../engine/Traits.js';

/**
 * World - The simulation environment
 * Now with predator/prey ecosystem and evolution logging
 */
export class World {
  constructor(width, height, options = {}) {
    this.width = width;
    this.height = height;

    // Simulation settings
    this.populationSize = options.populationSize || 40;
    this.foodCount = options.foodCount || 60;
    this.meatCount = options.meatCount || 5;
    this.obstacleCount = options.obstacleCount || 15;
    this.generationLength = options.generationLength || 1000;
    this.predatorRatio = options.predatorRatio || 0.2;

    // State
    this.creatures = [];
    this.foods = [];
    this.obstacles = [];
    this.generation = 1;
    this.tick = 0;
    this.isPaused = false;
    this.speed = 1;

    // Ecosystem collapse detection: when the population degenerates to a
    // couple of lone survivors (or herbivores go extinct entirely), the
    // generation used to drag on for thousands of ticks with a visually
    // dead screen. After a short grace period we end the generation early.
    this.collapseGraceTicks = options.collapseGraceTicks || 450;
    this.collapseTimer = 0;

    // Continuous, scarcity-driven reproduction: well-fed creatures breed
    // mid-generation, and the odds scale up when their species is below
    // its target share - the ecosystem self-corrects instead of dying out
    this.reproduction = {
      enabled: options.reproductionEnabled ?? true,
      baseChance: options.reproductionChance ?? 0.0025, // per tick per eligible creature
      maxPopulation: Math.round(this.populationSize * 1.4),
      minAge: 250,
      energyThreshold: 0.55,   // fraction of maxEnergy required to breed
      energyCost: 0.25,        // fraction of parent's maxEnergy spent
      cooldown: 450
    };

    // Dead creatures move here so live loops stay fast; the pool still
    // feeds the genetic algorithm at generation end
    this.genePool = [];

    // Best-ever brains per species, used to respawn a species that is
    // about to go extinct (rescue immigration)
    this.hallOfFame = { predator: [], herbivore: [] };
    this.rescueCooldown = 0;
    this.rescueFloor = { predator: 5, herbivore: 10 };

    // Statistics
    this.stats = {
      generation: 1,
      tick: 0,
      alive: 0,
      predators: 0,
      herbivores: 0,
      avgFitness: 0,
      maxFitness: 0,
      avgEnergy: 0,
      foodEaten: 0,
      kills: 0,
      history: []
    };

    // Evolution log
    this.evolutionLog = new EvolutionLog(150);

    // Records tracking (best ever)
    this.records = {
      maxFitness: 0,
      maxFitnessGen: 0,
      bestAvgFitness: 0,
      bestAvgFitnessGen: 0,
      mostKills: 0,
      mostKillsGen: 0,
      longestSurvival: 0
    };

    // Previous generation stats for trends
    this.prevStats = {
      avgFitness: 0,
      maxFitness: 0,
      predators: 0,
      herbivores: 0
    };

    // Ecosystem balancing parameters
    this.balancing = {
      dynamicFoodEnabled: options.dynamicFoodEnabled ?? true,
      foodScalingFactor: options.foodScalingFactor ?? 0.8,
      overpopulationThreshold: options.overpopulationThreshold ?? 0.7,
      herbivorePenalty: options.herbivorePenalty ?? 0.15,
      predatorPenalty: options.predatorPenalty ?? 0.10,
      predatorThreshold: options.predatorThreshold ?? 0.5
    };

    // Genetic algorithm
    this.ga = new GeneticAlgorithm({
      mutationRate: 0.1,
      mutationStrength: 0.3,
      elitismRate: 0.1,
      tournamentSize: 5,
      traitMutationRate: 0.15,
      traitMutationStrength: 0.2
    });

    // Initialize
    this.init();
  }

  init() {
    // Obstacles first so creature/food spawning can avoid them
    this.spawnObstacles();
    this.spawnCreatures();
    this.spawnFood();
  }

  /**
   * Random position outside all obstacles (best effort)
   */
  randomFreePosition() {
    for (let i = 0; i < 20; i++) {
      const x = Math.random() * this.width;
      const y = Math.random() * this.height;
      let blocked = false;
      for (const o of this.obstacles) {
        if (o.contains(x, y)) { blocked = true; break; }
      }
      if (!blocked) return { x, y };
    }
    return { x: Math.random() * this.width, y: Math.random() * this.height };
  }

  spawnCreatures() {
    this.creatures = [];
    const predatorCount = Math.floor(this.populationSize * this.predatorRatio);

    for (let i = 0; i < this.populationSize; i++) {
      const { x, y } = this.randomFreePosition();
      const isPredator = i < predatorCount;
      this.creatures.push(new Creature(x, y, this, { isPredator }));
    }
  }

  /**
   * Calculate dynamic food count based on population ratios
   * When herbivores overpopulate, reduce plant availability
   */
  calculateFoodCount() {
    if (!this.balancing.dynamicFoodEnabled) {
      return this.foodCount;
    }

    const alive = this.creatures.filter(c => c.isAlive());
    if (alive.length === 0) return this.foodCount;

    const herbivores = alive.filter(c => !c.isPredator).length;
    const herbivoreRatio = herbivores / alive.length;

    // Scale down food when herbivores dominate
    // Formula: baseFoodCount * (1.5 - herbivoreRatio * scalingFactor)
    // At 70% herbivores: foodCount * (1.5 - 0.7 * 0.8) = foodCount * 0.94
    // At 90% herbivores: foodCount * (1.5 - 0.9 * 0.8) = foodCount * 0.78
    const scalingFactor = this.balancing.foodScalingFactor;
    const adjustedCount = Math.floor(
      this.foodCount * (1.5 - herbivoreRatio * scalingFactor)
    );

    // Ensure minimum food availability
    return Math.max(Math.floor(this.foodCount * 0.6), adjustedCount);
  }

  spawnFood() {
    this.foods = [];

    // Spawn plants (with dynamic count based on herbivore population)
    const dynamicFoodCount = this.calculateFoodCount();
    for (let i = 0; i < dynamicFoodCount; i++) {
      this.addRandomFood('plant');
    }

    // Spawn some initial meat
    for (let i = 0; i < this.meatCount; i++) {
      this.addRandomFood('meat');
    }
  }

  addRandomFood(type = 'plant') {
    // Never spawn food inside a rock - instinct-driven herbivores would
    // grind against the obstacle trying to reach it forever
    const { x, y } = this.randomFreePosition();
    const energy = type === 'meat'
      ? 20 + Math.random() * 25
      : 5 + Math.random() * 15;
    this.foods.push(new Food(x, y, energy, type));
  }

  /**
   * Spawn meat at specific location (when prey dies)
   * @param {boolean} fromPredator - If true, meat is from predator (toxic to other predators)
   * @param {boolean} fromHunt - If true, meat is from successful hunt (lasts longer)
   */
  spawnMeat(x, y, fromPredator = false, fromHunt = false) {
    const energy = 25 + Math.random() * 20;
    this.foods.push(new Food(x, y, energy, 'meat', fromPredator, fromHunt));
  }

  /**
   * Spawn obstacles on the map
   */
  spawnObstacles() {
    console.log('🪨 Spawning obstacles... obstacleCount =', this.obstacleCount);

    // Create clusters of rocks
    const clusterCount = Math.floor(this.obstacleCount / 3);
    console.log('Creating', clusterCount, 'clusters');

    for (let c = 0; c < clusterCount; c++) {
      const clusterX = Math.random() * this.width;
      const clusterY = Math.random() * this.height;
      const rocksInCluster = 5 + Math.floor(Math.random() * 4);

      for (let i = 0; i < rocksInCluster; i++) {
        const offsetX = (Math.random() - 0.5) * 150;
        const offsetY = (Math.random() - 0.5) * 150;
        const x = Math.max(50, Math.min(this.width - 50, clusterX + offsetX));
        const y = Math.max(50, Math.min(this.height - 50, clusterY + offsetY));
        const size = 50 + Math.random() * 70;

        this.obstacles.push(new Obstacle(x, y, size, size, 'rock'));
      }
    }

    console.log('✅ Spawned', this.obstacles.length, 'obstacles');
  }

  /**
   * Main update loop
   */
  update() {
    if (this.isPaused) return;

    for (let s = 0; s < this.speed; s++) {
      this.tick++;

      // Update all foods (age meat)
      for (const food of this.foods) {
        food.update();
      }

      // Update all creatures
      for (const creature of this.creatures) {
        if (creature.isAlive()) {
          creature.update();
        }
      }

      // Log deaths, spawn carrion, move corpses to the gene pool
      this.handleDeaths();

      // Scarcity-driven breeding and near-extinction rescue
      this.handleReproduction();
      this.handleRescue();

      // Check for generation end (early exit from speed loop)
      // After handleDeaths, this.creatures contains only living creatures
      const alive = this.creatures.length;
      const herbivoresAlive = this.creatures.reduce((n, c) => n + (c.isPredator ? 0 : 1), 0);

      // Ecosystem collapse: almost nobody left, or herbivores extinct
      // (predator-only world has no food chain and just starves slowly)
      const collapsed = alive > 0 && (alive <= 3 || herbivoresAlive === 0);
      this.collapseTimer = collapsed ? this.collapseTimer + 1 : 0;

      if (this.tick >= this.generationLength || alive === 0 || this.collapseTimer >= this.collapseGraceTicks) {
        this.nextGeneration();
        break; // Exit speed loop after generation change
      }
    }

    // Respawn eaten food (with dynamic count for plants) - once per frame
    // Plants trickle back continuously; the old 30%-deficit threshold
    // created long famine windows that crashed the herbivore population.
    const consumedMeat = this.foods.reduce((n, f) => n + (f.consumed && f.type === 'meat' ? 1 : 0), 0);
    const hasConsumed = this.foods.some(f => f.consumed);
    if (hasConsumed) {
      this.foods = this.foods.filter(f => !f.consumed);
    }

    const dynamicFoodCount = this.calculateFoodCount();
    const plantCount = this.foods.reduce((n, f) => n + (f.type === 'plant' ? 1 : 0), 0);
    const plantsToSpawn = Math.min(3, dynamicFoodCount - plantCount);
    for (let i = 0; i < plantsToSpawn; i++) {
      this.addRandomFood('plant');
    }

    // Meat respawns more sparingly
    for (let i = 0; i < Math.floor(consumedMeat * 0.3); i++) {
      this.addRandomFood('meat');
    }

    this.updateStats();
  }

  /**
   * Log deaths, spawn carrion and move corpses out of the live array
   * into the gene pool (still used by the GA at generation end)
   */
  handleDeaths() {
    let anyDead = false;

    for (const creature of this.creatures) {
      if (creature.isAlive()) continue;
      anyDead = true;

      if (!creature._deathLogged) {
        creature._deathLogged = true;
        // Only log if not already logged (kill logs death separately)
        const recentKillLog = this.evolutionLog.entries.find(
          e => e.type === 'death' && e.creatureId === creature.id
        );
        if (!recentKillLog) {
          this.evolutionLog.logDeath(creature, 'starvation');
          // Spawn meat when creature starves (spoils faster)
          this.spawnMeat(creature.x, creature.y, creature.isPredator, false);
        }
      }

      this.addToHallOfFame(creature);
      this.genePool.push(creature);
    }

    if (anyDead) {
      this.creatures = this.creatures.filter(c => c.isAlive());
      // Keep the pool bounded (drop oldest corpses first)
      if (this.genePool.length > 400) {
        this.genePool.splice(0, this.genePool.length - 400);
      }
    }
  }

  /**
   * Remember the best brains per species for rescue respawns
   */
  addToHallOfFame(creature) {
    const list = this.hallOfFame[creature.isPredator ? 'predator' : 'herbivore'];
    if (list.length >= 8 && creature.fitness <= list[list.length - 1].fitness) return;

    list.push({
      fitness: creature.fitness,
      traits: { ...creature.traits },
      weights: creature.brain.getWeights().slice()
    });
    list.sort((a, b) => b.fitness - a.fitness);
    if (list.length > 8) list.length = 8;
  }

  /**
   * Continuous reproduction: well-fed, mature creatures can breed
   * mid-generation. The chance scales with species scarcity, so a
   * struggling species bounces back and a dominant one slows down.
   */
  handleReproduction() {
    if (!this.reproduction.enabled) return;
    const alive = this.creatures; // handleDeaths pruned the dead
    if (alive.length === 0 || alive.length >= this.reproduction.maxPopulation) return;

    let predators = 0;
    for (const c of alive) if (c.isPredator) predators++;
    const herbivores = alive.length - predators;

    const targetPredators = Math.max(2, this.populationSize * this.predatorRatio);
    const targetHerbivores = Math.max(4, this.populationSize - targetPredators);

    // Extra boost when the whole board is emptying out
    const totalBoost = alive.length < this.populationSize * 0.6 ? 2 : 1;

    const newborns = [];
    for (const c of alive) {
      if (
        c.reproCooldown > 0 ||
        c.age < this.reproduction.minAge ||
        c.energy < c.maxEnergy * this.reproduction.energyThreshold
      ) continue;

      const target = c.isPredator ? targetPredators : targetHerbivores;
      const current = c.isPredator ? predators : herbivores;
      // Below target -> up to 6x breeding odds; above target -> down to 0.25x
      const scarcity = Math.min(6, Math.max(0.25, target / Math.max(1, current)));

      if (Math.random() < this.reproduction.baseChance * scarcity * totalBoost) {
        newborns.push(this.spawnOffspring(c));
        if (alive.length + newborns.length >= this.reproduction.maxPopulation) break;
      }
    }

    for (const baby of newborns) this.creatures.push(baby);
  }

  /**
   * Create a mutated child next to its parent
   */
  spawnOffspring(parent) {
    const traits = mutateTraits(
      { ...parent.traits },
      this.ga.traitMutationRate,
      this.ga.traitMutationStrength
    );

    const x = ((parent.x + (Math.random() - 0.5) * 80) % this.width + this.width) % this.width;
    const y = ((parent.y + (Math.random() - 0.5) * 80) % this.height + this.height) % this.height;

    const child = new Creature(x, y, this, { isPredator: parent.isPredator, traits });
    const weights = parent.brain.getWeights();
    this.ga.mutate(weights);
    child.brain.setWeights(weights);
    child.energy = child.maxEnergy * 0.5;

    parent.energy -= parent.maxEnergy * this.reproduction.energyCost;
    parent.reproCooldown = this.reproduction.cooldown;
    parent.fitness += 25; // reproduction is evolutionary success

    this.evolutionLog.logBirth(child, parent, parent, this.generation);
    return child;
  }

  /**
   * Rescue immigration: when a species is about to go extinct, respawn
   * an individual seeded from that species' hall of fame. Guarantees the
   * board never fully empties out.
   */
  handleRescue() {
    if (this.rescueCooldown > 0) {
      this.rescueCooldown--;
      return;
    }

    let predators = 0;
    for (const c of this.creatures) if (c.isPredator) predators++;
    const herbivores = this.creatures.length - predators;

    let species = null;
    if (herbivores < this.rescueFloor.herbivore) species = 'herbivore';
    else if (predators < this.rescueFloor.predator) species = 'predator';
    if (!species) return;

    const isPredator = species === 'predator';
    const hof = this.hallOfFame[species];
    const seed = hof.length ? hof[Math.floor(Math.random() * hof.length)] : null;

    const { x, y } = this.randomFreePosition();
    const options = { isPredator };
    if (seed) {
      options.traits = mutateTraits(
        { ...seed.traits },
        this.ga.traitMutationRate * 1.5,
        this.ga.traitMutationStrength * 1.5
      );
    }

    const immigrant = new Creature(x, y, this, options);
    if (seed) {
      const weights = seed.weights.slice();
      this.ga.mutateAdaptive(weights, 1.5);
      immigrant.brain.setWeights(weights);
    }
    immigrant.energy = immigrant.maxEnergy * 0.8;
    this.creatures.push(immigrant);

    this.rescueCooldown = 90; // ~1.5s between rescues at 60fps
  }

  /**
   * Apply fitness penalties for overpopulated species
   * Encourages ecosystem balance by penalizing monocultures
   */
  applyPopulationPenalties(population) {
    const alive = this.creatures;
    if (alive.length === 0) return;

    const predators = alive.filter(c => c.isPredator).length;
    const herbivores = alive.filter(c => !c.isPredator).length;
    const predatorRatio = predators / alive.length;
    const herbivoreRatio = herbivores / alive.length;

    // Apply penalties to overpopulated species
    for (const creature of population) {
      if (!creature.isPredator && herbivoreRatio > this.balancing.overpopulationThreshold) {
        // Herbivores are overpopulated
        creature.fitness *= (1 - this.balancing.herbivorePenalty);
      } else if (creature.isPredator && predatorRatio > this.balancing.predatorThreshold) {
        // Predators are overpopulated
        creature.fitness *= (1 - this.balancing.predatorPenalty);
      }
    }
  }

  /**
   * Generation rollover. Normally SOFT: living creatures stay where they
   * are (no visual reset) and the genetic algorithm only breeds enough
   * newcomers to top the population back up. A full board wipe + respawn
   * happens only on total extinction.
   */
  nextGeneration() {
    // Calculate final fitness for surviving creatures
    for (const c of this.creatures) {
      if (c.isAlive()) {
        c.fitness += c.energy;
        this.addToHallOfFame(c);
      }
    }

    // The GA selects from everyone who lived this generation:
    // survivors plus the corpses collected in the gene pool
    const pool = [...this.creatures, ...this.genePool];

    // Apply overpopulation penalties before selection
    this.applyPopulationPenalties(pool);

    // Get stats and log generation
    const gaStats = this.ga.getStats(pool);

    this.evolutionLog.logGeneration(this.generation, {
      avgFitness: gaStats.avg,
      maxFitness: gaStats.max,
      predatorCount: gaStats.predatorCount,
      preyCount: gaStats.preyCount,
      killCount: gaStats.totalKills,
      totalDeaths: this.genePool.length
    });

    // Record history
    this.stats.history.push({
      generation: this.generation,
      avgFitness: gaStats.avg,
      maxFitness: gaStats.max,
      minFitness: gaStats.min,
      predators: gaStats.predatorCount,
      herbivores: gaStats.preyCount
    });

    // Keep only last 50 generations in history
    if (this.stats.history.length > 50) {
      this.stats.history.shift();
    }

    // Update records
    if (gaStats.max > this.records.maxFitness) {
      this.records.maxFitness = gaStats.max;
      this.records.maxFitnessGen = this.generation;
    }
    if (gaStats.avg > this.records.bestAvgFitness) {
      this.records.bestAvgFitness = gaStats.avg;
      this.records.bestAvgFitnessGen = this.generation;
    }
    if (gaStats.totalKills > this.records.mostKills) {
      this.records.mostKills = gaStats.totalKills;
      this.records.mostKillsGen = this.generation;
    }

    // Save previous stats for trends
    this.prevStats = {
      avgFitness: this.stats.avgFitness,
      maxFitness: this.stats.maxFitness,
      predators: this.stats.predators,
      herbivores: this.stats.herbivores
    };

    // Evolve population with trait inheritance
    const createCreature = (options = {}) => {
      const { x, y } = this.randomFreePosition();
      return new Creature(x, y, this, options);
    };

    if (this.creatures.length === 0) {
      // Total extinction - emergency full respawn from the gene pool
      if (pool.length > 0) {
        this.creatures = this.ga.evolve(pool, createCreature, this.evolutionLog, this.populationSize);
      } else {
        this.spawnCreatures();
      }
      this.spawnFood();
    } else {
      // Soft rollover: survivors keep their positions and energy; the GA
      // breeds newcomers (elites + crossover children of this generation's
      // pool) to fill the population back up to target
      const deficit = this.populationSize - this.creatures.length;
      if (deficit > 0) {
        const newcomers = this.ga.evolve(pool, createCreature, this.evolutionLog, deficit);
        for (const c of newcomers) this.creatures.push(c);
      }
      // Decay survivor fitness so selection favors recent performance
      // instead of letting long-lived veterans dominate breeding forever
      for (const c of this.creatures) {
        c.fitness *= 0.5;
      }
    }

    this.genePool = [];
    this.generation++;
    this.tick = 0;
    this.collapseTimer = 0;
  }

  updateStats() {
    const alive = this.creatures; // dead creatures live in genePool
    const predators = alive.filter(c => c.isPredator);
    const herbivores = alive.filter(c => !c.isPredator);
    const generationPool = [...alive, ...this.genePool];
    const totalFitness = generationPool.reduce((sum, c) => sum + c.fitness, 0);
    const totalEnergy = alive.reduce((sum, c) => sum + c.energy, 0);
    const totalFood = generationPool.reduce((sum, c) => sum + c.foodEaten, 0);
    const totalKills = generationPool.reduce((sum, c) => sum + c.kills, 0);

    this.stats = {
      ...this.stats,
      generation: this.generation,
      tick: this.tick,
      alive: alive.length,
      predators: predators.length,
      herbivores: herbivores.length,
      avgFitness: generationPool.length > 0 ? totalFitness / generationPool.length : 0,
      maxFitness: generationPool.length > 0 ? Math.max(...generationPool.map(c => c.fitness)) : 0,
      avgEnergy: alive.length > 0 ? totalEnergy / alive.length : 0,
      foodEaten: totalFood,
      kills: totalKills
    };
  }

  /**
   * Resize world
   */
  resize(width, height) {
    this.width = width;
    this.height = height;

    // Re-wrap entities that ended up outside the new bounds - otherwise
    // food stranded beyond the edge becomes permanently unreachable
    for (const c of this.creatures) {
      c.x = ((c.x % width) + width) % width;
      c.y = ((c.y % height) + height) % height;
    }
    for (const f of this.foods) {
      f.x = ((f.x % width) + width) % width;
      f.y = ((f.y % height) + height) % height;
    }
  }

  /**
   * Toggle pause
   */
  togglePause() {
    this.isPaused = !this.isPaused;
    return this.isPaused;
  }

  /**
   * Set simulation speed
   */
  setSpeed(speed) {
    this.speed = Math.max(1, Math.min(10, speed));
  }

  /**
   * Export world state to JSON object
   */
  exportState() {
    return {
      version: '1.0',
      timestamp: Date.now(),
      width: this.width,
      height: this.height,
      settings: {
        populationSize: this.populationSize,
        foodCount: this.foodCount,
        meatCount: this.meatCount,
        obstacleCount: this.obstacleCount,
        generationLength: this.generationLength,
        predatorRatio: this.predatorRatio,
        balancing: this.balancing
      },
      stats: {
        generation: this.generation,
        tick: this.tick,
        history: this.stats.history,
        records: this.records,
        prevStats: this.prevStats
      },
      evolutionLog: {
        entries: this.evolutionLog.entries.slice(0, 500) // Limit size
      },
      creatures: this.creatures.filter(c => c.isAlive()).map(c => c.toJSON()),
      obstacles: this.obstacles.map(o => ({
        x: o.x, y: o.y, width: o.width, height: o.height, type: o.type
      }))
    };
  }

  /**
   * Import world state from JSON object
   */
  importState(data) {
    // 1. Restore settings
    this.populationSize = data.settings.populationSize;
    this.foodCount = data.settings.foodCount;
    this.meatCount = data.settings.meatCount;
    this.obstacleCount = data.settings.obstacleCount;
    this.generationLength = data.settings.generationLength;
    this.predatorRatio = data.settings.predatorRatio;
    this.balancing = data.settings.balancing;

    // 2. Restore stats
    this.generation = data.stats.generation;
    this.tick = data.stats.tick;
    this.stats.history = data.stats.history;
    this.records = data.stats.records;
    this.prevStats = data.stats.prevStats;

    // 3. Restore evolutionary history
    // We recreate the log with a fresh instance but restore entries
    this.evolutionLog = new EvolutionLog(150);
    this.evolutionLog.entries = data.evolutionLog.entries;

    // 4. Restore obstacles
    this.obstacles = data.obstacles.map(o => new Obstacle(o.x, o.y, o.width, o.height, o.type));

    // 5. Restore creatures
    this.creatures = data.creatures.map(cData => Creature.fromJSON(cData, this));
    this.genePool = [];
    this.collapseTimer = 0;

    // 6. Respawn food to match current settings (fresh food for new session)
    this.spawnFood();

    // 7. Update derived stats
    this.updateStats();

    console.log(`✅ World state imported! Generation ${this.generation}, ${this.creatures.length} creatures.`);
  }
}
