/**
 * Combat maps (spec art_08v4uNOl, Этап-3): three original arenas in a
 * middle-eastern military style — a desert town, a warehouse yard and a
 * walled courtyard. Geometry is axis-aligned boxes only, so raycasts and
 * the circle-vs-AABB collision stay cheap on mobile.
 *
 * Symmetry by construction: `halfBoxes` holds every box NOT centered on
 * the origin; `buildMap` adds each box and its 180°-rotated twin. Team
 * spawns mirror the same way — `bravoSpawns` negates `alphaSpawns`. The
 * maps test asserts both.
 */

import * as THREE from 'three'
import type { Collider } from './arena'

export type MapId = 'town' | 'warehouses' | 'courtyard'

export type BoxKind = 'wall' | 'crate' | 'platform'

export interface BoxSpec {
  x: number
  z: number
  w: number
  h: number
  d: number
  kind: BoxKind
  /** Elevation of the box base; 0 sits on the ground (roofs, lids). */
  y?: number
}

export interface SniperSpot {
  x: number
  z: number
  /** Expected walkable surface height (a box top). */
  y: number
}

export interface MapDef {
  id: MapId
  label: string
  /** Square side, centered on the origin. */
  size: number
  groundColor: number
  wallColor: number
  accentColor: number
  /** Half of the layout; the 180° twin of every box is added by the builder. */
  halfBoxes: BoxSpec[]
  /** Team-1 spawn points; team 2 spawns at their point reflection. */
  alphaSpawns: [number, number][]
  /** Elevated firing positions, both halves. */
  snipers: SniperSpot[]
}

export const MAP_ORDER: readonly MapId[] = ['town', 'warehouses', 'courtyard']

/** Desert town: a central street, house rows with alleys, market crates. */
const TOWN: MapDef = {
  id: 'town',
  label: 'Пустынный городок',
  size: 52,
  groundColor: 0xb99a68,
  wallColor: 0xd6c096,
  accentColor: 0x8a6f4d,
  halfBoxes: [
    // House row along the street (rooftops double as sniper perches).
    { x: -14, z: 9, w: 8, h: 2.8, d: 6, kind: 'wall' },
    { x: -2, z: 10, w: 7, h: 2.8, d: 5, kind: 'wall' },
    { x: 12, z: 9, w: 8, h: 2.8, d: 6, kind: 'wall' },
    { x: 22, z: 14, w: 6, h: 2.6, d: 5, kind: 'wall' },
    // Crate stairway up to the west house roof (0.7 steps + walk to top).
    { x: -19.2, z: 7, w: 1.6, h: 0.7, d: 1.6, kind: 'crate' },
    { x: -19.2, z: 9.2, w: 1.6, h: 1.4, d: 1.6, kind: 'crate' },
    { x: -19.2, z: 11.4, w: 1.6, h: 2.1, d: 1.6, kind: 'crate' },
    // Market stalls and street cover.
    { x: -8, z: 3, w: 1.5, h: 1.2, d: 1.5, kind: 'crate' },
    { x: 0, z: 5, w: 2, h: 1.2, d: 2, kind: 'crate' },
    { x: 6, z: 2, w: 1.5, h: 1.2, d: 1.5, kind: 'crate' },
    { x: -7.7, z: 13.5, w: 1.2, h: 0.7, d: 1.2, kind: 'crate' },
    { x: 4, z: 14, w: 2, h: 1.2, d: 1.5, kind: 'crate' },
    // Low walls segmenting the street into lanes.
    { x: -6, z: 16, w: 10, h: 1.2, d: 1, kind: 'wall' },
    { x: 14, z: 18, w: 1, h: 1.5, d: 8, kind: 'wall' },
    { x: 20, z: 3, w: 4, h: 1.1, d: 1, kind: 'wall' },
    // Perimeter walls (twins close the south and west sides).
    { x: 0, z: 25.5, w: 51, h: 3, d: 1, kind: 'wall' },
    { x: 25.5, z: 0, w: 1, h: 3, d: 51, kind: 'wall' },
  ],
  alphaSpawns: [
    [-20, 20],
    [-10, 20],
    [0, 20],
    [10, 20],
    [20, 20],
  ],
  snipers: [
    { x: -14, z: 9, y: 2.8 },
    { x: 14, z: -9, y: 2.8 },
  ],
}

