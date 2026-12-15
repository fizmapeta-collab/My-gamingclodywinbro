/**
 * Weapon ballistics (spec art_08v4uNOl, этап «оружие»): damage, spread,
 * recoil, ADS and sniper zoom. Pure math over plain fields — no THREE
 * objects — so it is unit-testable headlessly.
 */

import { clampPitch, type LookState } from './fpsCamera'
import type { WeaponId } from './weapons'

export interface BallisticsSpec {
  /** Body damage per hit (headshot multiplies by HEADSHOT_MULTIPLIER). */
  damage: number
  /** Hip-fire spread half-angle, radians. */
  spread: number
  /** ADS spread half-angle, radians — always tighter than hip fire. */
  adsSpread: number
  /** Recoil kick applied to the look pitch per shot, radians (up is +). */
  recoilPitch: number
  /** Max hitscan distance, world units. */
  range: number
  /** Camera FOV while aiming; undefined = no zoom (rifle, pistol, knife). */
  zoomFov?: number
  /** Melee attack reach, world units (knife only). */
  meleeRange?: number
}

/** Headshots deal exactly double damage — the spec pins this. */
export const HEADSHOT_MULTIPLIER = 2

/** Base camera FOV; ADS lerps toward `zoomFov`. */
export const BASE_FOV = 75

export const BALLISTICS: Record<WeaponId, BallisticsSpec> = {
  rifle: { damage: 20, spread: 0.035, adsSpread: 0.008, recoilPitch: 0.012, range: 100 },
  pistol: { damage: 25, spread: 0.03, adsSpread: 0.01, recoilPitch: 0.015, range: 80 },
  sniper: { damage: 90, spread: 0.05, adsSpread: 0.0005, recoilPitch: 0.05, range: 150, zoomFov: 25 },
  knife: { damage: 50, spread: 0, adsSpread: 0, recoilPitch: 0, range: 0, meleeRange: 2.2 },
}

/** Active spread half-angle for the current stance. Pure. */
export function spreadAngle(id: WeaponId, aiming: boolean): number {
  const b = BALLISTICS[id]
  return aiming ? b.adsSpread : b.spread
}

/** Damage for one hit; headshots double. Pure. */
export function computeDamage(id: WeaponId, isHead: boolean): number {
  const b = BALLISTICS[id]
  return isHead ? b.damage * HEADSHOT_MULTIPLIER : b.damage
}

/**
 * Applies one shot's recoil to the look state: a pitch kick straight up,
 * clamped by the same ±PITCH_LIMIT as look input. Pure.
 */
export function applyRecoil(look: LookState, id: WeaponId): LookState {
  const kick = BALLISTICS[id].recoilPitch
  if (kick === 0) return look
  return { yaw: look.yaw, pitch: clampPitch(look.pitch + kick) }
}

/** Camera FOV for the current stance: sniper ADS zooms, everything else stays. Pure. */
export function targetFov(id: WeaponId, aiming: boolean): number {
  const b = BALLISTICS[id]
  return aiming && b.zoomFov !== undefined ? b.zoomFov : BASE_FOV
}

/** Melee reach; 0 for firearms (they use the hitscan range instead). Pure. */
export function meleeRange(id: WeaponId): number {
  return BALLISTICS[id].meleeRange ?? 0
}

/**
 * Deviates a direction inside a uniform cone of half-angle `spread`
 * radians, using an injectable RNG so tests are deterministic. Pure.
 */
export function deviateDirection(
  direction: { x: number; y: number; z: number },
  spread: number,
  rng: () => number,
): { x: number; y: number; z: number } {
  if (spread <= 0) return { ...direction }
  // Any unit vector cross the direction gives a perpendicular; one basis
  // vector suffices, the second is their cross product.
  const seed = Math.abs(direction.x) < 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 }
  const cross = {
    x: direction.y * seed.z - direction.z * seed.y,
    y: direction.z * seed.x - direction.x * seed.z,
    z: direction.x * seed.y - direction.y * seed.x,
  }
  const crossLen = Math.hypot(cross.x, cross.y, cross.z)
  const p1 = { x: cross.x / crossLen, y: cross.y / crossLen, z: cross.z / crossLen }
  const p2 = {
    x: direction.y * p1.z - direction.z * p1.y,
    y: direction.z * p1.x - direction.x * p1.z,
    z: direction.x * p1.y - direction.y * p1.x,
  }
  const angle = Math.tan(spread * Math.sqrt(rng()))
  const azimuth = rng() * Math.PI * 2
  const ox = p1.x * Math.cos(azimuth) + p2.x * Math.sin(azimuth)
  const oy = p1.y * Math.cos(azimuth) + p2.y * Math.sin(azimuth)
  const oz = p1.z * Math.cos(azimuth) + p2.z * Math.sin(azimuth)
  const out = {
    x: direction.x + ox * angle,
    y: direction.y + oy * angle,
    z: direction.z + oz * angle,
  }
  const len = Math.hypot(out.x, out.y, out.z)
  return { x: out.x / len, y: out.y / len, z: out.z / len }
}
