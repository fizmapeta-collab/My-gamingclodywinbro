/**
 * First-person weapon viewmodels (spec art_08v4uNOl, этап «оружие»).
 * No CC0 viewmodels exist in the repo or the KayKit packs (findings
 * art_DCam0Xet §5 — those are fantasy melee props), so the models are
 * built from primitives at a comparable stylized quality and shaded with
 * the shared toon ramp. Animations are procedural AnimationClips (draw /
 * reload / aim / knife attack) driven by the engine AnimationStateMachine
 * with one-shot states clamped when finished.
 */

import * as THREE from 'three'
import { AnimationStateMachine, type AnimationStateName } from '../engine/animation'
import type { WeaponId } from './weapons'
import type { SkinDef } from './shop'

interface PoseKeyframe {
  t: number
  pos: [number, number, number]
  rot: [number, number, number]
}

interface ViewModelBuild {
  group: THREE.Group
  muzzle: THREE.Object3D
  clips: THREE.AnimationClip[]
  hipPos: [number, number, number]
  aimPos: [number, number, number]
}

/** Shared toon materials — one instance per color, reused across meshes. */
function makeMaterials(ramp: THREE.DataTexture, skin?: SkinDef): {
  body: THREE.MeshToonMaterial
  dark: THREE.MeshToonMaterial
  accent: THREE.MeshToonMaterial
  steel: THREE.MeshToonMaterial
} {
  return {
    // The equipped skin paints the metal body and the accent parts; dark
    // (grips) and steel (blades, scope glass) stay service-neutral.
    body: new THREE.MeshToonMaterial({ color: skin?.body ?? 0x4a5261, gradientMap: ramp }),
    dark: new THREE.MeshToonMaterial({ color: 0x23262e, gradientMap: ramp }),
    accent: new THREE.MeshToonMaterial({ color: skin?.accent ?? 0x6b5b3e, gradientMap: ramp }),
    steel: new THREE.MeshToonMaterial({ color: 0xc2ccd6, gradientMap: ramp }),
  }
}

function box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  mesh.position.set(x, y, z)
  return mesh
}

/** Barrel/scope cylinder lying along -Z. */
function tube(mat: THREE.Material, r: number, len: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), mat)
  mesh.rotation.x = Math.PI / 2
  mesh.position.set(x, y, z)
  return mesh
}

function buildRifle(ramp: THREE.DataTexture, skin?: SkinDef): ViewModelBuild {
  const m = makeMaterials(ramp, skin)
  const body = new THREE.Group()
  body.name = 'body'
  body.add(box(m.body, 0.09, 0.11, 0.5, 0, 0, 0))
  body.add(tube(m.dark, 0.02, 0.4, 0, 0.02, -0.42))
  body.add(box(m.accent, 0.07, 0.07, 0.24, 0, 0, -0.3))
  body.add(box(m.accent, 0.07, 0.1, 0.24, 0, -0.01, 0.32))
  body.add(box(m.dark, 0.05, 0.12, 0.06, 0, -0.1, 0.1))
  body.add(box(m.dark, 0.02, 0.04, 0.02, 0, 0.075, -0.55))
  body.add(box(m.dark, 0.04, 0.035, 0.05, 0, 0.075, 0.1))

  const magazine = new THREE.Group()
  magazine.name = 'magazine'
  magazine.add(box(m.dark, 0.05, 0.18, 0.09, 0, -0.13, 0.02))
  magazine.children[0]!.rotation.x = -0.12
  body.add(magazine)

  const muzzle = new THREE.Object3D()
  muzzle.name = 'muzzle'
  muzzle.position.set(0, 0.02, -0.64)
  body.add(muzzle)

  const group = new THREE.Group()
  group.add(body)
  return { group, muzzle, clips: [], hipPos: [0.22, -0.2, -0.5], aimPos: [0, -0.09, -0.38] }
}

function buildPistol(ramp: THREE.DataTexture, skin?: SkinDef): ViewModelBuild {
  const m = makeMaterials(ramp, skin)
  const body = new THREE.Group()
  body.name = 'body'
  body.add(box(m.body, 0.05, 0.07, 0.26, 0, 0.02, -0.05))
  const grip = box(m.dark, 0.045, 0.15, 0.07, 0, -0.08, 0.05)
  grip.rotation.x = 0.25
  body.add(grip)
  body.add(box(m.dark, 0.015, 0.03, 0.02, 0, 0.07, -0.16))
  body.add(box(m.dark, 0.03, 0.025, 0.03, 0, 0.065, 0.06))

  const magazine = new THREE.Group()
  magazine.name = 'magazine'
  magazine.add(box(m.dark, 0.035, 0.1, 0.05, 0, -0.1, 0.055))
  body.add(magazine)

  const muzzle = new THREE.Object3D()
  muzzle.name = 'muzzle'
  muzzle.position.set(0, 0.02, -0.2)
  body.add(muzzle)

  const group = new THREE.Group()
  group.add(body)
  return { group, muzzle, clips: [], hipPos: [0.18, -0.14, -0.34], aimPos: [0, -0.05, -0.28] }
}

