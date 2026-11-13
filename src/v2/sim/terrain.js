/**
 * Static terrain: rocks block movement and line of sight; bushes hide prey
 * (a predator sees a prey inside a bush only from very close) and slow
 * predators down.
 */
export function generateTerrain(width, height, counts, rng) {
  const rocks = [];
  for (let tries = 0; rocks.length < counts.rockCount && tries < counts.rockCount * 40; tries++) {
    const r = rng.range(26, 58);
    const x = rng.range(90, width - 90);
    const y = rng.range(90, height - 90);
    if (rocks.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + r + 40)) continue;
    rocks.push({ x, y, r });
  }

  const bushes = [];
  for (let c = 0, tries = 0; c < counts.bushClusters && tries < counts.bushClusters * 40; tries++) {
    const cx = rng.range(60, width - 60);
    const cy = rng.range(60, height - 60);
    if (rocks.some((o) => Math.hypot(o.x - cx, o.y - cy) < o.r + 60)) continue;
    const n = 2 + Math.floor(rng.next() * 3);
    for (let i = 0; i < n; i++) {
      bushes.push({
        x: cx + rng.range(-28, 28),
        y: cy + rng.range(-28, 28),
        r: rng.range(18, 34),
      });
    }
    c++;
  }

  return createTerrain(width, height, rocks, bushes);
}

export function createTerrain(width, height, rocks = [], bushes = []) {
  return {
    width,
    height,
    rocks,
    bushes,

    /** True when a rock interrupts the straight line between two points. */
    blocked(x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy || 1;
      for (const o of rocks) {
        let t = ((o.x - x1) * dx + (o.y - y1) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = x1 + dx * t - o.x;
        const py = y1 + dy * t - o.y;
        if (px * px + py * py < o.r * o.r) return true;
      }
      return false;
    },

    inBush(x, y) {
      for (const b of bushes) {
        const dx = x - b.x;
        const dy = y - b.y;
        if (dx * dx + dy * dy < b.r * b.r) return true;
      }
      return false;
    },

    inRock(x, y, pad = 0) {
      for (const o of rocks) {
        const r = o.r + pad;
        if ((x - o.x) ** 2 + (y - o.y) ** 2 < r * r) return true;
      }
      return false;
    },

    /** Distance along a ray to the nearest rock or world edge (inset by `pad`), capped at maxD. */
    rayDistance(x, y, angle, maxD, pad = 0) {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      let best = maxD;
      if (dx > 1e-6) best = Math.min(best, (width - pad - x) / dx);
      else if (dx < -1e-6) best = Math.min(best, (pad - x) / dx);
      if (dy > 1e-6) best = Math.min(best, (height - pad - y) / dy);
      else if (dy < -1e-6) best = Math.min(best, (pad - y) / dy);
      for (const o of rocks) {
        const fx = x - o.x;
        const fy = y - o.y;
        const r = o.r + pad;
        const c = fx * fx + fy * fy - r * r;
        if (c < 0) return 0; // inside the rock
        const b = fx * dx + fy * dy;
        const disc = b * b - c;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t >= 0 && t < best) best = t;
      }
      return Math.max(0, best);
    },
  };
}
