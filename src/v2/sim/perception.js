import { normAngle, saturate, smoothstep } from './math.js';

/**
 * Angular sensitivity of one eye: 1 on the eye's axis, falling to 0 at the
 * edge of its field. `rel` and `eyeDir` are relative to the heading.
 */
export function eyeGain(rel, eyeDir, halfFov) {
  const d = Math.abs(normAngle(rel - eyeDir));
  if (d >= halfFov) return 0;
  return Math.cos((d / halfFov) * (Math.PI / 2));
}

/**
 * Can `c` see the other species' animal `o`? Range, field of view,
 * concealment in bushes and line of sight past rocks, in one place so the
 * brain and the on-screen sight lines can never disagree. Returns the
 * distance and each eye's gain, or null when `o` is invisible to `c`.
 */
export function sight(c, o, world) {
  const eyes = c.cfg.eyes;
  const dx = o.x - c.x;
  const dy = o.y - c.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist > eyes.range) return null;
  if (o.species === 'prey' && c.species === 'predator' && o.inBush && dist > c.cfg.concealRange) return null;
  const rel = normAngle(Math.atan2(dy, dx) - c.angle);
  const gl = eyeGain(rel, -eyes.offset, eyes.halfFov);
  const gr = eyeGain(rel, eyes.offset, eyes.halfFov);
  if (gl === 0 && gr === 0) return null;
  if (world.terrain.blocked(c.x, c.y, o.x, o.y)) return null;
  return { dist, gl, gr };
}

const D25 = (25 * Math.PI) / 180;
const D60 = (60 * Math.PI) / 180;
const GRASS_DIRS = [
  [-D25, -D60],
  [D25, D60],
];
const GRASS_STEPS = [
  [0.33, 1],
  [0.66, 0.75],
  [1, 0.5],
];

/**
 * Fill c.sensors with [left, right] activations per channel. Everything an
 * animal reacts to passes through here: range, field of view, line of
 * sight (rocks) and concealment (bushes). Nothing else is visible to it.
 */
export function perceive(c, world) {
  if (c.species === 'prey') perceivePrey(c, world);
  else perceivePredator(c, world);
  perceiveObstacles(c, world);
}

function perceivePrey(c, world) {
  const cfg = c.cfg;
  const eyes = cfg.eyes;
  const S = c.sensors;
  const { terrain, grass } = world;

  let predL = 0;
  let predR = 0;
  let predVis = 0;
  let peerL = 0;
  let peerR = 0;
  let crowdL = 0;
  let crowdR = 0;
  let peerFear = 0;
  let alarmL = 0;
  let alarmR = 0;
  let heard = 0;

  const maxR = Math.max(eyes.range, cfg.peerRange);
  world.grid.query(c.x, c.y, maxR, (o) => {
    if (o === c || !o.alive) return;
    const dx = o.x - c.x;
    const dy = o.y - c.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > maxR * maxR) return;
    const dist = Math.sqrt(d2);
    const rel = normAngle(Math.atan2(dy, dx) - c.angle);

    if (o.species === 'predator') {
      // Hearing: a predator running faster than its cruise is loud, from any side
      if (dist < cfg.hearing.range) {
        const pc = o.cfg;
        const loud = Math.min(1, Math.max(0, (o.speed - pc.cruise) / (pc.sprint - pc.cruise)));
        const h = loud * (1 - dist / cfg.hearing.range);
        if (h > heard) heard = h;
      }
      const s = sight(c, o, world);
      if (!s) return;
      const vis = Math.pow(1 - dist / eyes.range, eyes.falloff);
      if (vis * s.gl > predL) predL = vis * s.gl;
      if (vis * s.gr > predR) predR = vis * s.gr;
      if (vis > predVis) predVis = vis;
      return;
    }

    // Personal space works by touch: no field of view, no line of sight
    if (dist < cfg.crowdRange) {
      const t = 1 - dist / cfg.crowdRange;
      crowdL += t * eyeGain(rel, -cfg.touch.offset, cfg.touch.halfFov);
      crowdR += t * eyeGain(rel, cfg.touch.offset, cfg.touch.halfFov);
    }
    if (dist > cfg.peerRange) return;
    const gl = eyeGain(rel, -eyes.offset, eyes.halfFov);
    const gr = eyeGain(rel, eyes.offset, eyes.halfFov);
    if (gl === 0 && gr === 0) return;
    if (terrain.blocked(c.x, c.y, o.x, o.y)) return;
    // The herd pulls from a distance, not up close: a neighbour already at
    // the herd spacing exerts no pull, so two prey do not orbit each other
    const pull = smoothstep(cfg.herdSpacing, cfg.peerRange * 0.7, dist);
    peerL += pull * gl;
    peerR += pull * gr;
    const vis = 1 - dist / cfg.peerRange;
    if (o.fear * vis > peerFear) peerFear = o.fear * vis;
    // Startled neighbours, by side: the ones nearest the danger are the most
    // alarmed, so turning away from them points the herd away from it
    alarmL += o.fear * vis * gl;
    alarmR += o.fear * vis * gr;
  });

  let coverL = 0;
  let coverR = 0;
  for (const b of terrain.bushes) {
    const dx = b.x - c.x;
    const dy = b.y - c.y;
    const dist = Math.max(0, Math.sqrt(dx * dx + dy * dy) - b.r);
    if (dist > eyes.range) continue;
    const rel = normAngle(Math.atan2(dy, dx) - c.angle);
    const vis = 1 - dist / eyes.range;
    const l = vis * eyeGain(rel, -eyes.offset, eyes.halfFov);
    const r = vis * eyeGain(rel, eyes.offset, eyes.halfFov);
    if (l > coverL) coverL = l;
    if (r > coverR) coverR = r;
  }

  const reach = cfg.grassReach;
  for (let side = 0; side < 2; side++) {
    let sum = 0;
    let wsum = 0;
    for (const a of GRASS_DIRS[side]) {
      const ang = c.angle + a;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (const [f, w] of GRASS_STEPS) {
        sum += w * grass.at(c.x + ca * reach * f, c.y + sa * reach * f);
        wsum += w;
      }
    }
    S.grass[side] = sum / wsum;
  }

  const underfoot = grass.at(c.x, c.y);
  S.taste[0] = S.taste[1] = underfoot;
  // Bare ground: no grass underfoot nor within reach of the eyes
  S.bare[0] = S.bare[1] = 1 - smoothstep(0.05, cfg.bareBelow, Math.max(underfoot, S.grass[0], S.grass[1]));
  S.hide[0] = S.hide[1] = c.inBush ? 1 : 0;
  S.predator[0] = predL;
  S.predator[1] = predR;
  S.peers[0] = saturate(peerL, 0.8);
  S.peers[1] = saturate(peerR, 0.8);
  S.alarm[0] = Math.min(1, alarmL);
  S.alarm[1] = Math.min(1, alarmR);
  S.crowd[0] = Math.min(1, crowdL);
  S.crowd[1] = Math.min(1, crowdR);
  S.cover[0] = coverL;
  S.cover[1] = coverR;
  c.predVis = predVis;
  c.predHeard = heard;
  c.peerFear = peerFear;
}

