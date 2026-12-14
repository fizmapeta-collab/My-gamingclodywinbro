import { SAVE_VERSION, validateSaveData, type SaveData } from './types'

const STORAGE_KEY = 'shards-of-the-sky:save'

/**
 * Persistence boundary for the game. All storage access lives here so the
 * rest of the core never touches localStorage directly.
 */
export class SaveManager {
  private readonly storage: Storage | null

  constructor(storage: Storage | null = defaultStorage()) {
    this.storage = storage
  }

  load(): SaveData | null {
    if (!this.storage) return null
    try {
      const raw = this.storage.getItem(STORAGE_KEY)
      if (raw === null) return null
      return validateSaveData(JSON.parse(raw))
    } catch {
      // Corrupted or unreadable save — treat as no save rather than crash.
      return null
    }
  }

  save(data: SaveData): boolean {
    if (!this.storage) return false
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify({ ...data, version: SAVE_VERSION }))
      return true
    } catch {
      // Quota or serialization failure — surface as a failed save.
      return false
    }
  }

  clear(): void {
    if (!this.storage) return
    try {
      this.storage.removeItem(STORAGE_KEY)
    } catch {
      // Nothing to recover — clearing is best-effort.
    }
  }
}

/** Safe localStorage access; null in embedded/headless browsers without it. */
export function defaultStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    // Some embedded browsers throw on localStorage access.
    return null
  }
}
