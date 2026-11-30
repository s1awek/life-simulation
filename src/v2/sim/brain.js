import { clamp, smoothstep } from './math.js';

/**
 * Turn sensor activations into two motor commands (left, right flipper).
 * Internal states only scale connections (hunger makes grass and prey
 * matter, fear makes cover matter); they never steer on their own.
 */
export function think(c, world) {
  const cfg = c.cfg;
  const S = c.sensors;
  let base;
  let mods;

  if (c.species === 'prey') {
    // Flight is close to all-or-nothing: a predator inside the flight
    // distance triggers full alarm, one at the edge of sight barely registers
    const alarm = smoothstep(cfg.alarm[0], cfg.alarm[1], Math.max(c.predVis, c.predHeard));
    const fearIn = Math.max(alarm, cfg.contagion * c.peerFear);
    c.nextFear = Math.max(c.fear * cfg.fearDecay, fearIn);
    const fear = c.nextFear;
    // A starving prey leaves the herd to look for grass on its own
    const herd = (1 - fear) * (1 - smoothstep(cfg.leaveHerd[0], cfg.leaveHerd[1], c.hunger));
    mods = { graze: c.hunger * (1 - fear), fear, calm: 1 - fear, herd };
    base = cfg.baseDrive + cfg.fearDrive * fear;
  } else {
    c.drive = c.eating > 0 ? 0 : smoothstep(cfg.huntFrom, cfg.huntFull, c.hunger);
    mods = { drive: c.drive };
    base = cfg.restDrive + (cfg.patrolDrive - cfg.restDrive) * c.drive;
  }

  if (c.eating > 0) {
    c.motorL = c.motorR = 0;
    c.turnCmd = 0;
    for (const k of c.contrib) k[0] = k[1] = 0;
    return;
  }

  let L = base;
  let R = base;
  let bias = 0;
  const wiring = c.wiring;
  for (let i = 0; i < wiring.length; i++) {
    const w = wiring[i];
    const m = w.mod ? mods[w.mod] : 1;
    const g = w.sign * w.weight * c.gains[i] * m;
    const s = S[w.channel];
    let toL;
    let toR;
    if (w.kind === 'cross') {
      toL = g * s[1];
      toR = g * s[0];
    } else {
      toL = g * s[0];
      toR = g * s[1];
    }
    c.contrib[i][0] = toL;
    c.contrib[i][1] = toR;
    L += toL;
    R += toR;
    if (w.tieBreak) bias += c.handed * w.tieBreak * m * Math.min(s[0], s[1]);
  }

  // Organic paths: slow drift of heading and pace (Ornstein-Uhlenbeck,
  // stationary spread = the configured value). Prey in panic also swerve.
  const n = cfg.noise;
  const rng = world.rng;
  c.noiseTurn = ou(c.noiseTurn, n.theta, n.turn, rng);
  c.noiseDrive = ou(c.noiseDrive, n.theta, n.drive, rng);
  let swerve = 0;
  if (cfg.zig) {
    c.zig = ou(c.zig, cfg.zig.theta, cfg.zig.turn, rng);
    swerve = c.zig * c.nextFear;
  }

  // Steering uses the raw difference between the flippers: a prey already
  // running flat out must still be able to turn away, so the speed limit
  // (motors clamped at full sprint) must not erase the left/right difference
  c.motorL = clamp(L + c.noiseDrive, 0, 2);
  c.motorR = clamp(R + c.noiseDrive, 0, 2);
  c.turnCmd = cfg.turnGain * (L - R) + bias + c.noiseTurn + swerve;
}

/** One Ornstein-Uhlenbeck step whose long-run standard deviation is `spread`. */
function ou(x, theta, spread, rng) {
  return x - theta * x + spread * Math.sqrt(2 * theta - theta * theta) * rng.gauss();
}
