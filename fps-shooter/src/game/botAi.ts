/**
 * Soldier-bot brain (spec art_08v4uNOl, Этап-2): a pure
 * patrol → combat → search FSM.
 *
 * Detection = vision cone + distance + line of sight. In combat the bot
 * fires with the difficulty's accuracy after a reaction delay; on losing
 * sight it holds the last known position for MEMORY_SECONDS, then searches
 * there for SEARCH_SECONDS before giving up back to patrol.
 *
 * No THREE imports — everything runs headless in tests.
 */

import type { DifficultyProfile } from './difficulty'

export type BotStateName = 'patrol' | 'combat' | 'search'

export interface Vec2 {
  x: number
  z: number
}

/** Half-angle of the bot vision cone, radians (±45°). */
export const BOT_FOV = Math.PI / 2
/** Distance at which a bot detects the player, world units. */
export const BOT_VIEW_DISTANCE = 25
/** Combat memory: seconds of lost sight before switching to search. */
export const MEMORY_SECONDS = 2.5
/** Search give-up time, seconds. */
export const SEARCH_SECONDS = 6
/** Bot fire interval while in combat, seconds. */
export const BOT_FIRE_INTERVAL = 1.1

export interface BotVision {
  distance: number
  /** Signed angle between the bot facing and the player direction, radians. */
  angle: number
  playerAlive: boolean
  /** True when cover blocks the sight line. */
  blocked: boolean
  /** Player position at this instant — recorded as the last known one. */
  playerPos: Vec2
}

export interface BotBrain {
  state: BotStateName
  /** Seconds since the player was last seen (0 while visible). */
  sinceSeen: number
  /** Countdown before the first shot after (re)detection. */
  reactionLeft: number
  /** Remaining search time. */
  searchLeft: number
  lastKnown: Vec2 | null
}

export function createBotBrain(): BotBrain {
  return { state: 'patrol', sinceSeen: 0, reactionLeft: 0, searchLeft: 0, lastKnown: null }
}

export function canSee(vision: BotVision): boolean {
  return (
    vision.playerAlive &&
    !vision.blocked &&
    vision.distance <= BOT_VIEW_DISTANCE &&
    Math.abs(vision.angle) <= BOT_FOV / 2
  )
}

/** Advances the FSM one frame; pure — takes and returns a brain. */
export function updateBotBrain(
  brain: BotBrain,
  vision: BotVision,
  dt: number,
  reactionTime: number,
): BotBrain {
  const seen = canSee(vision)
  if (brain.state === 'patrol') {
    if (!seen) return brain
    return {
      state: 'combat',
      sinceSeen: 0,
      reactionLeft: reactionTime,
      searchLeft: 0,
      lastKnown: { ...vision.playerPos },
    }
  }
  if (brain.state === 'combat') {
    const sinceSeen = seen ? 0 : brain.sinceSeen + dt
    const reactionLeft = Math.max(0, brain.reactionLeft - dt)
    // Memory exceeded while blind: drop to search at the last known spot.
    if (!seen && sinceSeen >= MEMORY_SECONDS) {
      return { ...brain, state: 'search', sinceSeen, searchLeft: SEARCH_SECONDS, reactionLeft }
    }
    return {
      ...brain,
      sinceSeen,
      reactionLeft,
      lastKnown: seen ? { ...vision.playerPos } : brain.lastKnown,
    }
  }
  // search: re-detection re-enters combat with a fresh reaction delay.
  if (seen) {
    return {
      state: 'combat',
      sinceSeen: 0,
      reactionLeft: reactionTime,
      searchLeft: 0,
      lastKnown: { ...vision.playerPos },
    }
  }
  const searchLeft = brain.searchLeft - dt
  if (searchLeft <= 0) {
    return { state: 'patrol', sinceSeen: 0, reactionLeft: 0, searchLeft: 0, lastKnown: null }
  }
  return { ...brain, searchLeft }
}

export interface BotShot {
  hit: boolean
  damage: number
}

/** Rolls one bot shot against the difficulty accuracy. Pure via `rand`. */
export function resolveBotShot(rand: () => number, difficulty: DifficultyProfile): BotShot {
  const hit = rand() < difficulty.accuracy
  return { hit, damage: hit ? difficulty.damage : 0 }
}

/** Deterministic patrol ring around the home point. */
export function makeWaypoints(homeX: number, homeZ: number, count: number, seed: number): Vec2[] {
  const points: Vec2[] = []
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + seed * 0.9
    const radius = 3 + ((seed + i) % 3)
    points.push({ x: homeX + Math.cos(angle) * radius, z: homeZ + Math.sin(angle) * radius })
  }
  return points
}

export interface Box2 {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/** 2D segment vs AABB (slab method): true when the sight line enters the box. */
export function segmentHitsBox(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: Box2,
): boolean {
  const dx = bx - ax
  const dz = bz - az
  let tMin = 0
  let tMax = 1
  const axes: readonly (readonly [number, number, number, number])[] = [
    [ax, dx, box.minX, box.maxX],
    [az, dz, box.minZ, box.maxZ],
  ]
  for (const [p, d, min, max] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (p < min || p > max) return false
      continue
    }
    let t1 = (min - p) / d
    let t2 = (max - p) / d
    if (t1 > t2) {
      const tmp = t1
      t1 = t2
      t2 = tmp
    }
    tMin = Math.max(tMin, t1)
    tMax = Math.min(tMax, t2)
    if (tMin > tMax) return false
  }
  return true
}

/** True when cover stands on the sight line. */
export function losBlocked(from: Vec2, to: Vec2, boxes: readonly Box2[]): boolean {
  return boxes.some((b) => segmentHitsBox(from.x, from.z, to.x, to.z, b))
}
