import * as THREE from 'three'
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { createOutlineMaterial } from './celShading'
import { AnimationStateMachine, type ClipMap } from './animation'
import { measureHeight, type AssetLibrary, type CharacterAssetName } from './assetLibrary'
import { buildProceduralHumanoid, proceduralClips } from './procedural'

/**
 * Character rigs built from rigged GLB models: the loaded scene is cloned
 * (bones included), re-materialized as cel-shading, given inverted-hull
 * outlines that follow the skeleton, normalized to a target height and wired
 * to an AnimationStateMachine.
 */

export interface CharacterRig {
  /** Add to the scene; the root's position/orientation drives the model. */
  readonly root: THREE.Group
  /** Advances the mixer and one-shot state bookkeeping. */
  update(dt: number): void
  play(state: string): void
  readonly state: string | null
  /** True when the current one-shot state finished its first loop. */
  oneShotFinished(): boolean
}

export interface CharacterBuildOptions {
  /** Target height in world units (meters). */
  height: number
  /** Multiplies the material color for tinting (e.g. shadowy enemies). */
  tint?: THREE.Color
  clipMap: ClipMap
  oneShotStates?: string[]
}

/** Toon-renders every mesh of a character and attaches outlines. */
function stylize(
  root: THREE.Object3D,
  ramp: THREE.DataTexture,
  tint: THREE.Color | undefined,
): void {
  // Collect meshes first: attaching outline children during traverse() would
  // make the walker visit the fresh outlines forever (stack overflow).
  const meshes: THREE.Mesh[] = []
  root.traverse((node) => {
    if ('isMesh' in node && node.isMesh) meshes.push(node as THREE.Mesh)
  })

  for (const mesh of meshes) {
    const source = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const textured = source as THREE.MeshStandardMaterial
    const material = new THREE.MeshToonMaterial({
      color: tint ? new THREE.Color(textured.color ?? 0xffffff).multiply(tint) : (textured.color ?? 0xffffff),
      map: textured.map ?? null,
      gradientMap: ramp,
    })
    mesh.material = material
    mesh.castShadow = true
    mesh.receiveShadow = true

    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      const skinned = mesh as THREE.SkinnedMesh
      // Outline skinned with the same skeleton so it follows the animation.
      const outline = new THREE.SkinnedMesh(skinned.geometry, createOutlineMaterial())
      outline.name = 'outline'
      outline.bind(skinned.skeleton, skinned.bindMatrix)
      outline.frustumCulled = false
      skinned.add(outline)
    } else {
      const outline = new THREE.Mesh(mesh.geometry, createOutlineMaterial())
      outline.name = 'outline'
      outline.scale.multiplyScalar(1.04)
      mesh.add(outline)
    }
  }
}

export interface BuildCharacterArgs {
  /** Bundled asset library; null selects the procedural fallback rig. */
  library: AssetLibrary | null
  ramp: THREE.DataTexture
  asset: CharacterAssetName
  options: CharacterBuildOptions
}

/** Builds a rig from a bundled GLB: clone, stylize, scale, wire animations.
 * When the library is unavailable (headless tests, failed loads), builds the
 * procedural humanoid fallback instead. */
export function buildCharacter({ library, ramp, asset, options }: BuildCharacterArgs): CharacterRig {
  const model = library !== null ? skeletonClone(library.scene(asset)) : buildProceduralHumanoid(options.height, 0x8899bb).root
  const nominalHeight = library !== null
    ? measureHeight(library.scene(asset))
    : measureHeight(model)
  if (library !== null) {
    model.scale.setScalar(options.height / nominalHeight)
    // Ground-align: the model's lowest point sits at the root's origin.
    const box = new THREE.Box3().setFromObject(model)
    model.position.y = -box.min.y
  }

  // Wrap in a group so the scaling never fights the root's transform.
  const root = new THREE.Group()
  root.add(model)
  if (library !== null) stylize(model, ramp, options.tint ? new THREE.Color(options.tint) : undefined)

  const clips = library !== null ? library.clips(asset) : proceduralClips()
  const mixer = new THREE.AnimationMixer(model)
  const machine = new AnimationStateMachine(mixer, clips, options.clipMap)
  const oneShot = new Set(options.oneShotStates ?? [])

  return {
    root,
    play(state: string): void {
      machine.play(state)
    },
    get state(): string | null {
      return machine.state
    },
    oneShotFinished(): boolean {
      return machine.state !== null && oneShot.has(machine.state) && machine.isFinished()
    },
    update(dt: number): void {
      machine.update(dt)
    },
  }
}

/** Finds the first bone whose name matches `pattern` (for attachments). */
export function findBone(root: THREE.Object3D, pattern: RegExp): THREE.Bone | null {
  let found: THREE.Bone | null = null
  root.traverse((node) => {
    if (!found && (node as THREE.Bone).isBone && pattern.test(node.name)) found = node as THREE.Bone
  })
  return found
}

/** Clip maps for the three bundled characters. */
export const CLIP_MAPS = {
  lira: {
    idle: 'Idle',
    walk: 'Walk',
    run: 'Run',
    attack: 'SwordSlash',
    dash: 'Roll',
    hit: 'RecieveHit',
    death: 'Death',
    victory: 'Victory',
  } satisfies ClipMap,
  skeleton: {
    idle: 'Idle',
    walk: 'Walking_A',
    run: 'Running_A',
    attack: '1H_Melee_Attack_Slice_Horizontal',
    hit: 'Hit_A',
    death: 'Death_A',
  } satisfies ClipMap,
} as const
