/**
 * THREE adapter for villagers (spec art_Bq4aCv5s §2). Until the asset PR
 * (part 4) villagers are procedural humanoids — a part hierarchy (head,
 * chest, arms, legs) driven by pose code, explicitly a placeholder:
 * part 4 swaps these for rigged CC0 human GLB models.
 *
 * Perf contract (spec §2): ≤ 50 villagers, animation updates shifted by
 * phase (each villager owns an animSlot; only one slot animates per
 * frame), distant villagers freeze into a static LOD pose. Rendering is
 * instanced — six InstancedMeshes total (one per body part), not six
 * meshes per villager, so draw calls stay flat as the tribe grows.
 */
import * as THREE from 'three'
import { createToonMaterial } from '../engine/celShading'
import { villagerAction, type Villager } from './villager'
import type { Settlement } from './settlement'

/** Slots for the phase-shifted animation update. */
export const ANIM_SLOTS = 4
/** Beyond this distance (world units) a villager freezes in an LOD pose. */
export const LOD_DISTANCE = 30

/** Part-local transforms of the humanoid, in model space. */
const PART = {
  chest: { offset: new THREE.Vector3(0, 0.84, 0), geo: (): THREE.BoxGeometry => new THREE.BoxGeometry(0.34, 0.44, 0.2) },
  head: { offset: new THREE.Vector3(0, 1.24, 0), geo: (): THREE.SphereGeometry => new THREE.SphereGeometry(0.16, 10, 8) },
  armL: { pivot: new THREE.Vector3(-0.23, 1.02, 0), offset: new THREE.Vector3(0, -0.21, 0), geo: (): THREE.BoxGeometry => new THREE.BoxGeometry(0.1, 0.42, 0.1) },
  armR: { pivot: new THREE.Vector3(0.23, 1.02, 0), offset: new THREE.Vector3(0, -0.21, 0), geo: (): THREE.BoxGeometry => new THREE.BoxGeometry(0.1, 0.42, 0.1) },
  legL: { pivot: new THREE.Vector3(-0.1, 0.44, 0), offset: new THREE.Vector3(0, -0.22, 0), geo: (): THREE.BoxGeometry => new THREE.BoxGeometry(0.12, 0.44, 0.12) },
  legR: { pivot: new THREE.Vector3(0.1, 0.44, 0), offset: new THREE.Vector3(0, -0.22, 0), geo: (): THREE.BoxGeometry => new THREE.BoxGeometry(0.12, 0.44, 0.12) },
} as const

type PartName = keyof typeof PART
const PART_NAMES: readonly PartName[] = ['chest', 'head', 'armL', 'armR', 'legL', 'legR']

/** Pose of one villager: limb swings and body lean (radians). */
interface Pose {
  armL: number
  armR: number
  legL: number
  legR: number
  lean: number
  /** Sleep lays the whole body down (root rotation). */
  lying: boolean
}

const SLEEP: Pose = { armL: 0, armR: 0, legL: 0, legR: 0, lean: 0, lying: true }
/** LOD pose: frozen mid-stride — a pose, not a slideshow. */
const LOD_POSE: Pose = { armL: 0, armR: 0, legL: 0.35, legR: -0.35, lean: 0, lying: false }

const M = {
  root: new THREE.Matrix4(),
  tmpA: new THREE.Matrix4(),
  tmpB: new THREE.Matrix4(),
  hidden: new THREE.Matrix4().makeScale(0, 0, 0),
  axisY: new THREE.Vector3(0, 1, 0),
  axisX: new THREE.Vector3(1, 0, 0),
}

export class VillagerRenderer {
  private readonly meshes = new Map<PartName, THREE.InstancedMesh>()
  /** villager id → instance slot and animation phase. */
  private readonly slots = new Map<number, { index: number; phase: number }>()
  private readonly poses = new Map<number, Pose>()
  private frame = 0

  constructor(
    scene: THREE.Scene,
    ramp: THREE.DataTexture,
    /** Terrain height under a villager; flat 0 when omitted. */
    private readonly heightAt: (x: number, z: number) => number = () => 0,
    private readonly capacity: number = 50,
  ) {
    const skin = createToonMaterial(ramp, 0xe0b08c)
    // White base: the visible color comes from instanceColor in sync().
    const cloth = createToonMaterial(ramp, 0xffffff)
    for (const name of PART_NAMES) {
      const spec = PART[name]
      const mesh = new THREE.InstancedMesh(spec.geo(), name === 'head' ? skin : cloth, capacity)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.castShadow = true
      mesh.frustumCulled = false
      // Hide unused instances until the population fills them.
      for (let i = 0; i < capacity; i += 1) mesh.setMatrixAt(i, M.hidden)
      this.meshes.set(name, mesh)
      scene.add(mesh)
    }
  }

