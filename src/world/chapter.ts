import * as THREE from 'three'
import type { Vec2 } from '../core/input'
import type { Player } from './entities'

/** Hooks a chapter calls back into the game/UI layer through. */
export interface ChapterHooks {
  onPlayerHit: (damage: number) => void
  onProgress: (label: string, current: number, total: number) => void
  onBossAppeared: (name: string) => void
  onBossHp: (hp: number, max: number) => void
  onBossDefeated: () => void
  onShardCollected: () => void
}

/** Common playable surface every chapter implements. */
export interface Chapter {
  readonly scene: THREE.Scene
  readonly player: Player
  startWaves(): void
  attack(): void
  ability(): void
  tick(dt: number, moveDir: Vec2, yaw: number): void
}

/** Applies camera-relative stick movement to the player root. Returns true when the player moved. */
export function movePlayerRoot(
  root: THREE.Object3D,
  moveDir: Vec2,
  yaw: number,
  dt: number,
  speed: number,
): boolean {
  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
  const vel = new THREE.Vector3()
    .addScaledVector(forward, -moveDir.y)
    .addScaledVector(right, moveDir.x)
  if (vel.lengthSq() === 0) return false
  vel.normalize().multiplyScalar(speed * dt)
  root.position.add(vel)
  root.lookAt(
    root.position.x + vel.x * 10,
    root.position.y,
    root.position.z + vel.z * 10,
  )
  return true
}

/** Keeps a position inside a horizontal radius around the origin. */
export function clampToRadius(root: THREE.Object3D, radius: number): void {
  const horiz = new THREE.Vector2(root.position.x, root.position.z)
  if (horiz.length() > radius) {
    horiz.normalize().multiplyScalar(radius)
    root.position.x = horiz.x
    root.position.z = horiz.y
  }
}
