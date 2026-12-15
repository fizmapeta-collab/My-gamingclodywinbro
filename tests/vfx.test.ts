import { describe, it, expect } from 'vitest'
import { CameraFX, cappedDpr, CombatVfx, DESKTOP_PERF, DissolveEffect, GroundSlam, MOBILE_PERF, ParticlePool, selectPerfProfile } from '../src/world/vfx'
import * as THREE from 'three'

/** Deterministic RNG: a fixed LCG so shake tests never flake. */
function seededRng(seed = 42): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

describe('ParticlePool', () => {
  it('spawns into a ring buffer without allocations and reports life', () => {
    const pool = new ParticlePool(4)
    pool.spawn(0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1)
    pool.spawn(1, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1)
    expect(pool.recount()).toBe(2)
    // Overflow: the oldest slot is recycled, capacity never grows.
    for (let i = 0; i < 10; i++) pool.spawn(i, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1)
    expect(pool.recount()).toBe(4)
    expect(pool.capacity).toBe(4)
  })

  it('integrates motion and gravity in place', () => {
    const pool = new ParticlePool(2)
    pool.spawn(0, 10, 0, 2, 0, 0, 2, 1, 1, 1, 1, 5)
    pool.tick(0.5)
    expect(pool.positions[0]).toBeCloseTo(1)
    expect(pool.positions[1]).toBeCloseTo(10 - 5 * 0.25) // vy dropped by g*dt
    expect(pool.lifeFrac[0]).toBeCloseTo(0.75)
  })

  it('kills particles when their life runs out', () => {
    const pool = new ParticlePool(2)
    pool.spawn(0, 0, 0, 0, 0, 0, 0.5, 1, 1, 1, 1)
    expect(pool.tick(0.25)).toBe(true)
    expect(pool.tick(0.25)).toBe(false)
    expect(pool.recount()).toBe(0)
    expect(pool.sizes[0]).toBe(0)
  })
})

describe('CameraFX', () => {
  it('freezes the sim during hit-stop, then recovers', () => {
    const fx = new CameraFX()
    expect(fx.timeScale).toBe(1)
    fx.hitStop(0.2)
    fx.tick(0.1)
    expect(fx.timeScale).toBe(0)
    fx.tick(0.15)
    expect(fx.timeScale).toBe(1)
  })

  it('keeps the longest hit-stop when effects overlap', () => {
    const fx = new CameraFX()
    fx.hitStop(0.1)
    fx.hitStop(0.4)
    fx.tick(0.2)
    expect(fx.timeScale).toBe(0)
    fx.tick(0.25)
    expect(fx.timeScale).toBe(1)
  })

  it('decays shake to zero with a deterministic rng', () => {
    const fx = new CameraFX()
    const rng = seededRng()
    fx.shake(0.5, 1)
    fx.tick(0.5, rng)
    expect(Math.abs(fx.offsetX)).toBeGreaterThan(0)
    expect(Math.abs(fx.offsetX)).toBeLessThanOrEqual(0.5)
    fx.tick(0.5, rng)
    fx.tick(0.5, rng)
    expect(fx.offsetX).toBe(0)
    expect(fx.offsetY).toBe(0)
  })

  it('is deterministic for the same rng sequence', () => {
    const run = (): { x: number; y: number } => {
      const fx = new CameraFX()
      const rng = seededRng(7)
      fx.shake(1, 1)
      fx.tick(0.3, rng)
      return { x: fx.offsetX, y: fx.offsetY }
    }
    expect(run()).toEqual(run())
  })
})

describe('GroundSlam', () => {
  const config = { interval: 2, radius: 3, damage: 18, warn: 1 }

  it('telegraphs, then strikes only when the player stayed inside', () => {
    const slam = new GroundSlam(config)
    const playerPos = new THREE.Vector3(10, 0, 10)
    const hits: number[] = []
    // Cooldown burns down; the zone locks onto the player's position.
    slam.tick(2, playerPos, undefined, (d) => hits.push(d))
    expect(slam.phase).toBe('warn')
    // The player runs out of the zone before the strike lands.
    playerPos.set(20, 0, 20)
    slam.tick(1, playerPos, undefined, (d) => hits.push(d))
    expect(hits).toEqual([])
    // Back to cooldown; the next cycle starts fresh.
    expect(slam.phase).toBe('cool')
  })

  it('damages a player who remains in the zone', () => {
    const slam = new GroundSlam(config)
    const playerPos = new THREE.Vector3(0, 0, 0)
    const hits: number[] = []
    slam.tick(2, playerPos, undefined, (d) => hits.push(d))
    slam.tick(1, playerPos, undefined, (d) => hits.push(d))
    expect(hits).toEqual([18])
  })
})

describe('DissolveEffect', () => {
  it('drives uProgress from 0 to 1 over its duration', () => {
    const target = { uniforms: { uProgress: { value: 0 } } }
    const effect = new DissolveEffect([target], 1)
    expect(effect.tick(0.5)).toBe(false)
    expect(target.uniforms.uProgress.value).toBeCloseTo(0.5)
    expect(effect.tick(0.5)).toBe(true)
    expect(target.uniforms.uProgress.value).toBe(1)
  })
})

describe('cappedDpr', () => {
  it('clamps the device pixel ratio for mobile GPUs', () => {
    expect(cappedDpr(3.5)).toBe(2)
    expect(cappedDpr(1.5)).toBe(1.5)
    expect(cappedDpr(0.5)).toBe(1)
  })
})

describe('trail emitters are removed (owner request, 2026-12-15)', () => {
  it('exposes no run or swing trail emitters on the VFX engine', () => {
    const camera = new THREE.PerspectiveCamera()
    const sink = { spawnDamageNumber: () => {} }
    const vfx = new CombatVfx(camera, sink)
    expect((vfx as unknown as Record<string, unknown>)['swingTrail']).toBeUndefined()
    expect((vfx as unknown as Record<string, unknown>)['runTrail']).toBeUndefined()
    expect('swingTrail' in vfx).toBe(false)
    expect('runTrail' in vfx).toBe(false)
  })
})

describe('selectPerfProfile', () => {
  it('gives touch-first and mobile-UA devices the mobile profile', () => {
    expect(selectPerfProfile(true, 0, 'x')).toBe(MOBILE_PERF)
    expect(selectPerfProfile(false, 5, 'x')).toBe(MOBILE_PERF)
    expect(selectPerfProfile(false, 0, 'Mozilla/5.0 (Linux; Android 14)')).toBe(MOBILE_PERF)
    expect(selectPerfProfile(false, 0, 'iPhone')).toBe(MOBILE_PERF)
  })

  it('gives desktop browsers the desktop profile', () => {
    expect(selectPerfProfile(false, 0, 'Mozilla/5.0 (X11; Linux x86_64)')).toBe(DESKTOP_PERF)
  })

  it('keeps the mobile profile cheaper than desktop on every axis', () => {
    expect(MOBILE_PERF.dprCap).toBeLessThan(DESKTOP_PERF.dprCap)
    expect(MOBILE_PERF.bloomScale).toBeLessThan(DESKTOP_PERF.bloomScale)
    expect(MOBILE_PERF.ssao).toBe(false)
    expect(DESKTOP_PERF.ssao).toBe(true)
    expect(MOBILE_PERF.softShadows).toBe(false)
    expect(DESKTOP_PERF.softShadows).toBe(true)
  })
})
