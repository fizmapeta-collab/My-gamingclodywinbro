/**
 * Cheap bot hitboxes (spec art_08v4uNOl, этап «оружие»): one capsule per
 * bot for the body plus a sphere for the head, raycast from the screen
 * center — never against map geometry. The pool is NOT added to the
 * rendered scene: the raycaster works on any object hierarchy, so the
 * hitboxes cost nothing at draw time.
 */

import * as THREE from 'three'

/**
 * Anything a hitbox can follow: a positioned root plus a liveness flag.
 * Both bot families qualify — soldier enemies ({@link SoldierBot}, `dead`)
 * and dummy teammates (`health > 0`) — without hitboxes knowing their types.
 */
export interface HitboxTarget {
  root: THREE.Object3D
  alive: boolean
}

/** Hitbox volumes follow the dummy-bot proportions from bots.ts. */
export const TORSO_Y = 1.15
export const HEAD_Y = 1.75
const TORSO_CAPSULE_RADIUS = 0.3
const TORSO_CAPSULE_LENGTH = 0.9
const HEAD_RADIUS = 0.22

export type HitboxPart = 'body' | 'head'

export interface HitResult {
  botIndex: number
  part: HitboxPart
  /** World-space hit point. */
  point: THREE.Vector3
}

export interface HitboxPool {
  /** Raycast targets; never added to the scene. */
  meshes: THREE.Mesh[]
  bodyOf: THREE.Mesh[]
  headOf: THREE.Mesh[]
}

function tagPart(mesh: THREE.Mesh, botIndex: number, part: HitboxPart): void {
  mesh.userData.botIndex = botIndex
  mesh.userData.part = part
}

/** Builds the hitbox pair for one bot. Index must match the bots array. */
export function createBotHitboxes(botIndex: number): { body: THREE.Mesh; head: THREE.Mesh } {
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(TORSO_CAPSULE_RADIUS, TORSO_CAPSULE_LENGTH, 4, 8),
  )
  body.name = `hitbox-body-${botIndex}`
  tagPart(body, botIndex, 'body')

  const head = new THREE.Mesh(new THREE.SphereGeometry(HEAD_RADIUS, 8, 8))
  head.name = `hitbox-head-${botIndex}`
  tagPart(head, botIndex, 'head')
  return { body, head }
}

/** Builds the whole pool (two meshes per bot, flat list for the raycaster). */
export function createHitboxPool(botCount: number): HitboxPool {
  const bodyOf: THREE.Mesh[] = []
  const headOf: THREE.Mesh[] = []
  for (let i = 0; i < botCount; i += 1) {
    const { body, head } = createBotHitboxes(i)
    bodyOf.push(body)
    headOf.push(head)
  }
  return { meshes: [...bodyOf, ...headOf], bodyOf, headOf }
}

/**
 * Copies each bot's patrol position into its hitboxes. Hitboxes track the
 * bot root only — the dummy legs move but the torso/head do not. Dead
 * bots park their hitboxes far below the arena so rays pass through.
 */
export function syncHitboxes(pool: HitboxPool, targets: readonly HitboxTarget[]): void {
  for (let i = 0; i < targets.length; i += 1) {
    const target = targets[i] as HitboxTarget
    const body = pool.bodyOf[i] as THREE.Mesh
    const head = pool.headOf[i] as THREE.Mesh
    if (!target.alive) {
      body.position.set(0, -1000, 0)
      head.position.set(0, -1000, 0)
      continue
    }
    body.position.set(target.root.position.x, TORSO_Y, target.root.position.z)
    head.position.set(target.root.position.x, HEAD_Y, target.root.position.z)
    // The pool is not in the scene graph, so nothing else refreshes the
    // matrices the raycaster reads.
    body.updateMatrixWorld()
    head.updateMatrixWorld()
  }
}

const raycaster = new THREE.Raycaster()

/**
 * One hitscan: ray from `origin` along `direction` (already spread-
 * deviated by the caller if wanted) against the hitbox pool only.
 * Head is checked first so an overlapping head hit wins over body.
 */
export function hitscan(
  pool: HitboxPool,
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  range: number,
): HitResult | null {
  raycaster.set(origin, direction)
  raycaster.far = range

  const headHits = raycaster.intersectObjects(pool.headOf, false)
  if (headHits.length > 0) {
    const hit = headHits[0] as THREE.Intersection
    return { botIndex: hit.object.userData.botIndex as number, part: 'head', point: hit.point.clone() }
  }
  const bodyHits = raycaster.intersectObjects(pool.bodyOf, false)
  if (bodyHits.length > 0) {
    const hit = bodyHits[0] as THREE.Intersection
    return { botIndex: hit.object.userData.botIndex as number, part: 'body', point: hit.point.clone() }
  }
  return null
}
