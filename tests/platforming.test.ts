import { describe, it, expect } from 'vitest'
import { resolveLanding, windPushAt, swayOffset, type Platform, type WindZone } from '../src/world/platforming'
import * as THREE from 'three'

const flat: Platform = {
  center: new THREE.Vector3(0, 2, -5),
  size: new THREE.Vector2(4, 4),
  height: 0.5,
}

describe('resolveLanding', () => {
  it('lands on a platform when falling through its top surface', () => {
    // Platform top = 2.25. Player crosses it downward between frames.
    const y = resolveLanding(0, -5, 2.4, 2.0, [flat], 0)
    expect(y).toBe(2.25)
  })

  it('does not catch the player when rising', () => {
    const y = resolveLanding(0, -5, 2.0, 2.4, [flat], 0)
    expect(y).toBe(2.4)
  })

  it('ignores platforms when the player is outside their footprint', () => {
    const y = resolveLanding(10, -5, 2.4, 2.0, [flat], 0)
    expect(y).toBe(0)
  })

  it('returns ground level when nothing catches the player', () => {
    const y = resolveLanding(0, 20, 1.0, 0.9, [flat], 0)
    expect(y).toBe(0)
  })
})

describe('windPushAt', () => {
  const winds: WindZone[] = [
    { center: new THREE.Vector3(0, 3, 0), radius: 5, dir: { x: 0, y: -1 }, strength: 7 },
  ]

  it('returns the scaled push inside a wind zone', () => {
    expect(windPushAt(0, 3, 0, winds)).toEqual({ x: 0, y: -7 })
    expect(windPushAt(2, 4, 2, winds)).toEqual({ x: 0, y: -7 })
  })

  it('returns null outside every wind zone', () => {
    expect(windPushAt(0, 10, 0, winds)).toBeNull()
    expect(windPushAt(20, 3, 0, winds)).toBeNull()
  })

  it('uses the first zone when zones overlap', () => {
    const two: WindZone[] = [
      ...winds,
      { center: new THREE.Vector3(0, 3, 0), radius: 5, dir: { x: 1, y: 0 }, strength: 3 },
    ]
    expect(windPushAt(0, 3, 0, two)).toEqual({ x: 0, y: -7 })
  })
})

describe('swayOffset', () => {
  it('is zero at t=0 and periodic', () => {
    expect(swayOffset(0, 2.2, 5)).toBe(0)
    expect(swayOffset(5, 2.2, 5)).toBeCloseTo(0)
    expect(swayOffset(1.25, 2.2, 5)).toBeCloseTo(2.2)
    expect(swayOffset(3.75, 2.2, 5)).toBeCloseTo(-2.2)
  })

  it('never exceeds its amplitude', () => {
    for (let t = 0; t < 10; t += 0.1) {
      expect(Math.abs(swayOffset(t, 3, 4))).toBeLessThanOrEqual(3 + 1e-9)
    }
  })
})
