/**
 * Touch input: left virtual joystick for movement, right half of the screen
 * for camera, action buttons. Pure pointer math lives in pure functions so
 * it can be unit-tested without a DOM.
 */

export interface Vec2 {
  x: number
  y: number
}

export interface JoystickState {
  active: boolean
  /** Normalized direction, magnitude ≤ 1. */
  dir: Vec2
}

/** Converts a raw drag offset (pixels) into a clamped joystick direction. */
export function joystickDirection(dx: number, dy: number, radius: number): Vec2 {
  if (radius <= 0) return { x: 0, y: 0 }
  const len = Math.hypot(dx, dy)
  if (len === 0) return { x: 0, y: 0 }
  const clamped = Math.min(len / radius, 1)
  return { x: (dx / len) * clamped, y: (dy / len) * clamped }
}

/** Camera yaw delta from a horizontal drag, in radians. */
export function cameraYawDelta(dxPixels: number, sensitivity = 0.005): number {
  return dxPixels * sensitivity
}

/** Camera pitch delta from a vertical drag, clamped to a sane range. */
export function cameraPitchDelta(dyPixels: number, sensitivity = 0.005, maxAngle = Math.PI / 3): number {
  return Math.max(-maxAngle, Math.min(maxAngle, dyPixels * sensitivity))
}

export interface TouchBindings {
  onMove: (dir: Vec2) => void
  onCamera: (yawDelta: number, pitchDelta: number) => void
  onAttack: () => void
  onDash: () => void
  onAbility: () => void
}

interface ActivePointer {
  kind: 'move' | 'camera'
  startX: number
  startY: number
}

/** Wires pointer events from the HUD overlay into game callbacks. */
export class TouchController {
  private pointers = new Map<number, ActivePointer>()
  private moveDir: Vec2 = { x: 0, y: 0 }

  constructor(
    private readonly bindings: TouchBindings,
    private readonly moveRadius = 60,
  ) {}

  get movement(): Vec2 {
    return this.moveDir
  }

  /** Handles a pointer down/move/up event. `zone` is decided by the caller (HUD layout). */
  pointerDown(id: number, x: number, y: number, zone: 'move' | 'camera'): void {
    this.pointers.set(id, { kind: zone, startX: x, startY: y })
    if (zone === 'move') {
      this.moveDir = { x: 0, y: 0 }
    }
  }

  pointerMove(id: number, x: number, y: number): void {
    const p = this.pointers.get(id)
    if (!p) return
    const dx = x - p.startX
    const dy = y - p.startY
    if (p.kind === 'move') {
      this.moveDir = joystickDirection(dx, dy, this.moveRadius)
      this.bindings.onMove(this.moveDir)
    } else {
      this.bindings.onCamera(cameraYawDelta(dx), cameraPitchDelta(dy))
    }
  }

  pointerUp(id: number): void {
    const p = this.pointers.get(id)
    if (!p) return
    if (p.kind === 'move') {
      this.moveDir = { x: 0, y: 0 }
      this.bindings.onMove(this.moveDir)
    }
    this.pointers.delete(id)
  }

  releaseAll(): void {
    for (const id of [...this.pointers.keys()]) this.pointerUp(id)
  }
}
