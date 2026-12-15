/**
 * Minimal test arena (spec art_08v4uNOl, Этап-0): a flat ground plane and
 * a scatter of cover boxes, built from primitives — no GLB assets yet.
 * The layout is deterministic so tests and screenshots are reproducible.
 */

import * as THREE from 'three'

/** Default (Этап-0 test arena) square side, centered on the origin. */
export const ARENA_SIZE = 40

/** Deterministic cover-box layout: [x, z, width, height, depth]. */
export const COVER_BOXES: readonly (readonly [number, number, number, number, number])[] = [
  [-6, -8, 2, 1.2, 2],
  [5, -12, 3, 2, 1.5],
  [10, 4, 1.5, 1, 4],
  [-12, 6, 4, 2.5, 2],
  [0, 14, 2.5, 1.8, 2.5],
  [-16, -16, 2, 1.5, 2],
  [14, -18, 3, 1, 3],
  [18, 12, 2, 3, 2],
  [-18, -4, 5, 1, 1.5],
  [2, -18, 4, 2, 1.2],
]

export interface Arena {
  group: THREE.Group
  /** Collision boxes as axis-aligned rectangles on the ground plane. */
  colliders: Collider[]
}

/**
 * An axis-aligned obstacle: an XZ rectangle with a walkable top height
 * (`top`); `undefined` means the collider always blocks, whatever the
 * mover's height.
 */
export interface Collider {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  /** World-space Y of the box top; undefined = infinitely tall. */
  top?: number
  /** World-space Y of the box base; 0 by default (lids have it above 0). */
  bottom?: number
}

/** Step height: obstacles up to this much above the mover's feet are climbed, not blocked. */
export const STEP_HEIGHT = 0.7

/** Standing height of the mover: lids at or above this over the feet are walked under. */
export const MOVER_HEIGHT = 1.9

function collidersFor(box: readonly [number, number, number, number, number]): Collider {
  const [x, z, w, h, d] = box
  return { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: h }
}

/**
 * Slides a circle of `radius` out of every collider it overlaps. Pure:
 * takes and returns a position; iterated axis resolution keeps the
 * player from tunneling through cover at walk speed. Obstacles whose
 * top is at most `feetY + STEP_HEIGHT` are stepped over (climbable
 * crate stairs), the rest block.
 */
export function resolveCollision(
  x: number,
  z: number,
  radius: number,
  colliders: readonly Collider[],
  feetY = 0,
  size = ARENA_SIZE,
): { x: number; z: number } {
  let px = x
  let pz = z
  for (const c of colliders) {
    if (c.top !== undefined && c.top <= feetY + STEP_HEIGHT) continue
    // Lids above the head (warehouse roofs) do not block ground movement.
    if (c.bottom !== undefined && c.bottom >= feetY + MOVER_HEIGHT) continue
    const nearestX = Math.max(c.minX, Math.min(px, c.maxX))
    const nearestZ = Math.max(c.minZ, Math.min(pz, c.maxZ))
    const dx = px - nearestX
    const dz = pz - nearestZ
    const distSq = dx * dx + dz * dz
    if (distSq > radius * radius || distSq === 0) continue
    const dist = Math.sqrt(distSq)
    // Circle center inside the box face projection: push out along the
    // shallower axis; otherwise push along the penetration normal.
    if (dist > 1e-6) {
      px = nearestX + (dx / dist) * radius
      pz = nearestZ + (dz / dist) * radius
    } else {
      const toLeft = px - c.minX
      const toRight = c.maxX - px
      const toBack = pz - c.minZ
      const toFront = c.maxZ - pz
      const min = Math.min(toLeft, toRight, toBack, toFront)
      if (min === toLeft) px = c.minX - radius
      else if (min === toRight) px = c.maxX + radius
      else if (min === toBack) pz = c.minZ - radius
      else pz = c.maxZ + radius
    }
  }
  // Arena bounds: keep the player inside the square.
  const limit = size / 2 - radius
  px = Math.max(-limit, Math.min(limit, px))
  pz = Math.max(-limit, Math.min(limit, pz))
  return { x: px, z: pz }
}

/**
 * Height of the highest walkable surface under a circle at (x, z) that
 * the mover at `feetY` can stand on — 0 (ground plane) when none does.
 * Pure; called with the mover's previous feet height, so ledges above it
 * are never treated as ground.
 */
export function supportHeight(
  x: number,
  z: number,
  radius: number,
  colliders: readonly Collider[],
  feetY: number,
): number {
  let best = 0
  for (const c of colliders) {
    if (c.top === undefined || c.top > feetY + STEP_HEIGHT) continue
    if ((c.bottom ?? 0) >= feetY + STEP_HEIGHT) continue
    const nearestX = Math.max(c.minX, Math.min(x, c.maxX))
    const nearestZ = Math.max(c.minZ, Math.min(z, c.maxZ))
    const dx = x - nearestX
    const dz = z - nearestZ
    if (dx * dx + dz * dz > radius * radius) continue
    if (c.top > best) best = c.top
  }
  return best
}

/** Builds the arena meshes with the shared cel-shading ramp. */
export function createArena(scene: THREE.Scene, ramp: THREE.DataTexture): Arena {
  const group = new THREE.Group()
  group.name = 'arena'

  const ground = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_SIZE, 0.5, ARENA_SIZE),
    new THREE.MeshToonMaterial({ color: 0x7a8f6a, gradientMap: ramp }),
  )
  ground.position.y = -0.25
  ground.receiveShadow = true
  ground.name = 'ground'
  group.add(ground)

  const boxMaterial = new THREE.MeshToonMaterial({ color: 0x8a7a5a, gradientMap: ramp })
  const colliders = COVER_BOXES.map((spec) => {
    const [x, z, w, h, d] = spec
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), boxMaterial)
    mesh.position.set(x, h / 2, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = `cover-${x}-${z}`
    group.add(mesh)
    return collidersFor(spec)
  })

  scene.add(group)
  return { group, colliders }
}
