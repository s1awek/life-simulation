export const TAU = Math.PI * 2;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Normalize an angle to [-PI, PI). */
export function normAngle(a) {
  return a - TAU * Math.floor((a + Math.PI) / TAU);
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 1 - exp(-k x): sums of stimuli saturate instead of growing without bound. */
export const saturate = (x, k = 1) => 1 - Math.exp(-k * x);
