import { describe, it, expect, beforeEach, vi } from 'vitest'
import { SaveManager } from '../src/core/save'
import { createInitialSave, validateSaveData, SAVE_VERSION, type SaveData } from '../src/core/types'

/** Minimal in-memory Storage stand-in. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
}

describe('SaveManager', () => {
  let storage: MemoryStorage

  beforeEach(() => {
    storage = new MemoryStorage()
  })

  it('returns null when no save exists', () => {
    const mgr = new SaveManager(storage)
    expect(mgr.load()).toBeNull()
  })

  it('round-trips a save through write and read', () => {
    const mgr = new SaveManager(storage)
    const data: SaveData = { ...createInitialSave(), chapter: 2, health: 55, savedAt: 1234 }
    expect(mgr.save(data)).toBe(true)
    const loaded = mgr.load()
    expect(loaded).not.toBeNull()
    expect(loaded?.chapter).toBe(2)
    expect(loaded?.health).toBe(55)
    expect(loaded?.savedAt).toBe(1234)
  })

  it('rejects corrupted JSON without throwing', () => {
    storage.setItem('shards-of-the-sky:save', '{not valid json')
    const mgr = new SaveManager(storage)
    expect(mgr.load()).toBeNull()
  })

  it('rejects a save with an unknown schema version', () => {
    storage.setItem('shards-of-the-sky:save', JSON.stringify({ ...createInitialSave(), version: 999 }))
    const mgr = new SaveManager(storage)
    expect(mgr.load()).toBeNull()
  })

  it('rejects a save with wrong field types', () => {
    storage.setItem('shards-of-the-sky:save', JSON.stringify({ ...createInitialSave(), chapter: 'two' }))
    const mgr = new SaveManager(storage)
    expect(mgr.load()).toBeNull()
  })

  it('clear removes the save', () => {
    const mgr = new SaveManager(storage)
    mgr.save(createInitialSave())
    mgr.clear()
    expect(mgr.load()).toBeNull()
  })

  it('is a no-op when storage is unavailable', () => {
    const mgr = new SaveManager(null)
    expect(mgr.save(createInitialSave())).toBe(false)
    expect(mgr.load()).toBeNull()
    expect(() => mgr.clear()).not.toThrow()
  })
})

describe('validateSaveData', () => {
  it('accepts a valid save', () => {
    const valid = validateSaveData(createInitialSave())
    expect(valid).not.toBeNull()
    expect(valid?.version).toBe(SAVE_VERSION)
  })

  it('rejects non-object input', () => {
    expect(validateSaveData(null)).toBeNull()
    expect(validateSaveData(42)).toBeNull()
    expect(validateSaveData('save')).toBeNull()
  })

  it('rejects negative health or shards', () => {
    expect(validateSaveData({ ...createInitialSave(), health: -1 })).toBeNull()
    expect(validateSaveData({ ...createInitialSave(), collectedShards: -3 })).toBeNull()
  })

  it('rejects zero maxHealth', () => {
    expect(validateSaveData({ ...createInitialSave(), maxHealth: 0 })).toBeNull()
  })
})

describe('GameState save policy', () => {
  it('autosaves on newGame and disables Continue only when no save exists', async () => {
    vi.resetModules()
    const { GameState } = await import('../src/core/gameState')
    const mgr = new SaveManager(new MemoryStorage())
    const state = new GameState(mgr)
    expect(state.hasSave()).toBe(false)
    state.newGame()
    expect(state.hasSave()).toBe(true)
    expect(state.phase).toBe('playing')
  })

  it('continueGame restores the persisted run', async () => {
    vi.resetModules()
    const { GameState } = await import('../src/core/gameState')
    const mgr = new SaveManager(new MemoryStorage())
    const state = new GameState(mgr)
    state.newGame()
    state.applyDamage(40)
    state.persist()
    const restored = new GameState(mgr)
    expect(restored.continueGame()).toBe(true)
    expect(restored.run.health).toBe(60)
    expect(restored.phase).toBe('playing')
  })

  it('death stops at health zero and respawn restores it', async () => {
    vi.resetModules()
    const { GameState } = await import('../src/core/gameState')
    const mgr = new SaveManager(new MemoryStorage())
    const state = new GameState(mgr)
    state.newGame()
    state.applyDamage(999)
    expect(state.phase).toBe('dead')
    state.respawnAtCheckpoint()
    expect(state.phase).toBe('playing')
    expect(state.run.health).toBe(state.run.maxHealth)
  })

  it('pause freezes and resume returns to playing', async () => {
    vi.resetModules()
    const { GameState } = await import('../src/core/gameState')
    const mgr = new SaveManager(new MemoryStorage())
    const state = new GameState(mgr)
    state.newGame()
    state.pause()
    expect(state.phase).toBe('paused')
    state.applyDamage(10)
    expect(state.run.health).toBe(100)
    state.resume()
    expect(state.phase).toBe('playing')
  })
})
