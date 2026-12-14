/** Game-wide shared types. */

export type GamePhase = 'menu' | 'playing' | 'paused' | 'dead' | 'victory' | 'credits'

export interface SaveData {
  /** Schema version — bump when the shape changes and migrate on load. */
  version: number
  chapter: number
  checkpoint: string
  health: number
  maxHealth: number
  collectedShards: number
  /** Milliseconds since epoch of the last autosave. */
  savedAt: number
}

export const SAVE_VERSION = 1

export function createInitialSave(): SaveData {
  return {
    version: SAVE_VERSION,
    chapter: 1,
    checkpoint: 'lighthouse-start',
    health: 100,
    maxHealth: 100,
    collectedShards: 0,
    savedAt: 0,
  }
}

/** Validates unknown parsed data against the SaveData shape. Returns null if invalid. */
export function validateSaveData(data: unknown): SaveData | null {
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (d.version !== SAVE_VERSION) return null
  if (typeof d.chapter !== 'number' || d.chapter < 1) return null
  if (typeof d.checkpoint !== 'string' || d.checkpoint.length === 0) return null
  if (typeof d.health !== 'number' || d.health < 0) return null
  if (typeof d.maxHealth !== 'number' || d.maxHealth <= 0) return null
  if (typeof d.collectedShards !== 'number' || d.collectedShards < 0) return null
  if (typeof d.savedAt !== 'number') return null
  return {
    version: d.version,
    chapter: d.chapter,
    checkpoint: d.checkpoint,
    health: d.health,
    maxHealth: d.maxHealth,
    collectedShards: d.collectedShards,
    savedAt: d.savedAt,
  }
}
