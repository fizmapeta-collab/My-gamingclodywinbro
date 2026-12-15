import { describe, expect, it } from 'vitest'
import {
  bravoSpawns,
  collidersForMap,
  MAP_ORDER,
  MAPS,
  symmetricBoxes,
  type MapDef,
} from '../src/game/maps'
import { PLAYER_RADIUS } from '../src/game/player'

const ALL: readonly MapDef[] = MAP_ORDER.map((id) => MAPS[id])

describe('maps', () => {
  it('ships three distinct maps', () => {
    expect(MAP_ORDER).toHaveLength(3)
    expect(new Set(MAP_ORDER).size).toBe(3)
    for (const def of ALL) expect(def.label.length).toBeGreaterThan(0)
  })

  it('has a point-symmetric box layout (every box has its 180° twin)', () => {
    for (const def of ALL) {
      const boxes = symmetricBoxes(def)
      for (const box of boxes) {
        const twin = boxes.find((b) => b.x === -box.x && b.z === -box.z && b.w === box.w && b.h === box.h && b.d === box.d)
        expect(twin, `map ${def.id}: box at (${box.x}, ${box.z}) has no twin`).toBeDefined()
      }
    }
  })

  it('mirrors team spawns through the center (spawn coordinate test)', () => {
    for (const def of ALL) {
      expect(def.alphaSpawns.length).toBeGreaterThanOrEqual(4)
      const bravo = bravoSpawns(def)
      expect(bravo).toHaveLength(def.alphaSpawns.length)
      bravo.forEach(([x, z], i) => {
        const [ax, az] = def.alphaSpawns[i] as [number, number]
        expect(x).toBe(-ax)
        expect(z).toBe(-az)
      })
    }
  })

  it('keeps spawns clear of geometry and inside bounds', () => {
    for (const def of ALL) {
      const colliders = collidersForMap(def)
      const limit = def.size / 2
      for (const [x, z] of [...def.alphaSpawns, ...bravoSpawns(def)]) {
        expect(Math.abs(x)).toBeLessThan(limit)
        expect(Math.abs(z)).toBeLessThan(limit)
        for (const c of colliders) {
          const clearX = x + PLAYER_RADIUS < c.minX || x - PLAYER_RADIUS > c.maxX
          const clearZ = z + PLAYER_RADIUS < c.minZ || z - PLAYER_RADIUS > c.maxZ
          expect(clearX || clearZ, `map ${def.id}: spawn (${x}, ${z}) inside a collider`).toBe(true)
        }
      }
    }
  })

  it('places every sniper spot on a walkable box top', () => {
    for (const def of ALL) {
      expect(def.snipers.length).toBeGreaterThanOrEqual(2)
      const boxes = symmetricBoxes(def)
      for (const spot of def.snipers) {
        const perch = boxes.find(
          (b) =>
            spot.x > b.x - b.w / 2 && spot.x < b.x + b.w / 2 &&
            spot.z > b.z - b.d / 2 && spot.z < b.z + b.d / 2 &&
            Math.abs((b.y ?? 0) + b.h - spot.y) < 1e-9,
        )
        expect(perch, `map ${def.id}: sniper spot (${spot.x}, ${spot.z}) is not on a box top`).toBeDefined()
      }
    }
  })

  it('builds one collider per symmetric box', () => {
    for (const def of ALL) expect(collidersForMap(def)).toHaveLength(symmetricBoxes(def).length)
  })
})
