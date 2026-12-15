import * as THREE from 'three'

/**
 * First-person camera (spec art_08v4uNOl, Этап-0): yaw/pitch on a player
 * head, free vertical look clamped to ±PITCH_LIMIT. The math is pure and
 * unit-testable headlessly; the THREE camera is only a render target.
 */

/** Vertical look limit in radians (±89°) — keeps the up vector stable. */
export const PITCH_LIMIT = (89 * Math.PI) / 180
/** Player eye height above the ground plane, in world units. */
export const EYE_HEIGHT = 1.7

export interface LookState {
  /** Horizontal rotation around Y, radians, unbounded. */
  yaw: number
  /** Vertical rotation, radians, clamped to ±PITCH_LIMIT. */
  pitch: number
}

/** Initial look state: facing −Z, level. */
export function createLookState(): LookState {
  return { yaw: 0, pitch: 0 }
}

/**
 * Applies one frame's look delta (already in radians, sensitivity folded
 * in by the input layer) to the state and returns the clamped result.
 * Pure: mutates nothing, clamps pitch only — yaw is free to spin.
 */
export function applyLook(state: LookState, deltaYaw: number, deltaPitch: number): LookState {
  const pitch = clampPitch(state.pitch + deltaPitch)
  return { yaw: state.yaw + deltaYaw, pitch }
}

/** Clamps a pitch angle to the ±PITCH_LIMIT range. Pure. */
export function clampPitch(pitch: number): number {
  return Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch))
}

/**
 * Places the camera at the player head: position = player position +
 * eye height, rotation = yaw around Y then pitch around X. Returns the
 * camera-space basis for movement (forward/right on the ground plane).
 */
export function updateCamera(
  camera: THREE.PerspectiveCamera,
  look: LookState,
  playerX: number,
  playerZ: number,
): void {
  camera.position.set(playerX, EYE_HEIGHT, playerZ)
  camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ')
}

/**
 * Ground-plane movement basis from the yaw: forward and right as unit
 * vectors (pure — the input layer scales them by the move stick).
 */
export function movementBasis(yaw: number): { forward: [number, number]; right: [number, number] } {
  // Yaw 0 faces −Z in three.js camera space.
  return {
    forward: [-Math.sin(yaw), -Math.cos(yaw)],
    right: [Math.cos(yaw), -Math.sin(yaw)],
  }
}
