/** Uniform grid for neighbour queries, rebuilt every tick. */
export class SpatialGrid {
  constructor(width, height, cell) {
    this.cell = cell;
    this.cols = Math.ceil(width / cell);
    this.rows = Math.ceil(height / cell);
    this.buckets = Array.from({ length: this.cols * this.rows }, () => []);
  }

  rebuild(items) {
    for (const b of this.buckets) b.length = 0;
    for (const it of items) {
      const c = Math.min(this.cols - 1, Math.max(0, Math.floor(it.x / this.cell)));
      const r = Math.min(this.rows - 1, Math.max(0, Math.floor(it.y / this.cell)));
      this.buckets[r * this.cols + c].push(it);
    }
  }

  query(x, y, radius, fn) {
    const c0 = Math.max(0, Math.floor((x - radius) / this.cell));
    const c1 = Math.min(this.cols - 1, Math.floor((x + radius) / this.cell));
    const r0 = Math.max(0, Math.floor((y - radius) / this.cell));
    const r1 = Math.min(this.rows - 1, Math.floor((y + radius) / this.cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const bucket = this.buckets[r * this.cols + c];
        for (let i = 0; i < bucket.length; i++) fn(bucket[i]);
      }
    }
  }
}
