/**
 * Rigged soldier bots (spec art_08v4uNOl, Этап-2): KayKit human bodies
 * cloned with SkeletonUtils, re-materialized as toon, animated from the
 * donor clip library (anim-library.glb — KayKit skeletons share bone
 * names, so the clips play directly on every body).
 *
 * Inverted-hull outlines are deliberately NOT attached: every outline is
 * a second skinned draw call per bot, which the mobile budget forbids at
 * FPS distances (findings art_DCam0Xet, risk 3).
 */

import * as THREE from 'three'
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { AnimationStateMachine, locomotionState, type ClipMap } from '../engine/animation'
import { resolveCollision } from './arena'
import type { LoadedModel } from './assetRegistry'
import {
  BOT_FIRE_INTERVAL,
  createBotBrain,
  losBlocked,
  makeWaypoints,
  resolveBotShot,
  updateBotBrain,
  type BotBrain,
  type BotShot,
  type Box2,
  type Vec2,
} from './botAi'
import type { DifficultyProfile } from './difficulty'
import type { WeaponId } from './weapons'

export const SOLDIER_HEIGHT = 1.8
export const BOT_WALK_SPEED = 2.2
export const BOT_RUN_SPEED = 4.5
/** Bot collision radius on the ground plane, world units. */
export const BOT_RADIUS = 0.4
/** Ray-sphere hit target: chest height and radius. */
export const BOT_HIT_HEIGHT = 1.1
export const BOT_HIT_RADIUS = 0.55
/** Yaw turn rate while acquiring the player, radians/sec. */
const TURN_RATE = 7
const ARRIVE_EPS = 0.35

export const SOLDIER_CLIP_MAP: ClipMap = {
  idle: 'Idle',
  walk: 'Walking_A',
  run: 'Running_A',
  combat: 'Idle_Combat',
  death: 'Death_A',
}

const MACHINE_OPTIONS = {
  // Death plays once and holds the fallen pose (clampWhenFinished).
  death: { loop: THREE.LoopOnce, clampWhenFinished: true, fadeIn: 0.15 },
  combat: { fadeIn: 0.15 },
}

/** Player weapon damage per hit — the shooting end of the difficulty loop. */
export const WEAPON_DAMAGE: Record<WeaponId, number> = {
  rifle: 24,
  pistol: 20,
  sniper: 90,
  knife: 45,
}

/**
 * Toon-restyles every mesh in place. Outlines are intentionally omitted —
 * see the module header.
 */
export function stylizeToon(
  root: THREE.Object3D,
  ramp: THREE.DataTexture,
  tint?: THREE.Color,
): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    const source = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const textured = source as THREE.MeshStandardMaterial
    mesh.material = new THREE.MeshToonMaterial({
      color: tint
        ? new THREE.Color(textured.color ?? 0xffffff).multiply(tint)
        : (textured.color ?? 0xffffff),
      map: textured.map ?? null,
      gradientMap: ramp,
    })
    mesh.castShadow = true
    mesh.receiveShadow = true
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      // Bounding spheres do not follow bones: culling mid-bind pops or
      // crashes the renderer (god-sim PR #13 lesson).
      mesh.frustumCulled = false
    }
  })
}

export interface SoldierBot {
  readonly id: number
  readonly root: THREE.Group
  readonly machine: AnimationStateMachine
  brain: BotBrain
  hp: number
  readonly maxHp: number
  dead: boolean
  readonly waypoints: readonly Vec2[]
  waypointIndex: number
  pos: Vec2
  facing: number
  /** Distance covered last tick — feeds locomotionState. */
  moveSpeed: number
  fireCooldown: number
}

export function createSoldierBot(
  template: LoadedModel,
  clips: THREE.AnimationClip[],
  ramp: THREE.DataTexture,
  id: number,
  home: Vec2,
  difficulty: DifficultyProfile,
): SoldierBot {
  const model = skeletonClone(template.scene) as THREE.Group
  const box = new THREE.Box3().setFromObject(model)
  if (!box.isEmpty() && template.height > 0.001) {
    model.scale.setScalar(SOLDIER_HEIGHT / template.height)
    // Ground-align: the model's lowest point sits at the root's origin.
    model.position.y = -box.min.y
  }
  // Muted hostile tint so soldiers read against the arena palette.
  stylizeToon(model, ramp, new THREE.Color(0x9a7a7a))

  const root = new THREE.Group()
  root.name = `soldier-${id}`
  root.add(model)
  const mixer = new THREE.AnimationMixer(model)
  const machine = new AnimationStateMachine(mixer, clips, SOLDIER_CLIP_MAP, MACHINE_OPTIONS)
  machine.play('idle')

  return {
    id,
    root,
    machine,
    brain: createBotBrain(),
    hp: difficulty.botHealth,
    maxHp: difficulty.botHealth,
    dead: false,
    waypoints: makeWaypoints(home.x, home.z, 3, id),
    waypointIndex: 0,
    pos: { ...home },
    facing: 0,
    moveSpeed: 0,
    fireCooldown: 0,
  }
}

export function yawTo(from: Vec2, to: Vec2): number {
  return Math.atan2(to.x - from.x, to.z - from.z)
}

function normAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/** Slides one step toward the target; speed 0 means the target is reached. */
function stepToward(
  pos: Vec2,
  target: Vec2,
  step: number,
  dt: number,
): { x: number; z: number; yaw: number; speed: number } {
  const dx = target.x - pos.x
  const dz = target.z - pos.z
  const dist = Math.hypot(dx, dz)
  if (dist <= ARRIVE_EPS || dist < 1e-9) {
    return { x: pos.x, z: pos.z, yaw: yawTo(pos, target), speed: 0 }
  }
  const moved = Math.min(step, dist)
  return {
    x: pos.x + (dx / dist) * moved,
    z: pos.z + (dz / dist) * moved,
    yaw: Math.atan2(dx, dz),
    speed: moved / dt,
  }
}

export interface BotTickInput {
  playerPos: Vec2
  playerAlive: boolean
  dt: number
  difficulty: DifficultyProfile
  rand: () => number
  /** Cover boxes that block the sight line (2D AABBs). */
  colliders?: readonly Box2[]
}

export interface BotTickOutput {
  shot: BotShot | null
}

/**
 * Advances one bot: FSM, movement, transforms and the locomotion/death
 * clip. Mutates the bot; returns the shot fired this frame, if any.
 */
export function tickSoldierBot(bot: SoldierBot, input: BotTickInput): BotTickOutput {
  const { dt } = input
  if (bot.dead) {
    bot.machine.update(dt)
    return { shot: null }
  }

  const distance = Math.hypot(input.playerPos.x - bot.pos.x, input.playerPos.z - bot.pos.z)
  const targetYaw = yawTo(bot.pos, input.playerPos)
  const angle = normAngle(targetYaw - bot.facing)
  const blocked = input.colliders
    ? losBlocked(bot.pos, input.playerPos, input.colliders)
    : false
  bot.brain = updateBotBrain(
    bot.brain,
    { distance, angle, playerAlive: input.playerAlive, blocked, playerPos: input.playerPos },
    dt,
    input.difficulty.reactionTime,
  )

  bot.moveSpeed = 0
  let shot: BotShot | null = null

  if (bot.brain.state === 'patrol') {
    const wp = bot.waypoints[bot.waypointIndex] as Vec2 | undefined
    if (wp) {
      const step = stepToward(bot.pos, wp, BOT_WALK_SPEED * dt, dt)
      bot.pos = { x: step.x, z: step.z }
      if (step.speed > 0) {
        bot.moveSpeed = step.speed
        bot.facing = step.yaw
      } else {
        bot.waypointIndex = (bot.waypointIndex + 1) % bot.waypoints.length
      }
    }
  } else if (bot.brain.state === 'search' && bot.brain.lastKnown) {
    const step = stepToward(bot.pos, bot.brain.lastKnown, BOT_RUN_SPEED * dt, dt)
    bot.pos = { x: step.x, z: step.z }
    if (step.speed > 0) {
      bot.moveSpeed = step.speed
      bot.facing = step.yaw
    }
  } else if (bot.brain.state === 'combat') {
    // Aim at the last KNOWN position: a bot must not track a player it
    // cannot see — lastKnown freezes the moment sight is lost.
    const aimYaw = yawTo(bot.pos, bot.brain.lastKnown ?? input.playerPos)
    const delta = normAngle(aimYaw - bot.facing)
    bot.facing = normAngle(bot.facing + Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, delta)))
    bot.fireCooldown = Math.max(0, bot.fireCooldown - dt)
    if (bot.brain.reactionLeft <= 0 && bot.fireCooldown === 0 && input.playerAlive) {
      bot.fireCooldown = BOT_FIRE_INTERVAL
      shot = resolveBotShot(input.rand, input.difficulty)
    }
  }

  // Slide out of cover boxes and keep inside the arena bounds.
  const resolved = resolveCollision(bot.pos.x, bot.pos.z, BOT_RADIUS, input.colliders ?? [])
  if (resolved.x !== bot.pos.x || resolved.z !== bot.pos.z) bot.moveSpeed = 0
  bot.pos = { x: resolved.x, z: resolved.z }

  bot.root.position.set(bot.pos.x, 0, bot.pos.z)
  bot.root.rotation.y = bot.facing
  bot.machine.play(bot.brain.state === 'combat' ? 'combat' : locomotionState(bot.moveSpeed))
  bot.machine.update(dt)
  return { shot }
}

/** Applies damage; returns true on the killing blow (death clip starts). */
export function damageSoldierBot(bot: SoldierBot, amount: number): boolean {
  if (bot.dead || amount <= 0) return false
  bot.hp = Math.max(0, bot.hp - amount)
  if (bot.hp > 0) return false
  bot.dead = true
  bot.machine.play('death')
  return true
}

export interface Ray3 {
  x: number
  y: number
  z: number
}

/** Ray-sphere pick against bot chests; nearest hit wins. Pure. */
export function pickSoldierBot(
  bots: readonly SoldierBot[],
  origin: Ray3,
  dir: Ray3,
  maxDistance: number,
): SoldierBot | null {
  let best: SoldierBot | null = null
  let bestT = maxDistance
  for (const bot of bots) {
    if (bot.dead) continue
    const cx = bot.pos.x - origin.x
    const cy = BOT_HIT_HEIGHT - origin.y
    const cz = bot.pos.z - origin.z
    const t = cx * dir.x + cy * dir.y + cz * dir.z
    if (t < 0 || t >= bestT) continue
    const px = cx - t * dir.x
    const py = cy - t * dir.y
    const pz = cz - t * dir.z
    if (px * px + py * py + pz * pz > BOT_HIT_RADIUS * BOT_HIT_RADIUS) continue
    best = bot
    bestT = t
  }
  return best
}
