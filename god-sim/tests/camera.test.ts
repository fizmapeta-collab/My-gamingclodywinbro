import { describe, expect, it } from 'vitest'
import {
  ORBIT_MAX_DISTANCE,
  ORBIT_MAX_PITCH,
  ORBIT_MIN_DISTANCE,
  ORBIT_MIN_PITCH,
  clampOrbit,
  isTap,
  orbitPosition,
  pinchFactor,
  rotateOrbit,
  zoomOrbit,
  type OrbitState,
} from '../src/game/orbitCamera'

const START: OrbitState = { yaw: 0.6, pitch: 0.7, distance: 52 }

describe('orbit camera from input', () => {
  it('one-finger drag changes yaw and pitch', () => {
    const next = rotateOrbit(START, 100, -50)
    expect(next.yaw).toBeCloseTo(START.yaw + 100 * 0.005, 10)
    expect(next.pitch).toBeCloseTo(START.pitch - 50 * 0.005, 10)
    expect(next.distance).toBe(START.distance)
  })

  it('drag left rotates the other way and the view position follows', () => {
    const right = orbitPosition(rotateOrbit(START, 200, 0))
    const left = orbitPosition(rotateOrbit(START, -200, 0))
    expect(right.x).not.toBe(left.x)
    // Same pitch and distance: the camera stays on the same sphere.
    expect(right.y).toBeCloseTo(left.y, 8)
    const r = Math.hypot(right.x, right.y, right.z)
    expect(r).toBeCloseTo(START.distance, 6)
  })

  it('pitch clamps so the camera never flips under the island', () => {
    const up = clampOrbit({ ...START, pitch: 99 })
    const down = clampOrbit({ ...START, pitch: -99 })
    expect(up.pitch).toBe(ORBIT_MAX_PITCH)
    expect(down.pitch).toBeCloseTo(ORBIT_MIN_PITCH, 10)
  })

  it('pinch zooms: fingers spread halves the distance', () => {
    const factor = pinchFactor(100, 200)
    expect(factor).toBeCloseTo(0.5, 10)
    const zoomed = zoomOrbit(START, factor)
    expect(zoomed.distance).toBeCloseTo(START.distance / 2, 8)
  })

  it('zoom clamps to the allowed distance band', () => {
    const inTooFar = zoomOrbit(START, 0.001)
    const outTooFar = zoomOrbit(START, 1000)
    expect(inTooFar.distance).toBe(ORBIT_MIN_DISTANCE)
    expect(outTooFar.distance).toBe(ORBIT_MAX_DISTANCE)
  })

  it('a quick still touch is a tap, a drag or a long press is not', () => {
    expect(isTap(100, 100, 104, 102, 150)).toBe(true)
    expect(isTap(100, 100, 140, 130, 150)).toBe(false)
    expect(isTap(100, 100, 101, 101, 500)).toBe(false)
  })
})