function buildSniper(ramp: THREE.DataTexture, skin?: SkinDef): ViewModelBuild {
  const m = makeMaterials(ramp, skin)
  const body = new THREE.Group()
  body.name = 'body'
  body.add(box(m.body, 0.085, 0.1, 0.45, 0, 0, 0.05))
  body.add(tube(m.dark, 0.017, 0.62, 0, 0.015, -0.5))
  body.add(box(m.accent, 0.08, 0.09, 0.34, 0, -0.01, 0.38))
  body.add(box(m.dark, 0.05, 0.12, 0.06, 0, -0.1, 0.12))
  // Scope: tube + two rings + lens.
  body.add(tube(m.dark, 0.034, 0.24, 0, 0.1, -0.08))
  body.add(tube(m.body, 0.04, 0.02, 0, 0.1, -0.17))
  body.add(tube(m.body, 0.04, 0.02, 0, 0.1, 0.01))
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.03, 12), new THREE.MeshBasicMaterial({ color: 0x9fd8ff }))
  lens.position.set(0, 0.1, -0.2)
  lens.rotation.y = Math.PI
  body.add(lens)

  const magazine = new THREE.Group()
  magazine.name = 'magazine'
  magazine.add(box(m.dark, 0.05, 0.13, 0.08, 0, -0.1, 0.0))
  body.add(magazine)

  const muzzle = new THREE.Object3D()
  muzzle.name = 'muzzle'
  muzzle.position.set(0, 0.015, -0.82)
  body.add(muzzle)

  const group = new THREE.Group()
  group.add(body)
  return { group, muzzle, clips: [], hipPos: [0.24, -0.22, -0.55], aimPos: [0, -0.1, -0.3] }
}

function buildKnife(ramp: THREE.DataTexture, skin?: SkinDef): ViewModelBuild {
  const m = makeMaterials(ramp, skin)
  const body = new THREE.Group()
  body.name = 'body'
  // Blade: flat slab with a beveled tip wedge.
  body.add(box(m.steel, 0.012, 0.05, 0.26, 0, 0.01, -0.16))
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.09, 4), m.steel)
  tip.rotation.x = -Math.PI / 2
  tip.rotation.z = Math.PI / 4
  tip.position.set(0, 0.01, -0.33)
  body.add(tip)
  body.add(box(m.dark, 0.016, 0.075, 0.02, 0, 0, -0.02))
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.13, 8), m.accent)
  handle.rotation.x = Math.PI / 2
  handle.position.set(0, -0.01, 0.07)
  body.add(handle)

  const muzzle = new THREE.Object3D()
  muzzle.name = 'muzzle'
  muzzle.position.set(0, 0, -0.3)
  body.add(muzzle)

  const group = new THREE.Group()
  group.add(body)
  // Knife sits higher and closer — it is read at melee range.
  return { group, muzzle, clips: [], hipPos: [0.26, -0.22, -0.45], aimPos: [0.08, -0.12, -0.4] }
}

function restPose(): PoseKeyframe[] {
  // A 1 s hold at the base pose — long enough that crossfade warp math
  // (even if re-enabled) never stretches it across a one-shot.
  return [
    { t: 0, pos: [0, 0, 0], rot: [0, 0, 0] },
    { t: 1, pos: [0, 0, 0], rot: [0, 0, 0] },
  ]
}

function clipFromPoses(name: string, bodyKeys: PoseKeyframe[], magKeys: { t: number; y: number }[] = []): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = []
  const times = bodyKeys.map((k) => k.t)
  const posValues: number[] = []
  const quatValues: number[] = []
  const euler = new THREE.Euler()
  const quat = new THREE.Quaternion()
  for (const k of bodyKeys) {
    posValues.push(...k.pos)
    euler.set(k.rot[0], k.rot[1], k.rot[2])
    quat.setFromEuler(euler)
    quatValues.push(quat.x, quat.y, quat.z, quat.w)
  }
  tracks.push(new THREE.VectorKeyframeTrack('body.position', times, posValues))
  tracks.push(new THREE.QuaternionKeyframeTrack('body.quaternion', times, quatValues))
  if (magKeys.length > 0) {
    tracks.push(
      new THREE.VectorKeyframeTrack(
        'magazine.position',
        magKeys.map((k) => k.t),
        magKeys.flatMap((k) => [0, k.y, 0]),
      ),
    )
  }
  return new THREE.AnimationClip(name, bodyKeys[bodyKeys.length - 1]?.t ?? 0, tracks)
}

