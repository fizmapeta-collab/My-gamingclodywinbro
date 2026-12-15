/**
 * Persistence for the god-sim world: terrain heights, decorations, game
 * state. Key `godsim:save1`. Serialization/validation is pure; storage
 * access lives in GodSimSaveManager with an injectable Storage so tests
 * run headlessly.
 */
import type { GameState } from './gameState'
import type { WorldObject, ObjectType } from './objects'
import { createTerrainState, type TerrainState } from './terrain'

export const SAVE_KEY = 'godsim:save1'
export const SAVE_VERSION = 1
/** Heights round-trip through JSON rounded to 2 decimals. */
const HEIGHT_PRECISION = 100

export interface GodSimSave {
  version: number
  size: number
  heights: number[]
  objects: WorldObject[]
  state: GameState
}

export interface SavedWorld {
  terrain: TerrainState
  objects: WorldObject[]
  state: GameState
}

export function serializeWorld(
  terrain: TerrainState,
  objects: readonly WorldObject[],
  state: GameState,
): GodSimSave {
  return {
    version: SAVE_VERSION,
    size: terrain.size,
    heights: Array.from(terrain.heights, (h) => Math.round(h * HEIGHT_PRECISION) / HEIGHT_PRECISION),
    objects: objects.map((o) => ({ ...o })),
    state: {
      resources: { ...state.resources },
      faith: state.faith,
      population: state.population,
      epoch: state.epoch,
      timeOfDay: state.timeOfDay,
    },
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function parseResources(v: unknown): GameState['resources'] | null {
  if (!isRecord(v)) return null
  const { wood, stone, food } = v
  if (typeof wood !== 'number' || typeof stone !== 'number' || typeof food !== 'number') return null
  return { wood, stone, food }
}

function parseState(v: unknown): GameState | null {
  if (!isRecord(v)) return null
  const resources = parseResources(v.resources)
  const { faith, population, epoch, timeOfDay } = v
  if (!resources) return null
  if (
    typeof faith !== 'number' ||
    typeof population !== 'number' ||
    typeof epoch !== 'number' ||
    typeof timeOfDay !== 'number'
  ) {
    return null
  }
  return { resources, faith, population, epoch, timeOfDay }
}

function parseObjects(v: unknown): WorldObject[] | null {
  if (!Array.isArray(v)) return null
  const out: WorldObject[] = []
  for (const item of v) {
    if (!isRecord(item)) return null
    const { type, x, z } = item
    if ((type !== 'tree' && type !== 'stone') || typeof x !== 'number' || typeof z !== 'number') return null
    out.push({ type: type as ObjectType, x, z })
  }
  return out
}

/** Validates raw JSON; null for corrupted or wrong-shape saves. */
export function parseSave(raw: string): GodSimSave | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  if (parsed.version !== SAVE_VERSION) return null
  const { size, heights, objects, state } = parsed
  if (typeof size !== 'number' || size < 2 || size > 1024) return null
  if (!Array.isArray(heights) || heights.length !== size * size) return null
  if (!heights.every((h) => typeof h === 'number' && Number.isFinite(h))) return null
  const parsedObjects = parseObjects(objects)
  const parsedState = parseState(state)
  if (!parsedObjects || !parsedState) return null
  return { version: SAVE_VERSION, size, heights, objects: parsedObjects, state: parsedState }
}

/** Rebuilds a live world from a validated save. */
export function deserializeWorld(save: GodSimSave): SavedWorld {
  const terrain = createTerrainState(save.size)
  terrain.heights.set(save.heights)
  return { terrain, objects: save.objects, state: save.state }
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

export class GodSimSaveManager {
  private readonly storage: Storage | null

  constructor(storage: Storage | null = defaultStorage()) {
    this.storage = storage
  }

  save(terrain: TerrainState, objects: readonly WorldObject[], state: GameState): boolean {
    if (!this.storage) return false
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(serializeWorld(terrain, objects, state)))
      return true
    } catch {
      // Quota or serialization failure — surface as a failed save.
      return false
    }
  }

  load(): SavedWorld | null {
    if (!this.storage) return null
    try {
      const raw = this.storage.getItem(SAVE_KEY)
      if (raw === null) return null
      const save = parseSave(raw)
      return save ? deserializeWorld(save) : null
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
