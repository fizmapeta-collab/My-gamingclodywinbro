/**
 * God camera: an orbit around the island center. Input mapping is pure —
 * one finger drags rotate (yaw/pitch), a pinch scales the distance, a
 * short small-movement touch is a tap (selection). Tested headlessly in
 * tests/camera.test.ts.
 */

export interface OrbitState {
  yaw: number
  pitch: number
  distance: number
}

export const ORBIT_MIN_PITCH = 0.15
export const ORBIT_MAX_PITCH = 1.35
export const ORBIT_MIN_DISTANCE = 14
export const ORBIT_MAX_DISTANCE = 90

export function clampOrbit(s: OrbitState): OrbitState {
  return {
    yaw: s.yaw,
    pitch: Math.max(ORBIT_MIN_PITCH, Math.min(ORBIT_MAX_PITCH, s.pitch)),
    distance: Math.max(ORBIT_MIN_DISTANCE, Math.min(ORBIT_MAX_DISTANCE, s.distance)),
  }
}

/** Rotation from a one-finger drag in pixels; returns a new state. */
export function rotateOrbit(s: OrbitState, dxPx: number, dyPx: number, sensitivity = 0.005): OrbitState {
  return clampOrbit({
    yaw: s.yaw + dxPx * sensitivity,
    pitch: s.pitch + dyPx * sensitivity,
    distance: s.distance,
  })
}

/** Zoom from a pinch: factor = prevSpan/currSpan (>1 pinching in). */
export function zoomOrbit(s: OrbitState, factor: number): OrbitState {
  return clampOrbit({ ...s, distance: s.distance * factor })
}

/** Camera position on the orbit sphere, looking at the world origin. */
export function orbitPosition(s: OrbitState): { x: number; y: number; z: number } {
  const horizontal = Math.cos(s.pitch) * s.distance
  return {
    x: Math.sin(s.yaw) * horizontal,
    y: Math.sin(s.pitch) * s.distance,
    z: Math.cos(s.yaw) * horizontal,
  }
}

/** Pinch scale factor from the two spans; 1 when the first span is zero. */
export function pinchFactor(prevSpanPx: number, currSpanPx: number): number {
  if (prevSpanPx <= 0) return 1
  return prevSpanPx / currSpanPx
}

/** A tap: short and (almost) still. Pure predicate for selection. */
export function isTap(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  elapsedMs: number,
  maxMs = 300,
  maxMovePx = 12,
): boolean {
  if (elapsedMs > maxMs) return false
  return Math.hypot(endX - startX, endY - startY) <= maxMovePx
}
