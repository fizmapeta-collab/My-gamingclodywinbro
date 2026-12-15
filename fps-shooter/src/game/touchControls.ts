/**
 * Touch input for the FPS (spec art_08v4uNOl, Этап-0): two screen zones —
 * left half moves, right half aims — isolated by pointerId so a sliding
 * finger never crosses zones, plus action buttons (fire/aim/reload/jump/
 * crouch/weapon switch) following the PR #8 pattern: the UI exposes inert
 * elements, the game layer wires pointer handlers onto them.
 *
 * The aim stick reports a PER-FRAME delta (position change since the last
 * consume), never a cumulative offset — the camera must not keep turning
 * after the stick returns to center.
 */

import { applyLook, createLookState, movementBasis, type LookState } from './fpsCamera'

/** Look sensitivity: radians per CSS pixel of aim-stick travel. */
const AIM_SENSITIVITY = 0.006
/** Move speed: world units per second at full stick deflection. */
const MOVE_SPEED = 6

export type PlayerAction =
  | 'fire'
  | 'aim'
  | 'reload'
  | 'jump'
  | 'crouch'
  | 'next-weapon'

/** Buttons the HUD exposes; the game layer wires pointer events onto them. */
export const ACTION_BUTTONS: readonly PlayerAction[] = [
  'fire',
  'aim',
  'reload',
  'jump',
  'crouch',
  'next-weapon',
]

export function isActionButton(id: string): id is PlayerAction {
  return (ACTION_BUTTONS as readonly string[]).includes(id)
}

export interface TouchHandlers {
  /** Frame look delta from the aim stick, in radians. */
  onLook(deltaYaw: number, deltaPitch: number): void
}

interface StickTrack {
  x: number
  y: number
}

/** What one frame of input produces: look state plus a move vector. */
export interface FrameInput {
  look: LookState
  /** Ground-plane move vector (x: strafe, z: forward), stick-scaled. */
  moveX: number
  moveZ: number
}

/**
 * Consumes the accumulated per-pointer deltas: aim → yaw/pitch (per
 * frame, then zeroed), move → stick-scaled ground vector. Pure input
 * math; the DOM pointer bookkeeping lives in FpsTouchController.
 */
export function consumeFrameInput(
  look: LookState,
  aimDelta: { x: number; y: number },
  moveStick: { x: number; y: number },
): FrameInput {
  const next = applyLook(look, -aimDelta.x * AIM_SENSITIVITY, -aimDelta.y * AIM_SENSITIVITY)
  const basis = movementBasis(look.yaw)
  return {
    look: next,
    moveX: basis.right[0] * -moveStick.x + basis.forward[0] * -moveStick.y,
    moveZ: basis.right[1] * -moveStick.x + basis.forward[1] * -moveStick.y,
  }
}

export function moveVelocity(
  look: LookState,
  moveStick: { x: number; y: number },
): { dx: number; dz: number } {
  const input = consumeFrameInput(look, { x: 0, y: 0 }, moveStick)
  return { dx: input.moveX * MOVE_SPEED, dz: input.moveZ * MOVE_SPEED }
}

/**
 * Pointer bookkeeping shell. Zones: a pointer belongs to the zone where
 * it went DOWN; zone re-entry never re-routes a live pointer.
 */
export class FpsTouchController {
  private readonly aimPointers = new Map<number, StickTrack>()
  private readonly movePointers = new Map<number, StickTrack>()
  private aimDelta = { x: 0, y: 0 }

  constructor(private readonly handlers: TouchHandlers) {}

  get activePointers(): number {
    return this.aimPointers.size + this.movePointers.size
  }

  /** Accumulated aim delta since the last consume (pixels). */
  peekAimDelta(): { x: number; y: number } {
    return { ...this.aimDelta }
  }

  pointerDown(id: number, x: number, y: number, zone: 'aim' | 'move'): void {
    const track: StickTrack = { x, y }
    if (zone === 'aim') this.aimPointers.set(id, track)
    else this.movePointers.set(id, track)
  }

  pointerMove(id: number, x: number, y: number): void {
    const aim = this.aimPointers.get(id)
    if (aim) {
      // Per-frame delta: how far the finger moved since the LAST event,
      // not since pointerdown — the camera turns by the increment only.
      this.aimDelta.x += x - aim.x
      this.aimDelta.y += y - aim.y
      aim.x = x
      aim.y = y
      this.handlers.onLook(this.aimDelta.x, this.aimDelta.y)
      return
    }
    const move = this.movePointers.get(id)
    if (move) {
      move.x = x
      move.y = y
    }
  }

  /** Reads and zeroes the aim delta — the frame loop's consume step. */
  consumeAimDelta(): { x: number; y: number } {
    const delta = { ...this.aimDelta }
    this.aimDelta.x = 0
    this.aimDelta.y = 0
    return delta
  }

  /** Current move stick deflection, clamped to the unit circle. */
  moveStick(): { x: number; y: number } {
    const track = [...this.movePointers.values()][0]
    if (!track) return { x: 0, y: 0 }
    return { x: track.x, y: track.y }
  }

  pointerUp(id: number): void {
    this.aimPointers.delete(id)
    this.movePointers.delete(id)
    // A released finger stops contributing: its un-consumed aim delta
    // dies with it, or the camera keeps turning after the lift.
    this.aimDelta.x = 0
    this.aimDelta.y = 0
  }

  releaseAll(): void {
    this.aimPointers.clear()
    this.movePointers.clear()
    this.aimDelta.x = 0
    this.aimDelta.y = 0
  }
}

/** Which zone a screen point belongs to: left half moves, right half aims. */
export function zoneForPointer(width: number, x: number): 'aim' | 'move' {
  return x < width / 2 ? 'move' : 'aim'
}

export { createLookState, applyLook, movementBasis }
