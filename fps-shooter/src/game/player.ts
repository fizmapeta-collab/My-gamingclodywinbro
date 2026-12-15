/**
 * Player movement + camera rig (spec art_08v4uNOl, Этап-0): holds the
 * look state, ground position, and applies per-frame input. Pure logic
 * over plain fields; the THREE camera is updated through updateCamera.
 */

import { resolveCollision, type Arena } from './arena'
import { createLookState, type LookState } from './fpsCamera'
import { consumeFrameInput } from './touchControls'

/** Player collision radius on the ground plane, world units. */
export const PLAYER_RADIUS = 0.4

export interface PlayerState {
  look: LookState
  x: number
  z: number
  /** Height above the ground plane; 0 is grounded. */
  y: number
  /** Vertical velocity for jump/gravity. */
  vy: number
  /** True while the crouch button is held. */
  crouching: boolean
}

export function createPlayerState(x = 0, z = 8): PlayerState {
  return { look: createLookState(), x, z, y: 0, vy: 0, crouching: false }
}

export interface PlayerFrameInput {
  /** Aim-stick delta in pixels for this frame. */
  aimDelta: { x: number; y: number }
  /** Move-stick deflection, −1..1 per axis. */
  moveStick: { x: number; y: number }
  /** Seconds since the previous frame. */
  dt: number
}

const MOVE_SPEED = 6
const GRAVITY = 18
const JUMP_VELOCITY = 7

/** Applies one frame of input; returns the new state (pure). */
export function tickPlayer(
  state: PlayerState,
  input: PlayerFrameInput,
  colliders: Arena['colliders'],
): PlayerState {
  const frame = consumeFrameInput(state.look, input.aimDelta, input.moveStick)
  const nx = state.x + frame.moveX * MOVE_SPEED * input.dt
  const nz = state.z + frame.moveZ * MOVE_SPEED * input.dt
  const pos = resolveCollision(nx, nz, PLAYER_RADIUS, colliders)
  // Vertical: integrate gravity, land (and stay) on the ground plane.
  const y = Math.max(0, state.y + state.vy * input.dt)
  const landed = y === 0 && state.vy < 0
  const vy = landed ? 0 : state.vy - GRAVITY * input.dt
  return { ...state, look: frame.look, x: pos.x, z: pos.z, y, vy, crouching: state.crouching }
}

/** Starts a jump; only from the ground. Pure. */
export function jump(state: PlayerState): PlayerState {
  if (state.y > 0) return state
  return { ...state, vy: JUMP_VELOCITY }
}

/** Sets the crouch hold. Pure. */
export function setCrouch(state: PlayerState, crouching: boolean): PlayerState {
  return { ...state, crouching }
}