/** Warehouse yard: shed shells with door gaps, container stacks, a long lane. */
const WAREHOUSES: MapDef = {
  id: 'warehouses',
  label: 'Склады',
  size: 48,
  groundColor: 0xa8a091,
  wallColor: 0xb0794f,
  accentColor: 0x5f7d8c,
  halfBoxes: [
    // Warehouse shell (top half): back, sides, front with a door gap.
    { x: -6, z: 18, w: 16, h: 3, d: 0.8, kind: 'wall' },
    { x: -13.5, z: 12, w: 0.8, h: 3, d: 13, kind: 'wall' },
    { x: 1.5, z: 12, w: 0.8, h: 3, d: 13, kind: 'wall' },
    { x: -11, z: 6, w: 5, h: 3, d: 0.8, kind: 'wall' },
    { x: -2.25, z: 6, w: 7.5, h: 3, d: 0.8, kind: 'wall' },
    // Interior cover.
    { x: -10, z: 14, w: 2, h: 1.2, d: 2, kind: 'crate' },
    { x: -4, z: 10, w: 2.5, h: 1.2, d: 1.5, kind: 'crate' },
    // Container stack: 0.7 → 1.4 steps, then a jump onto the 2.6 lid.
    { x: 8, z: 12, w: 2.5, h: 2.6, d: 6, kind: 'crate' },
    { x: 11, z: 9.5, w: 2.5, h: 0.7, d: 2, kind: 'crate' },
    { x: 11, z: 11.5, w: 2.5, h: 1.4, d: 2, kind: 'crate' },
    // Lane cover.
    { x: 14, z: 2, w: 3, h: 1.2, d: 1.5, kind: 'crate' },
    { x: 20, z: 16, w: 2, h: 1.2, d: 2, kind: 'crate' },
    // Perimeter walls.
    { x: 0, z: 23.5, w: 47, h: 3, d: 1, kind: 'wall' },
    { x: 23.5, z: 0, w: 1, h: 3, d: 47, kind: 'wall' },
  ],
  alphaSpawns: [
    [20, 5],
    [20, 0],
    [20, -5],
    [16, 8],
    [16, -8],
  ],
  snipers: [
    { x: 8, z: 12, y: 2.6 },
    { x: -8, z: -12, y: 2.6 },
  ],
}

