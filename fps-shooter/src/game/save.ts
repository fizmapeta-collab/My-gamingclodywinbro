/**
 * Persistence for the fps-shooter (spec art_08v4uNOl, Этап-0), following
 * the god-sim save pattern: pure serialize/parse + a manager with an
 * injectable Storage for headless tests. Key `fps:save1`, versioned
 * schema — later stages extend by bumping SAVE_VERSION and adding fields.
 */

export const SAVE_KEY = 'fps:save1'
export const SAVE_VERSION = 1

export interface PlayerSave {
  x: number
  z: number
  yaw: number
  pitch: number
}

export interface FpsSave {
  version: number
  player: PlayerSave
  /** Index into WEAPON_ORDER. */
  weapon: number
  ammo: number
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function parsePlayer(v: unknown): PlayerSave | null {
  if (!isRecord(v)) return null
  const { x, z, yaw, pitch } = v
  if (
    typeof x !== 'number' || typeof z !== 'number' ||
    typeof yaw !== 'number' || typeof pitch !== 'number' ||
    !Number.isFinite(x) || !Number.isFinite(z) ||
    !Number.isFinite(yaw) || !Number.isFinite(pitch)
  ) {
    return null
  }
  return { x, z, yaw, pitch }
}

/** Validates raw JSON; null for corrupted or wrong-shape saves. */
export function parseSave(raw: string): FpsSave | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  if (parsed.version !== SAVE_VERSION) return null
  const player = parsePlayer(parsed.player)
  if (!player) return null
  const { weapon, ammo } = parsed
  if (typeof weapon !== 'number' || typeof ammo !== 'number') return null
  return { version: SAVE_VERSION, player, weapon, ammo }
}

/** Safe localStorage access; null in embedded/headless browsers without it. */
export function defaultStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

export class FpsSaveManager {
  private readonly storage: Storage | null

  constructor(storage: Storage | null = defaultStorage()) {
    this.storage = storage
  }

  save(save: Omit<FpsSave, 'version'>): boolean {
    if (!this.storage) return false
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify({ ...save, version: SAVE_VERSION }))
      return true
    } catch {
      // Quota or serialization failure — surface as a failed save.
      return false
    }
  }

  load(): FpsSave | null {
    if (!this.storage) return null
    try {
      const raw = this.storage.getItem(SAVE_KEY)
      if (raw === null) return null
      return parseSave(raw)
    } catch {
      return null
    }
  }

  clear(): void {
    if (!this.storage) return
    try {
      this.storage.removeItem(SAVE_KEY)
    } catch {
      // Best-effort clear.
    }
  }

  hasSave(): boolean {
    return this.load() !== null
  }
}