  /** Assigns instance slots and cloth colors to new villagers (births).
   * Slots of villagers who died are released back to the pool. */
  sync(settlement: Settlement): void {
    const alive = new Set(settlement.villagers.map((v) => v.id))
    for (const [id, slot] of this.slots) {
      if (alive.has(id)) continue
      for (const name of PART_NAMES) this.meshes.get(name)?.setMatrixAt(slot.index, M.hidden)
      this.slots.delete(id)
      this.poses.delete(id)
    }
    const colors = [new THREE.Color(0xb97a4e), new THREE.Color(0x7d8fc0)]
    for (const v of settlement.villagers) {
      if (this.slots.size >= this.capacity && !this.slots.has(v.id)) continue
      if (this.slots.has(v.id)) continue
      const used = new Set([...this.slots.values()].map((s) => s.index))
      let index = 0
      while (used.has(index) && index < this.capacity) index += 1
      if (index >= this.capacity) continue
      this.slots.set(v.id, { index, phase: Math.random() * Math.PI * 2 })
      const color = colors[index % 2]
      if (!color) continue
      for (const name of PART_NAMES) this.meshes.get(name)?.setColorAt(index, color)
    }
    for (const name of PART_NAMES) {
      const mesh = this.meshes.get(name)
      if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }

  /**
   * Per-frame sync. Position updates for everyone; pose animation is
   * phase-shifted (one animSlot per frame) and only inside the LOD
   * distance — distant villagers keep the frozen LOD pose.
   */
  update(settlement: Settlement, camera: THREE.Camera, dt: number): void {
    this.frame += 1
    for (const v of settlement.villagers) {
      const slot = this.slots.get(v.id)
      if (!slot) continue
      const action = villagerAction(v)
      const y = this.heightAt(v.x, v.z)

      // Frozen LOD pose beyond the distance: no phase work at all.
      const dx = camera.position.x - v.x
      const dy = camera.position.y - y
      const dz = camera.position.z - v.z
      const lod = dx * dx + dy * dy + dz * dz > LOD_DISTANCE * LOD_DISTANCE

      if (!lod) {
        if (slot.index % ANIM_SLOTS === this.frame % ANIM_SLOTS) {
          slot.phase += dt * (action === 'walk' ? 9 : action === 'work' || action === 'build' ? 6 : 2)
          this.poses.set(v.id, this.poseFor(action, slot.phase))
        }
      }

      const pose = lod ? LOD_POSE : (this.poses.get(v.id) ?? LOD_POSE)
      this.composeParts(slot.index, v, y, pose)
    }
    for (const name of PART_NAMES) {
      const mesh = this.meshes.get(name)
      if (mesh) mesh.instanceMatrix.needsUpdate = true
    }
  }

  /** Limb angles for an action at the given phase. */
  private poseFor(action: string, phase: number): Pose {
    switch (action) {
      case 'walk': {
        const swing = Math.sin(phase) * 0.7
        return { armL: swing, armR: -swing, legL: -swing, legR: swing, lean: 0.08, lying: false }
      }
      case 'work':
      case 'build': {
        const chop = Math.max(0, Math.sin(phase)) * 0.9
        return { armL: -chop, armR: -chop, legL: 0, legR: 0, lean: 0.25 + chop * 0.2, lying: false }
      }
      case 'sleep':
      case 'dying':
        // Пока нет ассетных анимаций (этап 4): умирающий ложится.
        return SLEEP
      case 'pray':
        return { armL: -2.4, armR: -2.4, legL: 0, legR: 0, lean: -0.1, lying: false }
      case 'eat':
        return { armL: -1.2, armR: -1.2, legL: 0, legR: 0, lean: 0.1, lying: false }
      case 'hide':
        // Crouched behind the palisade: slight lean, arms tucked.
        return { armL: -0.4, armR: -0.4, legL: 0.5, legR: 0.5, lean: 0.35, lying: false }
      default: {
        // Idle: gentle breathing sway.
        const sway = Math.sin(phase) * 0.06
        return { armL: sway, armR: -sway, legL: 0, legR: 0, lean: 0, lying: false }
      }
    }
  }

  /** Composes the six part matrices for the villager in instance `index`. */
  private composeParts(index: number, v: Villager, y: number, pose: Pose): void {
    M.root.makeTranslation(v.x, y, v.z)
    M.tmpA.makeRotationAxis(M.axisY, v.facing)
    M.root.multiply(M.tmpA)
    if (pose.lying) {
      M.tmpA.makeRotationAxis(M.axisX, Math.PI / 2)
      M.root.multiply(M.tmpA)
    }
    this.setPart(index, 'chest', { rot: pose.lying ? 0 : pose.lean })
    this.setPart(index, 'head', { rot: 0 })
    this.setPart(index, 'armL', { rot: pose.armL })
    this.setPart(index, 'armR', { rot: pose.armR })
    this.setPart(index, 'legL', { rot: pose.legL })
    this.setPart(index, 'legR', { rot: pose.legR })
  }

  /** Writes one part matrix: root ∘ (pivot ∘ rot ∘ offset | offset).
   * Does not mutate M.root — every part composes from the same base. */
  private setPart(index: number, name: PartName, opts: { rot: number }): void {
    const spec = PART[name]
    const mesh = this.meshes.get(name)
    if (!mesh) return
    if ('pivot' in spec) {
      M.tmpA.makeTranslation(spec.pivot.x, spec.pivot.y, spec.pivot.z)
      M.tmpB.makeRotationAxis(M.axisX, opts.rot)
      M.tmpA.multiply(M.tmpB)
      M.tmpB.makeTranslation(spec.offset.x, spec.offset.y, spec.offset.z)
      M.tmpA.multiply(M.tmpB)
    } else {
      M.tmpA.makeTranslation(spec.offset.x, spec.offset.y, spec.offset.z)
    }
    M.tmpB.copy(M.root).multiply(M.tmpA)
    mesh.setMatrixAt(index, M.tmpB)
  }
}