/** Walled courtyard: a central fountain, colonnades, corner gun platforms. */
const COURTYARD: MapDef = {
  id: 'courtyard',
  label: 'Двор',
  size: 44,
  groundColor: 0xc2b280,
  wallColor: 0xd2b48c,
  accentColor: 0x7d6a45,
  halfBoxes: [
    // Central fountain (self-mirrored — the builder skips the twin).
    { x: 0, z: 0, w: 6, h: 0.6, d: 6, kind: 'platform' },
    { x: 0, z: 0, w: 4, h: 1.2, d: 4, kind: 'wall' },
    // Colonnade across the middle.
    { x: -10, z: 8, w: 1, h: 2.8, d: 1, kind: 'wall' },
    { x: -6, z: 8, w: 1, h: 2.8, d: 1, kind: 'wall' },
    { x: -2, z: 8, w: 1, h: 2.8, d: 1, kind: 'wall' },
    { x: 2, z: 8, w: 1, h: 2.8, d: 1, kind: 'wall' },
    { x: 6, z: 8, w: 1, h: 2.8, d: 1, kind: 'wall' },
    { x: 10, z: 8, w: 1, h: 2.8, d: 1, kind: 'wall' },
    // Corner sniper platform: 0.7 / 1.4 / 2.1 crates, walk onto the 2.4 deck.
    { x: -18, z: 14, w: 1.6, h: 0.7, d: 1.6, kind: 'crate' },
    { x: -18, z: 16, w: 1.6, h: 1.4, d: 1.6, kind: 'crate' },
    { x: -18, z: 18, w: 1.6, h: 2.1, d: 1.6, kind: 'crate' },
    { x: -16, z: 16, w: 4, h: 2.4, d: 4, kind: 'platform' },
    // Crate clusters and low walls.
    { x: 6, z: 14, w: 2, h: 1.2, d: 2, kind: 'crate' },
    { x: 12, z: 4, w: 1.5, h: 0.7, d: 1.5, kind: 'crate' },
    { x: 18, z: 10, w: 2.5, h: 1.4, d: 2, kind: 'crate' },
    { x: 0, z: 18, w: 8, h: 1.1, d: 1, kind: 'wall' },
    { x: -16, z: 2, w: 1, h: 1.2, d: 6, kind: 'wall' },
    // Perimeter walls.
    { x: 0, z: 21.5, w: 43, h: 3, d: 1, kind: 'wall' },
    { x: 21.5, z: 0, w: 1, h: 3, d: 43, kind: 'wall' },
  ],
  alphaSpawns: [
    [-12, 14],
    [-6, 14],
    [0, 14],
    [12, 14],
    [18, 14],
  ],
  snipers: [
    { x: -16, z: 16, y: 2.4 },
    { x: 16, z: -16, y: 2.4 },
  ],
}

export const MAPS: Record<MapId, MapDef> = {
  town: TOWN,
  warehouses: WAREHOUSES,
  courtyard: COURTYARD,
}

/** Point reflection of the alpha spawns — where team 2 comes in. Pure. */
export function bravoSpawns(def: MapDef): [number, number][] {
  return def.alphaSpawns.map(([x, z]) => [-x, -z] as [number, number])
}

/** The full symmetric layout: every half box plus its 180° twin. Pure. */
export function symmetricBoxes(def: MapDef): BoxSpec[] {
  const out: BoxSpec[] = []
  for (const box of def.halfBoxes) {
    out.push(box)
    if (box.x !== 0 || box.z !== 0) out.push({ ...box, x: -box.x, z: -box.z })
  }
  return out
}

function colliderFor(box: BoxSpec): Collider {
  return {
    minX: box.x - box.w / 2,
    maxX: box.x + box.w / 2,
    minZ: box.z - box.d / 2,
    maxZ: box.z + box.d / 2,
    top: box.y === undefined ? box.h : box.y + box.h,
    bottom: box.y ?? 0,
  }
}

/** Colliders for the whole symmetric layout (movement + raycast budget). */
export function collidersForMap(def: MapDef): Collider[] {
  return symmetricBoxes(def).map(colliderFor)
}

export interface BuiltMap {
  group: THREE.Group
  def: MapDef
  colliders: Collider[]
}

// ── Procedural textures: deterministic, asset-free, cheap to generate ──

