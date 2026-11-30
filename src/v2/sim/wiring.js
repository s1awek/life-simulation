/**
 * Braitenberg wiring: each connection links one sensory channel, seen by the
 * left and right eye, to the left and right flipper (motor).
 *
 *   kind 'same'  - left eye -> left motor, right eye -> right motor (uncrossed)
 *   kind 'cross' - left eye -> right motor, right eye -> left motor (crossed)
 *   kind 'both'  - one non-directional sense drives both motors equally
 *   sign +1      - excitatory: more stimulus, faster motor
 *   sign -1      - inhibitory: more stimulus, slower motor
 *
 * A stronger left motor turns the animal right. Hence:
 *   uncrossed excitatory = fear (turn away, speed up)
 *   crossed excitatory   = aggression (turn toward, charge)
 *   uncrossed inhibitory = love (turn toward, slow down and stay)
 *   crossed inhibitory   = explorer (turn away, slow down)
 *
 * `mod` scales a connection by an internal state (hunger, fear) computed in
 * brain.js. `tieBreak` adds a turn to the animal's preferred side when a
 * stimulus is dead ahead and both eyes see it equally - pure Braitenberg
 * fear would otherwise run straight into it.
 */
export const PREY_WIRING = [
  { channel: 'predator', label: 'predator', kind: 'same', sign: 1, weight: 1.5, tieBreak: 0.6, behaviour: 'fear' },
  { channel: 'alarm', label: 'startled herd', kind: 'same', sign: 1, weight: 0.9, behaviour: 'fear' },
  { channel: 'grass', label: 'grass ahead', kind: 'same', sign: -1, weight: 1.0, mod: 'graze', behaviour: 'love' },
  { channel: 'taste', label: 'grass underfoot', kind: 'both', sign: -1, weight: 0.9, mod: 'graze', behaviour: 'stop' },
  { channel: 'bare', label: 'bare ground', kind: 'both', sign: 1, weight: 0.7, mod: 'graze', behaviour: 'move on' },
  { channel: 'cover', label: 'bush', kind: 'cross', sign: 1, weight: 1.1, mod: 'fear', behaviour: 'aggression' },
  { channel: 'hide', label: 'inside a bush', kind: 'both', sign: -1, weight: 1.6, mod: 'fear', behaviour: 'stop' },
  { channel: 'peers', label: 'herd', kind: 'same', sign: -1, weight: 0.3, mod: 'herd', behaviour: 'love' },
  { channel: 'crowd', label: 'too close', kind: 'same', sign: 1, weight: 1.2, behaviour: 'fear' },
  { channel: 'obstacle', label: 'rock or edge', kind: 'cross', sign: -1, weight: 1.5, tieBreak: 0.2, behaviour: 'explorer' },
];

export const PREDATOR_WIRING = [
  { channel: 'prey', label: 'prey', kind: 'cross', sign: 1, weight: 2.6, mod: 'drive', behaviour: 'aggression' },
  { channel: 'rival', label: 'other predator', kind: 'same', sign: 1, weight: 0.7, behaviour: 'fear' },
  { channel: 'obstacle', label: 'rock or edge', kind: 'cross', sign: -1, weight: 1.6, tieBreak: 0.2, behaviour: 'explorer' },
];

export const WIRING = { prey: PREY_WIRING, predator: PREDATOR_WIRING };
