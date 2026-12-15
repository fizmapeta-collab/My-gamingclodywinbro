/**
 * Asset registry (spec art_08v4uNOl, Этап-2 боты), following the god-sim
 * pattern: a single listed source of truth the registry test reads.
 * Rigged KayKit soldier bodies + the donor clip library (anim-library).
 * The registry test reads MODEL_FILES from disk (GLB magic + presence),
 * so a missing or corrupt file fails CI instead of booting half-dressed.
 */

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import knightUrl from '../assets/characters/knight.glb?url'
import rangerUrl from '../assets/characters/ranger.glb?url'
import rogueUrl from '../assets/characters/rogue.glb?url'
import engineerUrl from '../assets/characters/engineer.glb?url'
import animLibraryUrl from '../assets/characters/anim-library.glb?url'

/** Rigged KayKit human bodies the soldier bots round-robin across. */
export const SOLDIER_MODEL_FILES = [
  'characters/knight.glb',
  'characters/ranger.glb',
  'characters/rogue.glb',
  'characters/engineer.glb',
] as const

/** Donor animation library (KayKit rig) — clips only, never rendered. */
export const ANIM_LIBRARY_FILE = 'characters/anim-library.glb'

const MODEL_URLS: Readonly<Record<string, string>> = {
  'characters/knight.glb': knightUrl,
  'characters/ranger.glb': rangerUrl,
  'characters/rogue.glb': rogueUrl,
  'characters/engineer.glb': engineerUrl,
  'characters/anim-library.glb': animLibraryUrl,
}

/** Every GLB the registry loads (test list — files must exist on disk). */
export const MODEL_FILES: readonly string[] = Object.keys(MODEL_URLS)

/** Every audio file the registry loads (test list — files must exist). */
export const AUDIO_FILES: readonly string[] = []

export interface LoadedModel {
  scene: THREE.Object3D
  /** Height of the model's bounding box (for grounding and scaling). */
  height: number
}

export interface AssetBundle {
  models: Map<string, LoadedModel>
  /** Animation clips from the donor library, by clip name. */
  clips: Map<string, THREE.AnimationClip>
  audio: Map<string, ArrayBuffer>
}

function measureHeight(obj: THREE.Object3D): number {
  const box = new THREE.Box3().setFromObject(obj)
  return Math.max(0.001, box.max.y - box.min.y)
}

/**
 * Loads every registered model and its clips. Files that fail individually
 * reject the whole bundle — the game would rather not boot than boot
 * half-dressed (the registry test keeps that from happening in CI).
 */
export async function loadAssets(onProgress?: (done: number, total: number) => void): Promise<AssetBundle> {
  const models = new Map<string, LoadedModel>()
  const clips = new Map<string, THREE.AnimationClip>()
  const audio = new Map<string, ArrayBuffer>()
  const loader = new GLTFLoader()
  const total = MODEL_FILES.length
  let done = 0

  await Promise.all(
    MODEL_FILES.map(async (key) => {
      const gltf = await loader.loadAsync(MODEL_URLS[key] as string)
      const scene = gltf.scene
      // Keep the ORIGINAL gltf.scene as the clone template: cloning it here
      // would detach every SkinnedMesh from its skeleton, so downstream
      // SkeletonUtils.clone would map no bones and rigged bots would
      // collapse to invisible points (god-sim PR #13 lesson).
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = true
          mesh.receiveShadow = true
        }
      })
      models.set(key, { scene, height: measureHeight(scene) })
      for (const clip of gltf.animations) clips.set(clip.name, clip)
      done += 1
      onProgress?.(done, total)
    }),
  )

  return { models, clips, audio }
}
