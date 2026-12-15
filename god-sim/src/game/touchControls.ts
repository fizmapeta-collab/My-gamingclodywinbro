/**
 * Touch input for the god camera and brushes. One finger: camera tool
 * rotates, a brush tool paints. Two fingers: pinch zoom. A short still
 * touch is a tap (selection). The pointer bookkeeping is the side-effect
 * shell; the math it calls lives in orbitCamera.ts.
 */
import { isTap, pinchFactor, type OrbitState } from './orbitCamera'

export type ToolId =
  | 'camera'
  | 'raise'
  | 'lower'
  | 'water'
  | 'forest'
  | 'stones'
  // God powers (targeted ones apply at the tap point).
  | 'inspire'
  | 'rain'
  | 'sun'
  | 'lightning'
  | 'blessing'
  // Building blueprints placed at the tap point.
  | 'place-farm'
  | 'place-workshop'
  | 'place-temple'

export const BRUSH_TOOLS: readonly ToolId[] = ['raise', 'lower', 'water', 'forest', 'stones']

/** Tools whose short still touch is a tap: the camera and everything
 * applied at a point (powers, building blueprints). */
export const TAP_TOOLS: readonly ToolId[] = [
  'camera',
  'lightning',
  'blessing',
  'place-farm',
  'place-workshop',
  'place-temple',
]

export function isBrushTool(tool: ToolId): boolean {
  return BRUSH_TOOLS.includes(tool)
}

export interface TouchHandlers {
  /** Camera rotation from a drag, in pixels since the last event. */
  onRotate(dxPx: number, dyPx: number): void
  /** Zoom from a pinch (see pinchFactor). */
  onZoom(factor: number): void
  /** Tap on a screen point (CSS pixels). */
  onTap(x: number, y: number): void
  /** Brush paint at a screen point (press or drag). */
  onPaint(x: number, y: number): void
}

interface PointerTrack {
  x: number
  y: number
  startX: number
  startY: number
  startTime: number
  painted: boolean
}

const PAINT_MOVE_PX = 6

/** Minimal clock seam so tests and main.ts can control time. */
export type NowFn = () => number

export class GodTouchController {
  private readonly pointers = new Map<number, PointerTrack>()
  private prevPinchSpan = 0

  constructor(
    private readonly handlers: TouchHandlers,
    private readonly now: NowFn = () => performance.now(),
  ) {}

  get activePointers(): number {
    return this.pointers.size
  }

  pointerDown(id: number, x: number, y: number, tool: ToolId): void {
    this.pointers.set(id, { x, y, startX: x, startY: y, startTime: this.now(), painted: false })
    if (this.pointers.size === 2) {
      this.prevPinchSpan = this.span()
    }
    // A brush touch paints a dab immediately — the drag tops it up.
    if (isBrushTool(tool)) {
      this.handlers.onPaint(x, y)
      const p = this.pointers.get(id)
      if (p) p.painted = true
    }
  }

  /** `tool` decides whether a one-finger drag rotates or paints. */
  pointerMove(id: number, x: number, y: number, tool: ToolId): void {
    const p = this.pointers.get(id)
    if (!p) return
    const dx = x - p.x
    const dy = y - p.y
    p.x = x
    p.y = y

    if (this.pointers.size === 2) {
      const span = this.span()
      const factor = pinchFactor(this.prevPinchSpan, span)
      if (factor !== 1) {
        this.handlers.onZoom(factor)
        this.prevPinchSpan = span
      }
      return
    }

    if (isBrushTool(tool)) {
      const moved = Math.hypot(x - p.startX, y - p.startY)
      if (!p.painted || moved > PAINT_MOVE_PX) {
        this.handlers.onPaint(x, y)
        p.painted = true
      }
      return
    }

    if (dx !== 0 || dy !== 0) {
      this.handlers.onRotate(dx, dy)
    }
  }

  pointerUp(id: number, tool: ToolId): void {
    const p = this.pointers.get(id)
    if (!p) return
    this.pointers.delete(id)
    if (this.pointers.size < 2) this.prevPinchSpan = 0

    if (this.pointers.size === 0 && !p.painted && TAP_TOOLS.includes(tool)) {
      if (isTap(p.startX, p.startY, p.x, p.y, this.now() - p.startTime)) {
        this.handlers.onTap(p.x, p.y)
      }
    }
  }

  releaseAll(tool: ToolId): void {
    for (const id of [...this.pointers.keys()]) this.pointerUp(id, tool)
  }

  /** Applies the orbit deltas of a recorded drag to an orbit state. */
  static applyDrag(state: OrbitState, dxPx: number, dyPx: number, sensitivity = 0.005): OrbitState {
    return {
      yaw: state.yaw + dxPx * sensitivity,
      pitch: state.pitch + dyPx * sensitivity,
      distance: state.distance,
    }
  }

  private span(): number {
    const [a, b] = [...this.pointers.values()]
    if (!a || !b) return 0
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
}
