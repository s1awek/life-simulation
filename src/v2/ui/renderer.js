import { sight } from '../sim/perception.js';
import {
  INK, INK_SOFT, INK_FAINT, TERRA, TERRA_SOFT, TERRA_LINE, OLIVE, ROCK,
  RGB_PAPER, RGB_LUSH, RGB_GRAZED,
} from './palette.js';

/**
 * Canvas2D renderer in a field-notebook style. It only reads the world;
 * nothing here changes the simulation.
 */
export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.showVision = false;
    this.selected = null;
    this.setWorld(world);
  }

  setWorld(world) {
    this.world = world;
    const g = world.grass;
    this.grassCanvas = document.createElement('canvas');
    this.grassCanvas.width = g.cols;
    this.grassCanvas.height = g.rows;
    this.grassCtx = this.grassCanvas.getContext('2d');
    this.grassImage = this.grassCtx.createImageData(g.cols, g.rows);
    this.grassDrawnAt = -Infinity;
    this.staticLayer = null;
    this.resize();
  }

  /** Match the backing store to the element's CSS size and the screen's pixel density. */
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || this.world.width;
    const h = Math.round((w * this.world.height) / this.world.width);
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.scale = (w / this.world.width) * dpr;
    this.cssScale = w / this.world.width;
    this.staticLayer = null;
  }

  /** CSS pixel position on the canvas -> world coordinates. */
  toWorld(px, py) {
    return { x: px / this.cssScale, y: py / this.cssScale };
  }

  draw() {
    const { ctx, world } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (world.tick - this.grassDrawnAt >= 6 || world.tick < this.grassDrawnAt) this.paintGrass();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.grassCanvas, 0, 0, this.canvas.width, this.canvas.height);
    if (!this.staticLayer) this.paintStatic();
    ctx.drawImage(this.staticLayer, 0, 0);

    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    if (this.showVision) {
      for (const c of world.creatures) if (c.species === 'predator') this.drawFov(c, 0.5);
    }
    if (this.selected) this.drawSelection(this.selected);
    this.drawMarks();
    for (const c of world.creatures) if (c.species === 'prey') this.drawPrey(c);
    for (const c of world.creatures) if (c.species === 'predator') this.drawPredator(c);
  }

  /** Grass as a low-resolution image, upscaled smoothly: reads like a watercolour wash. */
  paintGrass() {
    const { g, K } = this.world.grass;
    const data = this.grassImage.data;
    for (let i = 0; i < g.length; i++) {
      const lush = Math.min(1, g[i] * 0.95);
      const grazed = Math.max(0, K[i] - g[i]) * 0.9;
      const o = i * 4;
      for (let ch = 0; ch < 3; ch++) {
        let v = RGB_PAPER[ch];
        v += (RGB_GRAZED[ch] - v) * grazed;
        v += (RGB_LUSH[ch] - v) * lush * 0.8;
        data[o + ch] = v;
      }
      data[o + 3] = 255;
    }
    this.grassCtx.putImageData(this.grassImage, 0, 0);
    this.grassDrawnAt = this.world.tick;
  }

  /** Paper grain, bushes and rocks never move: drawn once per size. */
  paintStatic() {
    const layer = document.createElement('canvas');
    layer.width = this.canvas.width;
    layer.height = this.canvas.height;
    const ctx = layer.getContext('2d');
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const rand = seeded(this.world.seed * 7919 + 17);

    // Grain: sparse specks of ink, the texture of rough paper
    ctx.fillStyle = 'rgba(38, 34, 28, 0.07)';
    const specks = Math.round((this.world.width * this.world.height) / 260);
    for (let i = 0; i < specks; i++) {
      const s = 0.5 + rand() * 0.9;
      ctx.fillRect(rand() * this.world.width, rand() * this.world.height, s, s);
    }

    for (const b of this.world.terrain.bushes) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(91, 107, 60, 0.26)';
      ctx.fill();
    }
    ctx.fillStyle = OLIVE;
    for (const b of this.world.terrain.bushes) {
      const dots = Math.round(b.r * b.r * 0.09);
      for (let i = 0; i < dots; i++) {
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * (b.r - 1.5);
        ctx.globalAlpha = 0.35 + rand() * 0.5;
        ctx.beginPath();
        ctx.arc(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d, 0.7 + rand() * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    for (const r of this.world.terrain.rocks) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.fillStyle = ROCK;
      ctx.fill();
      ctx.clip();
      // Hatching on the shadow side (lower right), like a pen sketch
      ctx.strokeStyle = 'rgba(38, 34, 28, 0.42)';
      ctx.lineWidth = 0.9;
      for (let k = -r.r * 2; k < r.r * 2; k += 4) {
        const x0 = r.x + k;
        if (k < -r.r * 0.15) continue;
        ctx.beginPath();
        ctx.moveTo(x0 - r.r, r.y + r.r);
        ctx.lineTo(x0 + r.r, r.y - r.r);
        ctx.stroke();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    this.staticLayer = layer;
  }

  drawPrey(c) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.angle);
    if (c.fear > 0.35 && c.speed > 1.1) {
      // Motion lines behind a fleeing animal
      ctx.strokeStyle = INK_SOFT;
      ctx.lineWidth = 0.8;
      const len = 3 + c.speed * 2.2;
      for (const dy of [-2.2, 0, 2.2]) {
        ctx.beginPath();
        ctx.moveTo(-7, dy);
        ctx.lineTo(-7 - len * (dy === 0 ? 1 : 0.7), dy);
        ctx.stroke();
      }
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, 5.4, 3.3, 0, 0, Math.PI * 2);
    ctx.globalAlpha = c.inBush ? 0.45 : 1;
    ctx.fillStyle = INK;
    ctx.fill();
    // A pale eye-stripe marks the head end
    ctx.fillStyle = 'rgba(243, 238, 227, 0.85)';
    ctx.fillRect(2.2, -0.6, 1.9, 1.2);
    ctx.restore();
  }

  drawPredator(c) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(c.x, c.y);
    if (c.eating > 0) {
      // Eating: a ring that empties as the meal is finished
      const left = c.eating / c.cfg.eatTicks;
      ctx.strokeStyle = TERRA_LINE;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 13, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2);
      ctx.stroke();
    }
    ctx.rotate(c.angle);
    if (c.speed > c.cfg.cruise * 1.8) {
      ctx.strokeStyle = TERRA_LINE;
      ctx.lineWidth = 0.9;
      const len = 4 + c.speed * 2.5;
      for (const dy of [-3.5, 0, 3.5]) {
        ctx.beginPath();
        ctx.moveTo(-9, dy);
        ctx.lineTo(-9 - len * (dy === 0 ? 1 : 0.65), dy);
        ctx.stroke();
      }
    }
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7.5, 6.5);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-7.5, -6.5);
    ctx.closePath();
    if (c.exhausted) {
      ctx.fillStyle = TERRA_SOFT;
      ctx.fill();
      ctx.strokeStyle = TERRA;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    } else {
      ctx.fillStyle = TERRA;
      ctx.fill();
    }
    ctx.restore();
  }

  drawMarks() {
    const { ctx, world } = this;
    ctx.strokeStyle = TERRA;
    ctx.lineWidth = 1.4;
    for (const m of world.marks) {
      const age = (world.tick - m.tick) / world.cfg.catchMarkTicks;
      ctx.globalAlpha = Math.max(0, 1 - age) * 0.8;
      ctx.beginPath();
      ctx.moveTo(m.x - 4, m.y - 4);
      ctx.lineTo(m.x + 4, m.y + 4);
      ctx.moveTo(m.x + 4, m.y - 4);
      ctx.lineTo(m.x - 4, m.y + 4);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** Field of view: one wedge per eye, out to the range of sight. */
  drawFov(c, strength = 1) {
    const { ctx } = this;
    const eyes = c.cfg.eyes;
    const pred = c.species === 'predator';
    ctx.fillStyle = pred ? `hsla(14, 68%, 42%, ${0.06 * strength})` : `rgba(38, 34, 28, ${0.05 * strength})`;
    ctx.strokeStyle = pred ? `hsla(14, 68%, 42%, ${0.4 * strength})` : `rgba(38, 34, 28, ${0.35 * strength})`;
    ctx.lineWidth = 0.8;
    for (const side of [-1, 1]) {
      const axis = c.angle + side * eyes.offset;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.arc(c.x, c.y, eyes.range, axis - eyes.halfFov, axis + eyes.halfFov);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  drawSelection(c) {
    const { ctx, world } = this;
    if (!c.alive) return;
    this.drawFov(c, 1);

    // Sight lines to every animal of the other species it can see right now
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const o of world.creatures) {
      if (o.species === c.species) continue;
      if (!sight(c, o, world)) continue;
      ctx.strokeStyle = c.species === 'predator' ? INK_SOFT : TERRA_LINE;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(o.x, o.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Whiskers
    const w = c.cfg.whiskers;
    ctx.strokeStyle = INK_FAINT;
    for (const side of [-1, 1]) {
      const a = c.angle + side * w.angle;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x + Math.cos(a) * w.range, c.y + Math.sin(a) * w.range);
      ctx.stroke();
    }

    ctx.strokeStyle = c.species === 'predator' ? TERRA : INK;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.cfg.radius + 9, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** Nearest animal to a world point, within a click radius. */
  pick(x, y, radius = 20) {
    let best = null;
    let bestD = radius;
    for (const c of this.world.creatures) {
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }
}

/** Small deterministic generator for decoration, separate from the simulation's RNG. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
