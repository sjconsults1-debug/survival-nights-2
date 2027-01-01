/**
 * Every tunable number lives here. Gameplay code must read from this object
 * rather than hard-coding values, so balancing never means searching the codebase.
 */

export const GAME_CONFIG = {
  /** Tuned from a physical -9.81 for a snappier arcade feel. */
  gravity: -20,
  physicsStep: 1 / 60,
  /** Never simulate more than this many fixed steps per frame (tab-switch guard). */
  maxSubSteps: 5,

  player: {
    speed: 4.2,
    runSpeed: 7.2,
    jumpVelocity: 6.4,
    height: 1.72,
    radius: 0.34,
    health: 100,
    /** How quickly horizontal velocity reaches the target (m/s²). */
    acceleration: 42,
    airControl: 14,
    /** Radians per second the model turns toward its movement direction. */
    turnSpeed: 12,
    stepUp: 0.35,
  },

  camera: {
    fov: 62,
    near: 0.1,
    far: 220,
    distance: 6.2,
    minDistance: 2.6,
    maxDistance: 11,
    /** Distance above the player's feet that the camera orbits. */
    targetHeight: 1.45,
    pitchMin: -0.35,
    pitchMax: 1.1,
    sensitivity: 0.0034,
    zoomSensitivity: 0.0016,
    smoothing: 14,
    collisionPadding: 0.4,
  },

  world: {
    cell: 2,
    wallHeight: 3.1,
    spawn: { x: 0, z: 0 },
  },

  render: {
    maxPixelRatio: 2,
    fogDensity: 0.021,
    shadowMapSize: 2048,
  },

  rooms: {
    /** Player must be this far inside a room to claim it (metres). */
    claimMargin: 0.6,
  },

  audio: {
    masterVolume: 0.5,
  },
} as const;

export type GameConfig = typeof GAME_CONFIG;
