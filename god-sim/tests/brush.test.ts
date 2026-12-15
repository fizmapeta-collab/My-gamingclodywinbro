import { describe, expect, it } from 'vitest'
import {
  GRID_SIZE,
  MAX_HEIGHT,
  MIN_HEIGHT,
  applyHeightBrush,
  applyWaterBrush,
  createTerrainState,
  generateIsland,
  heightAt,
} from '../src/game/terrain'
import { pruneSubmerged, scatterObjects } from '../src/game/objects'

function islandTerrain(): ReturnType<typeof createTerrainState> {
  const t = createTerrainState(GRID_SIZE)
  generateIsland(t, 7)
  return t
}

/** Sequential deterministic RNG for scatter tests. */
function seqRng(): () => number {
  let x = 123456789
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648
    return x / 2147483648
  }
}

describe('god brush math', () => {
  it('raises heights inside the radius and leaves cells outside unchanged', () => {
    const t = islandTerrain()
    const before = Float32Array.from(t.heights)
    const cx = 64
    const cz = 64
    const radius = 6

    const changed = applyHeightBrush(t, cx, cz, radius, 2)

    expect(changed).toBeGreaterThan(0)
    let changedCount = 0
    for (let gz = 0; gz < t.size; gz += 1) {
      for (let gx = 0; gx < t.size; gx += 1) {
        const i = gz * t.size + gx
        const h0 = before[i]
        const h1 = t.heights[i]
        if (h0 === undefined || h1 === undefined) continue
        const dist = Math.hypot(gx - cx, gz - cz)
        if (dist <= radius) {
          // Non-degenerate cells move up; falloff reaches zero at the edge.
          if (h1 !== h0) {
            changedCount += 1
            expect(h1).toBeGreaterThan(h0)
          }
        } else {
          expect(h1).toBe(h0)
        }
      }
    }
    expect(changedCount).toBe(changed)
  })

  it('lowers heights with the same radius guarantee', () => {
    const t = islandTerrain()
    const before = Float32Array.from(t.heights)
    applyHeightBrush(t, 64, 64, 5, -1.5)
    const center = heightAt(t, 64, 64)
    expect(center).toBeLessThan(before[64 * t.size + 64] ?? 0)
    // Far corner untouched.
    const corner = before[0]
    expect(heightAt(t, 0, 0)).toBe(corner)
  })

  it('clamps heights to the terrain range', () => {
    const t = islandTerrain()
    applyHeightBrush(t, 64, 64, 10, 100)
    for (const h of t.heights) {
      expect(h).toBeLessThanOrEqual(MAX_HEIGHT)
      expect(h).toBeGreaterThanOrEqual(MIN_HEIGHT)
    }
  })

  it('water brush digs a pond below sea level at the center', () => {
    const t = islandTerrain()
    const before = heightAt(t, 64, 64)
    const changed = applyWaterBrush(t, 64, 64, 6)
    expect(changed).toBeGreaterThan(0)
    expect(heightAt(t, 64, 64)).toBeLessThan(before)
    expect(heightAt(t, 64, 64)).toBeLessThanOrEqual(0)
  })

  it('forest never grows under water and drowned trees are pruned', () => {
    const t = islandTerrain()
    // World coordinates: the island heart is at the world origin.
    const { added } = scatterObjects(t, [], 'tree', 0, 0, 6, 8, seqRng())
    expect(added.length).toBeGreaterThan(0)
    for (const o of added) {
      expect(heightAt(t, ...toGrid(t, o.x, o.z))).toBeGreaterThan(0)
    }

    // Sinking the land under a forest drowns every tree in it. Flat ground
    // keeps the flood arithmetic exact: the brush lowers each tree cell by
    // more than the base height of 2.
    const flat = createTerrainState(GRID_SIZE)
    flat.heights.fill(2)
    const { objects: flatTrees } = scatterObjects(flat, [], 'tree', 0, 0, 4, 8, seqRng())
    expect(flatTrees.length).toBe(8)
    applyHeightBrush(flat, 64, 64, 12, -10)
    const pruned = pruneSubmerged(flatTrees, flat)
    expect(pruned.removed).toBe(8)
    expect(pruned.objects.length).toBe(0)
  })
})

function toGrid(
  t: ReturnType<typeof createTerrainState>,
  x: number,
  z: number,
): [number, number] {
  const gx = Math.round((x / 64 + 0.5) * (t.size - 1))
  const gz = Math.round((z / 64 + 0.5) * (t.size - 1))
  return [gx, gz]
}
