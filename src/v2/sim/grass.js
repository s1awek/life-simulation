/**
 * Grass as a field, not pellets: a grid of cells, each with biomass `g`
 * growing logistically toward the cell's fertility `K`. Grazing removes
 * biomass; bare cells slowly reseed. Regrowth runs inside the tick, so the
 * simulation speed slider cannot change how fast the meadow recovers.
 */
export class GrassField {
  /**
   * @param {'map'|'full'|'none'} mode - 'map' builds meadows from a fertility map
   */
  constructor(width, height, cfg, rng, terrain, mode = 'map') {
    this.cfg = cfg;
    this.cell = cfg.cell;
    this.cols = Math.ceil(width / cfg.cell);
    this.rows = Math.ceil(height / cfg.cell);
    const n = this.cols * this.rows;
    this.K = new Float32Array(n);
    this.g = new Float32Array(n);
    this.version = 0; // bumped on change; the renderer redraws lazily

    if (mode === 'none') return;

    const blobs = [];
    if (mode === 'map') {
      for (let i = 0; i < cfg.blobs; i++) {
        blobs.push({
          x: rng.range(0, width),
          y: rng.range(0, height),
          s: rng.range(70, 210),
          a: rng.range(0.45, 1),
        });
      }
    }

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const x = (c + 0.5) * this.cell;
        const y = (r + 0.5) * this.cell;
        let k = 1;
        if (mode === 'map') {
          k = cfg.floor;
          for (const b of blobs) {
            const d2 = (x - b.x) ** 2 + (y - b.y) ** 2;
            k += b.a * Math.exp(-d2 / (2 * b.s * b.s));
          }
          k = Math.min(1, k);
        }
        if (terrain && terrain.inRock(x, y)) k = 0;
        const i = r * this.cols + c;
        this.K[i] = k;
        this.g[i] = mode === 'full' ? k : k * rng.range(0.55, 1);
      }
    }
  }

  index(x, y) {
    const c = Math.floor(x / this.cell);
    const r = Math.floor(y / this.cell);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  at(x, y) {
    const i = this.index(x, y);
    return i < 0 ? 0 : this.g[i];
  }

  /**
   * Graze at a point. The bite shrinks where grass is sparse (a saturating
   * functional response), so a grazed-down patch stops paying and the
   * animal does better moving on. Returns what was actually eaten.
   */
  take(x, y, amount) {
    const i = this.index(x, y);
    if (i < 0) return 0;
    const v = this.g[i];
    const eaten = Math.min(v, (amount * v) / (v + this.cfg.biteHalf));
    this.g[i] -= eaten;
    return eaten;
  }

  update(tick) {
    const { growth, seed, stride } = this.cfg;
    const { cols, rows, K, g } = this;
    for (let r = tick % stride; r < rows; r += stride) {
      const base = r * cols;
      for (let c = 0; c < cols; c++) {
        const i = base + c;
        const k = K[i];
        if (k <= 0) continue;
        const v = g[i];
        const next = v + stride * (growth * v * (1 - v / k) + seed * (k - v));
        g[i] = next > k ? k : next;
      }
    }
    this.version++;
  }

  /** Fraction of the meadow's potential currently standing. */
  coverage() {
    let sg = 0;
    let sk = 0;
    for (let i = 0; i < this.g.length; i++) {
      sg += this.g[i];
      sk += this.K[i];
    }
    return sk > 0 ? sg / sk : 0;
  }

  mean() {
    let s = 0;
    for (let i = 0; i < this.g.length; i++) s += this.g[i];
    return s / this.g.length;
  }
}
