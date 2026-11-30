import { INK, INK_SOFT, INK_FAINT, TERRA, TERRA_SOFT } from './palette.js';

const MOD_LABEL = {
  graze: 'x hunger, calm',
  fear: 'x fear',
  calm: 'x calm',
  herd: 'x calm, fed',
  drive: 'x hunger',
};

const ROW = 28;
const HEAD = 24;
const FOOT = 58;
// Column x positions in CSS pixels, for a 320 px wide diagram
const COL = { label: 0, barL: 104, wireL: 152, wireR: 178, barR: 186, tag: 240, barW: 40 };

/**
 * Live Braitenberg wiring of one animal: per channel what each eye senses,
 * how it is wired to the flippers (straight or crossed, exciting or
 * inhibiting) and how hard that connection is pushing right now.
 */
export class WiringView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.species = null;
  }

  size(c) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 320;
    const h = HEAD + c.wiring.length * ROW + FOOT;
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.k = (w / 320) * dpr;
    this.species = c.species;
    this.width = w;
  }

  draw(c) {
    if (c.species !== this.species || (this.canvas.clientWidth || 320) !== this.width) this.size(c);
    const { ctx } = this;
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
    ctx.clearRect(0, 0, 320, HEAD + c.wiring.length * ROW + FOOT);
    ctx.textBaseline = 'middle';

    ctx.font = '500 9.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = INK_SOFT;
    ctx.fillText('LEFT', COL.barL, 9);
    ctx.fillText('RIGHT', COL.barR, 9);
    ctx.fillText('WORKS AS', COL.tag, 9);

    c.wiring.forEach((w, i) => {
      const y = HEAD + i * ROW;
      const s = c.sensors[w.channel];
      const [toL, toR] = c.contrib[i];
      const activity = Math.min(1, (Math.abs(toL) + Math.abs(toR)) / 0.5);

      ctx.font = '500 12px Inter, system-ui, sans-serif';
      ctx.fillStyle = INK;
      ctx.fillText(w.label, COL.label, y + 9);
      if (w.mod) {
        ctx.font = '400 9.5px "IBM Plex Mono", ui-monospace, monospace';
        ctx.fillStyle = INK_SOFT;
        ctx.fillText(MOD_LABEL[w.mod] ?? `x ${w.mod}`, COL.label, y + 21);
      }

      bar(ctx, COL.barL, y + 9, COL.barW, s[0]);
      bar(ctx, COL.barR, y + 9, COL.barW, s[1]);
      wire(ctx, w, y + 3, y + ROW - 5, activity);

      ctx.font = `${activity > 0.15 ? 600 : 400} 10px "IBM Plex Mono", ui-monospace, monospace`;
      ctx.fillStyle = activity > 0.15 ? INK : INK_SOFT;
      ctx.fillText(w.behaviour, COL.tag, y + 9);
    });

    this.drawMotors(c, HEAD + c.wiring.length * ROW + 10);
  }

  drawMotors(c, y) {
    const { ctx } = this;
    ctx.strokeStyle = INK_FAINT;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y - 4);
    ctx.lineTo(320, y - 4);
    ctx.stroke();

    ctx.font = '500 12px Inter, system-ui, sans-serif';
    ctx.fillStyle = INK;
    ctx.fillText('flippers', COL.label, y + 12);
    ctx.font = '400 9.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = INK_SOFT;
    ctx.fillText('stop · walk · sprint', COL.label, y + 25);

    gauge(ctx, COL.barL, y + 8, COL.barW, c.motorL);
    gauge(ctx, COL.barR, y + 8, COL.barW, c.motorR);

    // Turn: a stronger left flipper turns the animal right
    const turn = Math.max(-1, Math.min(1, c.turnCmd / 0.15));
    const cx = (COL.wireL + COL.wireR) / 2;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, y + 30);
    ctx.quadraticCurveTo(cx, y + 14, cx + turn * 14, y + 8);
    ctx.stroke();
    ctx.fillStyle = INK;
    arrowHead(ctx, cx + turn * 14, y + 8, Math.atan2(-6, turn * 14));

    ctx.font = '400 10px "IBM Plex Mono", ui-monospace, monospace';
    ctx.fillStyle = INK_SOFT;
    const word = Math.abs(turn) < 0.12 ? 'straight' : turn > 0 ? 'turns right' : 'turns left';
    ctx.fillText(word, COL.tag, y + 12);
  }
}

function bar(ctx, x, y, w, v) {
  ctx.fillStyle = INK_FAINT;
  ctx.fillRect(x, y - 2.5, w, 5);
  ctx.fillStyle = INK;
  ctx.fillRect(x, y - 2.5, w * Math.max(0, Math.min(1, v)), 5);
}

/** Flipper level 0..2: a mark at walking pace, the sprint half tinted terracotta. */
function gauge(ctx, x, y, w, v) {
  ctx.fillStyle = INK_FAINT;
  ctx.fillRect(x, y - 3.5, w / 2, 7);
  ctx.fillStyle = TERRA_SOFT;
  ctx.fillRect(x + w / 2, y - 3.5, w / 2, 7);
  const f = Math.max(0, Math.min(2, v)) / 2;
  ctx.fillStyle = v > 1 ? TERRA : INK;
  ctx.fillRect(x, y - 3.5, w * f, 7);
  ctx.fillStyle = INK;
  ctx.fillRect(x + w / 2 - 0.5, y - 6, 1, 12);
}

/**
 * The connection glyph between the two eye columns: two strands from the
 * eyes (top) to the flippers (bottom), straight or crossed. Excitatory ends
 * in an arrow, inhibitory is dashed and ends in a bar.
 */
function wire(ctx, w, top, bottom, activity) {
  const L = COL.wireL;
  const R = COL.wireR;
  ctx.save();
  ctx.globalAlpha = 0.2 + 0.8 * activity;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 0.9 + activity * 1.3;
  if (w.sign < 0) ctx.setLineDash([2.5, 2]);
  let strands;
  if (w.kind === 'cross') strands = [[L, R], [R, L]];
  else if (w.kind === 'both') strands = [[(L + R) / 2, L], [(L + R) / 2, R]];
  else strands = [[L, L], [R, R]];
  for (const [x0, x1] of strands) {
    ctx.beginPath();
    ctx.moveTo(x0, top);
    ctx.lineTo(x1, bottom);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const [x0, x1] of strands) {
    const ang = Math.atan2(bottom - top, x1 - x0);
    if (w.sign > 0) arrowHead(ctx, x1, bottom, ang, 3.2);
    else {
      const nx = Math.cos(ang + Math.PI / 2) * 3.2;
      const ny = Math.sin(ang + Math.PI / 2) * 3.2;
      ctx.beginPath();
      ctx.moveTo(x1 - nx, bottom - ny);
      ctx.lineTo(x1 + nx, bottom + ny);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function arrowHead(ctx, x, y, ang, size = 4) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - Math.cos(ang - 0.45) * size, y - Math.sin(ang - 0.45) * size);
  ctx.lineTo(x - Math.cos(ang + 0.45) * size, y - Math.sin(ang + 0.45) * size);
  ctx.closePath();
  ctx.fill();
}
