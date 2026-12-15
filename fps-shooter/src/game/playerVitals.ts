/**
 * Player vitals (spec art_08v4uNOl, Этап-2): hit points, death and the
 * respawn countdown. Pure — the shell wires it to the HUD and camera.
 */

export const PLAYER_MAX_HP = 100
/** Seconds between death and respawn. */
export const RESPAWN_SECONDS = 3
/** Fixed spawn point of the arena. */
export const SPAWN_POINT = { x: 0, z: 8 } as const

export interface PlayerVitals {
  hp: number
  alive: boolean
  /** Countdown while dead; 0 when alive or ready to respawn. */
  respawnLeft: number
  deaths: number
}

export function createVitals(): PlayerVitals {
  return { hp: PLAYER_MAX_HP, alive: true, respawnLeft: 0, deaths: 0 }
}

/** Applies one hit; reaching zero HP starts the respawn countdown. Pure. */
export function takeDamage(vitals: PlayerVitals, amount: number): PlayerVitals {
  if (!vitals.alive || amount <= 0) return vitals
  const hp = Math.max(0, vitals.hp - amount)
  if (hp > 0) return { ...vitals, hp }
  return { hp: 0, alive: false, respawnLeft: RESPAWN_SECONDS, deaths: vitals.deaths + 1 }
}

/** Counts the respawn timer down while dead; no-op otherwise. Pure. */
export function tickVitals(vitals: PlayerVitals, dt: number): PlayerVitals {
  if (vitals.alive || vitals.respawnLeft <= 0) return vitals
  return { ...vitals, respawnLeft: Math.max(0, vitals.respawnLeft - dt) }
}

export function isRespawnReady(vitals: PlayerVitals): boolean {
  return !vitals.alive && vitals.respawnLeft <= 0
}

/** Respawns with full HP; pure — the shell moves the camera. */
export function respawn(vitals: PlayerVitals): PlayerVitals {
  if (!isRespawnReady(vitals)) return vitals
  return { hp: PLAYER_MAX_HP, alive: true, respawnLeft: 0, deaths: vitals.deaths }
}
