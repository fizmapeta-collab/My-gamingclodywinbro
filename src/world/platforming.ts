import type * as THREE from 'three'
import type { Vec2 } from '../core/input'

/**
 * Pure platforming math for Chapter 2 «Разрушенный сад»: platform landing,
 * wind zones and pendulum platform sway. Everything here is unit-testable
 * without a DOM or a renderer.
 */

/** A floating platform the player can land on. */
export interface Platform {
  center: THREE.Vector3
  size: Vec2
  height: number
}

/**
 * Resolves vertical landing: when the player crosses a platform's top surface
 * between the previous and current frame, they are set on it. Returns the
 * resolved y, or `groundY` when nothing catches the player.
 */
export function resolveLanding(
  playerX: number,
  playerZ: number,
  prevY: number,
  newY: number,
  platforms: readonly Platform[],
  groundY: number,
): number {
  if (newY > prevY) return newY
  // Land on the highest crossed surface: platform order is arbitrary, and a
  // low platform must not shadow the one the player is actually falling onto.
  let best: number | null = null
  for (const p of platforms) {
    const top = p.center.y + p.height / 2
    const withinX = Math.abs(playerX - p.center.x) <= p.size.x / 2 + 0.3
    const withinZ = Math.abs(playerZ - p.center.z) <= p.size.y / 2 + 0.3
    const crossed = prevY >= top && newY <= top
    if (withinX && withinZ && crossed && (best === null || top > best)) {
      best = top
    }
  }
  return best ?? groundY
}

/** A constant push in one direction while the player is inside its volume. */
export interface WindZone {
  center: THREE.Vector3
  radius: number
  /** Normalized horizontal push direction. */
  dir: Vec2
  strength: number
}

/** Returns the wind push for a position, or null outside every wind zone. */
export function windPushAt(
  x: number,
  y: number,
  z: number,
  winds: readonly WindZone[],
): Vec2 | null {
  for (const w of winds) {
    const dx = x - w.center.x
    const dy = y - w.center.y
    const dz = z - w.center.z
    if (dx * dx + dy * dy + dz * dz <= w.radius * w.radius) {
      return { x: w.dir.x * w.strength, y: w.dir.y * w.strength }
    }
  }
  return null
}

/** Horizontal offset of a swaying platform at time `t` (seconds). Pure: no clock. */
export function swayOffset(t: number, amplitude: number, period: number): number {
  return Math.sin((t * 2 * Math.PI) / period) * amplitude
}