/** Fixed-seed LCG: same texture pixels on every run, no Math.random. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return (): number => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}

type TextureKind = 'sand' | 'brick' | 'plaster' | 'crate'

function drawTexture(kind: TextureKind): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
  const rand = seeded(kind.length * 7919 + 17)
  // Light base so the material color does the tinting.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, 64, 64)
  if (kind === 'sand') {
    for (let i = 0; i < 900; i += 1) {
      const v = 200 + rand() * 55
      ctx.fillStyle = `rgb(${v}, ${v - 8}, ${v - 30})`
      ctx.fillRect(rand() * 64, rand() * 64, 1.5, 1.5)
    }
  } else if (kind === 'brick') {
    ctx.fillStyle = '#f0e8dc'
    ctx.fillRect(0, 0, 64, 64)
    ctx.fillStyle = '#e0d5c2'
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const off = row % 2 === 0 ? 0 : 8
        ctx.fillRect(col * 16 + off + 1, row * 8 + 1, 14, 6)
      }
    }
    for (let i = 0; i < 240; i += 1) {
      ctx.fillStyle = `rgba(120, 100, 80, ${rand() * 0.18})`
      ctx.fillRect(rand() * 64, rand() * 64, 2, 2)
    }
  } else if (kind === 'plaster') {
    for (let i = 0; i < 700; i += 1) {
      const v = 225 + rand() * 30
      ctx.fillStyle = `rgb(${v}, ${v - 4}, ${v - 14})`
      ctx.fillRect(rand() * 64, rand() * 64, 2, 2)
    }
    ctx.strokeStyle = 'rgba(140, 120, 95, 0.25)'
    for (let i = 0; i < 5; i += 1) {
      ctx.beginPath()
      const x = rand() * 64
      ctx.moveTo(x, 0)
      ctx.lineTo(x + (rand() - 0.5) * 20, 64)
      ctx.stroke()
    }
  } else {
    // Crate: planks with a diagonal cross.
    ctx.fillStyle = '#e8d2a8'
    ctx.fillRect(0, 0, 64, 64)
    ctx.fillStyle = '#d4b880'
    for (let i = 0; i < 4; i += 1) ctx.fillRect(0, i * 16 + 6, 64, 3)
    ctx.strokeStyle = '#a8895a'
    ctx.lineWidth = 4
    ctx.strokeRect(2, 2, 60, 60)
    ctx.beginPath()
    ctx.moveTo(2, 2)
    ctx.lineTo(62, 62)
    ctx.moveTo(62, 2)
    ctx.lineTo(2, 62)
    ctx.stroke()
  }
  return canvas
}

const textureCache = new Map<TextureKind, THREE.CanvasTexture>()

function textureFor(kind: TextureKind): THREE.CanvasTexture {
  const cached = textureCache.get(kind)
  if (cached) return cached
  const tex = new THREE.CanvasTexture(drawTexture(kind))
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  textureCache.set(kind, tex)
  return tex
}

const KIND_TEXTURE: Record<BoxKind, TextureKind> = {
  wall: 'brick',
  crate: 'crate',
  platform: 'plaster',
}

/**
 * Builds the whole symmetric map — ground, twin boxes, colliders.
 * The group is caller-owned: dispose it by removing from the scene.
 */
export function buildMap(scene: THREE.Scene, ramp: THREE.DataTexture, def: MapDef): BuiltMap {
  const group = new THREE.Group()
  group.name = `map-${def.id}`

  const ground = new THREE.Mesh(
    new THREE.BoxGeometry(def.size, 0.5, def.size),
    new THREE.MeshToonMaterial({ color: def.groundColor, gradientMap: ramp, map: textureFor('sand') }),
  )
  ground.position.y = -0.25
  ground.receiveShadow = true
  ground.name = 'ground'
  group.add(ground)

  const boxes = symmetricBoxes(def)
  const materials = new Map<BoxKind, THREE.MeshToonMaterial>()
  for (const kind of ['wall', 'crate', 'platform'] as const) {
    materials.set(
      kind,
      new THREE.MeshToonMaterial({
        color: kind === 'crate' ? def.accentColor : def.wallColor,
        gradientMap: ramp,
        map: textureFor(KIND_TEXTURE[kind]),
      }),
    )
  }
  for (const box of boxes) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(box.w, box.h, box.d), materials.get(box.kind))
    mesh.position.set(box.x, (box.y ?? 0) + box.h / 2, box.z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = `box-${box.x}-${box.z}`
    group.add(mesh)
  }

  scene.add(group)
  return { group, def, colliders: boxes.map(colliderFor) }
}
