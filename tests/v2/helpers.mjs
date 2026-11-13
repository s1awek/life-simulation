import { World } from '../../src/v2/sim/world.js';

/** An empty, hand-built meadow for scenario tests: no animals, no grass unless asked. */
export function emptyWorld({ rocks = [], bushes = [], grass = 'none', seed = 7 } = {}) {
  return new World({ seed, populate: false, grass, terrain: { rocks, bushes } });
}

export const deg = (d) => (d * Math.PI) / 180;
