import { describe, expect, it } from 'vitest'
import { createTerrainState, generateIsland } from '../src/game/terrain'
import { scatterObjects } from '../src/game/objects'
import { createInitialState, tickState, type GameState } from '../src/game/gameState'
import {
  SAVE_KEY,
  GodSimSaveManager,
  deserializeWorld,
  parseSave,
  serializeWorld,
} from '../src/game/save'

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>()
  readonly length = 0
  clear(): void {
    this.map.clear()
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }
  key(_index: number): string | null {
    return null
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
}

function sampleWorld(): { terrain: ReturnType<typeof createTerrainState>; objects: ReturnType<typeof scatterObjects>['objects']; state: GameState } {
  const terrain = createTerrainState()
  generateIsland(terrain, 7)
  const { objects } = scatterObjects(terrain, [], 'tree', 64, 64, 12, 5, () => 0.42)
  const state = { ...createInitialState(), faith: 17.5, population: 3, epoch: 2 }
  return { terrain, objects, state }
}

describe('save round trip (godsim:save1)', () => {
  it('restores terrain, objects and state exactly', () => {
    const { terrain, objects, state } = sampleWorld()
    const raw = JSON.stringify(serializeWorld(terrain, objects, state))

    const save = parseSave(raw)
    expect(save).not.toBeNull()
    const world = deserializeWorld(save!)

    expect(world.terrain.size).toBe(terrain.size)
    for (let i = 0; i < terrain.heights.length; i += 1) {
      // Heights round-trip through 2-decimal rounding.
      expect(Math.abs(world.terrain.heights[i]! - terrain.heights[i]!)).toBeLessThan(0.011)
    }
    expect(world.objects).toEqual(objects)
    expect(world.state.faith).toBe(state.faith)
    expect(world.state.population).toBe(state.population)
    expect(world.state.epoch).toBe(state.epoch)
    // Time of day survives the trip.
    const reTick = tickState(world.state, 5)
    expect(reTick.timeOfDay).toBeCloseTo(tickState(state, 5).timeOfDay, 3)
  })

  it('persists under the godsim:save1 key and loads it back', () => {
    const storage = new MemoryStorage()
    const manager = new GodSimSaveManager(storage)
    const { terrain, objects, state } = sampleWorld()

    expect(manager.save(terrain, objects, state)).toBe(true)
    expect(storage.getItem(SAVE_KEY)).not.toBeNull()

    const loaded = manager.load()
    expect(loaded).not.toBeNull()
    expect(loaded!.state.faith).toBe(state.faith)
    expect(loaded!.objects.length).toBe(objects.length)
    expect(manager.hasSave()).toBe(true)
  })

  it('rejects corrupted saves', () => {
    expect(parseSave('not json')).toBeNull()
    expect(parseSave(JSON.stringify({ version: 99 }))).toBeNull()
    const manager = new GodSimSaveManager(new MemoryStorage())
    expect(manager.load()).toBeNull()
  })
})