function perceivePredator(c, world) {
  const cfg = c.cfg;
  const eyes = cfg.eyes;
  const S = c.sensors;
  const { terrain } = world;

  let preyL = 0;
  let preyR = 0;
  let preyVis = 0;
  let rivL = 0;
  let rivR = 0;

  world.grid.query(c.x, c.y, eyes.range, (o) => {
    if (o === c || !o.alive) return;
    const dx = o.x - c.x;
    const dy = o.y - c.y;
    const d2 = dx * dx + dy * dy;
    if (d2 > eyes.range * eyes.range) return;
    const dist = Math.sqrt(d2);

    if (o.species === 'prey') {
      const s = sight(c, o, world);
      if (!s) return;
      // A hunter locks onto the strongest target per eye instead of summing
      // the herd: summing would aim it at the gap between two prey
      const vis = Math.pow(1 - dist / eyes.range, eyes.falloff);
      if (vis * s.gl > preyL) preyL = vis * s.gl;
      if (vis * s.gr > preyR) preyR = vis * s.gr;
      if (vis > preyVis) preyVis = vis;
    } else {
      if (dist > cfg.rivalRange) return;
      const rel = normAngle(Math.atan2(dy, dx) - c.angle);
      const gl = eyeGain(rel, -eyes.offset, eyes.halfFov);
      const gr = eyeGain(rel, eyes.offset, eyes.halfFov);
      if (gl === 0 && gr === 0) return;
      if (terrain.blocked(c.x, c.y, o.x, o.y)) return;
      const vis = 1 - dist / cfg.rivalRange;
      rivL += vis * gl;
      rivR += vis * gr;
    }
  });

  S.prey[0] = preyL;
  S.prey[1] = preyR;
  S.rival[0] = Math.min(1, rivL);
  S.rival[1] = Math.min(1, rivR);
  c.preyVis = preyVis;
}

/** Two whiskers (short rays) left and right of the heading feel rocks and the world edge. */
function perceiveObstacles(c, world) {
  const w = c.cfg.whiskers;
  const pad = c.cfg.radius;
  const dl = world.terrain.rayDistance(c.x, c.y, c.angle - w.angle, w.range, pad);
  const dr = world.terrain.rayDistance(c.x, c.y, c.angle + w.angle, w.range, pad);
  c.sensors.obstacle[0] = 1 - dl / w.range;
  c.sensors.obstacle[1] = 1 - dr / w.range;
}