/** Weapon-specific one-shot and hold clips, in the mixer's root space. */
function buildClips(id: WeaponId, build: ViewModelBuild): THREE.AnimationClip[] {
  const [ax, ay, az] = build.aimPos
  const [hx, hy, hz] = build.hipPos
  const aimDelta: [number, number, number] = [ax - hx, ay - hy, az - hz]

  const draw = clipFromPoses('draw', [
    { t: 0, pos: [0, -0.4, 0.15], rot: [0.9, -0.4, 0] },
    { t: 0.3, pos: [0, 0, 0], rot: [0, 0, 0] },
  ])

  const reload = clipFromPoses(
    'reload',
    [
      { t: 0, pos: [0, 0, 0], rot: [0, 0, 0] },
      { t: 0.25, pos: [0, -0.02, 0.04], rot: [0.15, 0, 0.3] },
      { t: 1.3, pos: [0, -0.02, 0.04], rot: [0.15, 0, 0.3] },
      { t: 1.6, pos: [0, 0, 0], rot: [0, 0, 0] },
    ],
    [
      { t: 0, y: 0 },
      { t: 0.3, y: -0.22 },
      { t: 1.0, y: -0.22 },
      { t: 1.25, y: 0 },
      { t: 1.6, y: 0 },
    ],
  )

  const aim = clipFromPoses('aim', [
    { t: 0, pos: [0, 0, 0], rot: [0, 0, 0] },
    { t: 0.25, pos: aimDelta, rot: [0, 0, 0] },
  ])

  const clips = [clipFromPoses('hip', restPose()), draw, reload, aim]
  if (id === 'knife') {
    clips.push(
      clipFromPoses('attack', [
        { t: 0, pos: [0, 0, 0], rot: [0, 0, 0] },
        { t: 0.12, pos: [0.03, 0.02, 0.05], rot: [-0.5, 0.6, 0.2] },
        { t: 0.28, pos: [-0.05, 0, -0.12], rot: [0.7, -0.5, -0.3] },
        { t: 0.45, pos: [0, 0, 0], rot: [0, 0, 0] },
      ]),
    )
  }
  return clips
}

const STATE_OPTIONS = {
  hip: { fadeIn: 0.12 },
  draw: { loop: THREE.LoopOnce, clampWhenFinished: true, fadeIn: 0.05 },
  reload: { loop: THREE.LoopOnce, clampWhenFinished: true, fadeIn: 0.05 },
  aim: { loop: THREE.LoopOnce, clampWhenFinished: true, fadeIn: 0.12 },
  attack: { loop: THREE.LoopOnce, clampWhenFinished: true, fadeIn: 0.05 },
} as const

export type ViewModelStateName = keyof typeof STATE_OPTIONS

export interface ViewModel {
  readonly id: WeaponId
  /** Attach to the camera; carries the hip offset. */
  readonly group: THREE.Group
  readonly machine: AnimationStateMachine
  readonly muzzle: THREE.Object3D
  /** The applied skin palette (service defaults when no skin is equipped). */
  readonly paint: { body: number; accent: number }
  play(state: ViewModelStateName): void
  update(dt: number): void
  /** True while a one-shot (draw/reload/attack) is still playing. */
  busy(): boolean
  dispose(): void
}

/** States that play to the end and hold before returning to hip/aim. */
const ONE_SHOTS: readonly ViewModelStateName[] = ['draw', 'reload', 'attack']

const BUILDERS: Record<WeaponId, (ramp: THREE.DataTexture, skin?: SkinDef) => ViewModelBuild> = {
  rifle: buildRifle,
  pistol: buildPistol,
  sniper: buildSniper,
  knife: buildKnife,
}

/** Builds one viewmodel and its animation state machine, in the skin's paint. */
export function createViewModel(id: WeaponId, ramp: THREE.DataTexture, skin?: SkinDef): ViewModel {
  const build = BUILDERS[id](ramp, skin)
  build.group.name = `viewmodel-${id}`
  build.group.position.set(...build.hipPos)
  // Compensate the wide 75° FOV: unscaled, a half-meter weapon at 0.5 m
  // fills the frame. The inward yaw shows the flank of the gun instead of
  // the end-on tail, so the silhouette reads.
  build.group.scale.setScalar(0.6)
  build.group.rotation.y = 0.3
  const clips = buildClips(id, build)
  const mixer = new THREE.AnimationMixer(build.group)
  const clipMap: Record<AnimationStateName, string> = {
    hip: 'hip', draw: 'draw', reload: 'reload', aim: 'aim', attack: 'attack',
  }
  const machine = new AnimationStateMachine(mixer, clips, clipMap, STATE_OPTIONS)
  machine.play('hip')
  return {
    id,
    group: build.group,
    machine,
    muzzle: build.muzzle,
    paint: { body: skin?.body ?? 0x4a5261, accent: skin?.accent ?? 0x6b5b3e },
    play: (state) => machine.play(state),
    update: (dt) => machine.update(dt),
    busy: () => ONE_SHOTS.includes(machine.state as ViewModelStateName) && !machine.isFinished(),
    dispose: () => {
      build.group.parent?.remove(build.group)
      mixer.stopAllAction()
      mixer.uncacheRoot(build.group)
    },
  }
}
