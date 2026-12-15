/**
 * Dummy bots (spec art_08v4uNOl, Этап-0): skinned-stand-in targets built
 * from a small bone hierarchy (a capsule torso with a two-segment leg
 * rig) — cheap stand-ins for the rigged GLB bots of later stages, and the
 * geometry the stress page measures.
 */

import * as THREE from 'three'

export interface DummyBot {
  root: THREE.Group
  /** Walk-cycle phase, advanced per frame. */
  phase: number
  /** Patrol center and radius on the ground plane. */
  homeX: number
  homeZ: number
  radius: number
  speed: number
  /** Current hit points; 0 while waiting for respawn. */
  health: number
}

/** Bots respawn this long after dying. */
export const RESPAWN_SECONDS = 3
export const BOT_MAX_HEALTH = 100

/**
 * Applies damage; returns true when this hit killed the bot. Mutates the
 * bot's health only — visibility/respawn stays with the game loop.
 */
export function damageBot(bot: DummyBot, amount: number): boolean {
  if (bot.health <= 0) return false
  bot.health = Math.max(0, bot.health - amount)
  return bot.health === 0
}

/** Resets health and shows the bot again. */
export function reviveBot(bot: DummyBot): void {
  bot.health = BOT_MAX_HEALTH
  bot.root.visible = true
}

/** Bots patrol on a circle around their home point. Pure position math. */
export function botPosition(
  bot: Pick<DummyBot, 'homeX' | 'homeZ' | 'radius' | 'phase'>,
): { x: number; z: number } {
  return { x: bot.homeX + Math.cos(bot.phase) * bot.radius, z: bot.homeZ + Math.sin(bot.phase) * bot.radius }
}

/** Builds one bot: torso + head + two 2-segment legs (skinned-rig stand-in). */
export function createDummyBot(ramp: THREE.DataTexture, homeX: number, homeZ: number, i: number): DummyBot {
  const root = new THREE.Group()
  root.name = `bot-${i}`

  const body = new THREE.MeshToonMaterial({ color: i % 2 === 0 ? 0x99502a : 0x4a5f8a, gradientMap: ramp })
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.7, 4, 8), body)
  torso.position.y = 1.15
  torso.castShadow = true
  torso.name = 'torso'
  root.add(torso)

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), body)
  head.position.y = 1.75
  head.castShadow = true
  head.name = 'head'
  root.add(head)

  for (const side of [-1, 1]) {
    const hip = new THREE.Group()
    hip.position.set(side * 0.16, 0.8, 0)
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.35, 4, 6), body)
    upper.position.y = -0.2
    upper.castShadow = true
    hip.add(upper)
    const knee = new THREE.Group()
    knee.position.y = -0.4
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.35, 4, 6), body)
    lower.position.y = -0.2
    lower.castShadow = true
    knee.add(lower)
    hip.add(knee)
    root.add(hip)
  }

  return {
    root,
    phase: i * 1.3,
    homeX,
    homeZ,
    radius: 2 + (i % 4),
    speed: 0.4 + (i % 5) * 0.12,
    health: BOT_MAX_HEALTH,
  }
}

/** Advances the patrol and applies the walk pose. Mutates the bot's scene graph. */
export function tickBot(bot: DummyBot, dt: number): void {
  if (bot.health <= 0) return
  bot.phase += bot.speed * dt
  const pos = botPosition(bot)
  bot.root.position.set(pos.x, 0, pos.z)
  bot.root.rotation.y = -bot.phase
  // Leg swing: hips counter-phase, knees fold on the back swing.
  bot.root.children.forEach((child, idx) => {
    if (idx < 2) return
    const swing = Math.sin(bot.phase * 4 + idx) * 0.5
    child.rotation.x = swing
    child.children[1]?.rotateX(-Math.abs(swing) * 0.6)
  })
}

/** Spawns `count` bots on a loose ring around the arena center. */
export function spawnBots(
  scene: THREE.Scene,
  ramp: THREE.DataTexture,
  count: number,
): DummyBot[] {
  const bots: DummyBot[] = []
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2
    const bot = createDummyBot(ramp, Math.cos(angle) * 8, Math.sin(angle) * 8, i)
    scene.add(bot.root)
    bots.push(bot)
  }
  return bots
}
