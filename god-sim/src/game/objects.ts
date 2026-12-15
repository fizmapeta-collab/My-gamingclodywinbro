/**
 * Decorations (forest, stones) as pure placement logic over the terrain.
 * Water reacts to sculpting: objects standing on land that sank below sea
 * level are pruned, and new objects never grow under water.
 */
import { SEA_LEVEL, heightAtWorld, type TerrainState } from './terrain'

export type ObjectType = 'tree' | 'stone'

export interface WorldObject {
  readonly type: ObjectType
  readonly x: number
  readonly z: number
}

export function isUnderwater(height: number, seaLevel: number = SEA_LEVEL): boolean {
  return height <= seaLevel
}

/** Deterministic scatter of `count` objects inside a radius, land only. */
export function scatterObjects(
  t: TerrainState,
  objects: readonly WorldObject[],
  type: ObjectType,
  cx: number,
  cz: number,
  radius: number,
  count: number,
  rng: () => number,
): { objects: WorldObject[]; added: WorldObject[] } {
  const result = [...objects]
  const added: WorldObject[] = []
  const maxAttempts = count * 30
  for (let attempt = 0; attempt < maxAttempts && added.length < count; attempt += 1) {
    const angle = rng() * Math.PI * 2
    const r = Math.sqrt(rng()) * radius
    const x = cx + Math.cos(angle) * r
    const z = cz + Math.sin(angle) * r
    if (isUnderwater(heightAtWorld(t, x, z))) continue
    const obj: WorldObject = { type, x, z }
    result.push(obj)
    added.push(obj)
  }
  return { objects: result, added }
}

/**
 * Removes objects whose terrain sank below sea level (brush reaction of
 * the world to sculpting). Returns the survivors and how many drowned.
 */
export function pruneSubmerged(
  objects: readonly WorldObject[],
  t: TerrainState,
  seaLevel: number = SEA_LEVEL,
): { objects: WorldObject[]; removed: number } {
  const kept: WorldObject[] = []
  let removed = 0
  for (const o of objects) {
    if (isUnderwater(heightAtWorld(t, o.x, o.z), seaLevel)) {
      removed += 1
    } else {
      kept.push(o)
    }
  }
  return { objects: kept, removed }
}
