/**
 * Persistence for the fps-shooter (spec art_08v4uNOl), following the
 * god-sim save pattern: pure serialize/parse + a manager with an
 * injectable Storage for headless tests. Key `fps:save1`, versioned
 * schema — Этап-3 extends it with the profile (currency, skins,
 * settings) and migrates v1 saves in place.
 */

import { createInventory, DEFAULT_SKIN, type Inventory } from './shop'
import type { WeaponId } from './weapons'

export const SAVE_KEY = 'fps:save1'
/** v1 — Этап-0 (player pose + weapon); v2 — adds the profile. */
export const SAVE_VERSION = 2

export type Difficulty = 'rookie' | 'veteran' | 'hardcore'

export const DIFFICULTY_ORDER: readonly Difficulty[] = ['rookie', 'veteran', 'hardcore']

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  rookie: 'Новичок',
  veteran: 'Ветеран',
  hardcore: 'Хардкор',
}

export interface PlayerSave {
  x: number
  z: number
  yaw: number
  pitch: number
}

export interface ProfileSave extends Inventory {
  difficulty: Difficulty
  /** Look-stick multiplier, 0.4..2.5. */
  sensitivity: number
  sound: boolean
}

export function createProfile(): ProfileSave {
  return { ...createInventory(), difficulty: 'rookie', sensitivity: 1, sound: true }
}

export interface FpsSave {
  version: number
  player: PlayerSave
  /** Index into WEAPON_ORDER. */
  weapon: number
  ammo: number
  profile: ProfileSave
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

function isWeaponId(v: unknown): v is WeaponId {
  return typeof v === 'string' && v in DEFAULT_SKIN
}

function parseProfile(v: unknown): ProfileSave | null {
  if (!isRecord(v)) return null
  const profile = createProfile()
  if (typeof v.currency === 'number' && Number.isFinite(v.currency)) profile.currency = v.currency
  if (Array.isArray(v.owned)) profile.owned = v.owned.filter((s): s is string => typeof s === 'string')
  if (isRecord(v.equipped)) {
    for (const [weapon, skin] of Object.entries(v.equipped)) {
      if (isWeaponId(weapon) && typeof skin === 'string') profile.equipped[weapon] = skin
    }
  }
  if (typeof v.cases === 'number' && Number.isFinite(v.cases)) profile.cases = v.cases
  if (typeof v.difficulty === 'string' && DIFFICULTY_ORDER.includes(v.difficulty as Difficulty)) {
    profile.difficulty = v.difficulty as Difficulty
  }
  if (typeof v.sensitivity === 'number' && Number.isFinite(v.sensitivity)) {
    profile.sensitivity = Math.min(2.5, Math.max(0.4, v.sensitivity))
  }
  if (typeof v.sound === 'boolean') profile.sound = v.sound
  return profile
}

/** Validates raw JSON (v2); null for corrupted or wrong-shape saves. */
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
  const profile = parseProfile(parsed.profile)
  if (!profile) return null
  return { version: SAVE_VERSION, player, weapon, ammo, profile }
}

/**
 * Upgrades a v1 record (Этап-0: player pose + weapon, no profile) to
 * v2 with a default profile. Non-v1 input passes through untouched —
 * parseSave is the one to reject it.
 */
export function migrateV1(record: Record<string, unknown>): Record<string, unknown> {
  if (record.version !== 1) return record
  return { ...record, version: SAVE_VERSION, profile: createProfile() }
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
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return null
      }
      if (!isRecord(parsed)) return null
      const migrated = migrateV1(parsed)
      return parseSave(JSON.stringify(migrated))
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
