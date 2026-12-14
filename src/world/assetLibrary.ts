import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import * as THREE from 'three'

/**
 * Asset loading: every GLB is bundled in the repo (src/assets) and resolved
 * by Vite at build time, so the build stays self-sufficient and offline.
 */
import liraUrl from '../assets/characters/lira.glb?url'
import enemyUrl from '../assets/characters/enemy.glb?url'
import bossUrl from '../assets/characters/boss.glb?url'
import columnUrl from '../assets/environment/column_round_short.glb?url'
import archGothicUrl from '../assets/environment/arch_gothic.glb?url'
import archRoundUrl from '../assets/environment/arch_round.glb?url'
import bricksUrl from '../assets/environment/bricks.glb?url'
import chestUrl from '../assets/environment/chest.glb?url'
import barrelUrl from '../assets/environment/barrel.glb?url'
import bushRoundUrl from '../assets/environment/bush_round.glb?url'
import bushLargeUrl from '../assets/environment/bush_large.glb?url'
import wallWoodUrl from '../assets/environment/wall_wood.glb?url'
import wallWindowUrl from '../assets/environment/wall_wood_window_glass.glb?url'
import wallDoorUrl from '../assets/environment/wall_wood_door.glb?url'
import roofUrl from '../assets/environment/roof.glb?url'
import roofGableUrl from '../assets/environment/roof_gable.glb?url'
import balconyWallUrl from '../assets/environment/balcony_wall.glb?url'
import chimneyUrl from '../assets/environment/chimney.glb?url'
import lanternUrl from '../assets/environment/lantern.glb?url'
import fenceUrl from '../assets/environment/fence.glb?url'
import treeUrl from '../assets/environment/tree.glb?url'
import treeHighUrl from '../assets/environment/tree_high.glb?url'
import plantUrl from '../assets/environment/plant.glb?url'
import rocksUrl from '../assets/environment/rocks_high.glb?url'
import stonesUrl from '../assets/environment/stones.glb?url'

/** Every bundled model with its load URL and a nominal height for scaling. */
export const ASSET_URLS = {
  characters: {
    lira: liraUrl,
    enemy: enemyUrl,
    boss: bossUrl,
  },
  environment: {
    column_round_short: columnUrl,
    arch_gothic: archGothicUrl,
    arch_round: archRoundUrl,
    bricks: bricksUrl,
    chest: chestUrl,
    barrel: barrelUrl,
    bush_round: bushRoundUrl,
    bush_large: bushLargeUrl,
    wall_wood: wallWoodUrl,
    wall_wood_window_glass: wallWindowUrl,
    wall_wood_door: wallDoorUrl,
    roof: roofUrl,
    roof_gable: roofGableUrl,
    balcony_wall: balconyWallUrl,
    chimney: chimneyUrl,
    lantern: lanternUrl,
    fence: fenceUrl,
    tree: treeUrl,
    tree_high: treeHighUrl,
    plant: plantUrl,
    rocks_high: rocksUrl,
    stones: stonesUrl,
  },
} as const

export type CharacterAssetName = keyof typeof ASSET_URLS.characters
export type EnvironmentAssetName = keyof typeof ASSET_URLS.environment

/** Loads every bundled GLB once and hands out clones of the loaded scenes. */
export class AssetLibrary {
  private readonly cache = new Map<string, GLTF>()

  /** Loads all models; resolves after every GLB is parsed. */
  async loadAll(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const groups = [ASSET_URLS.characters, ASSET_URLS.environment] as const
    const entries: Array<readonly [string, string]> = groups.flatMap((group) =>
      Object.entries(group).map(([name, url]) => [name, url] as const),
    )
    const loader = new GLTFLoader()
    let loaded = 0
    const total = entries.length
    await Promise.all(
      entries.map(async ([name, url]) => {
        const gltf = await loader.loadAsync(url)
        this.cache.set(name, gltf)
        loaded += 1
        onProgress?.(loaded, total)
      }),
    )
  }

  has(name: string): boolean {
    return this.cache.has(name)
  }

  /** A fresh clone of the loaded scene graph (materials shared). */
  clone(name: string): THREE.Object3D {
    const gltf = this.cache.get(name)
    if (!gltf) throw new Error(`Asset not loaded: ${name}`)
    return gltf.scene.clone(true)
  }

  /** The loaded clips of a character model (shareable across clones). */
  clips(name: string): THREE.AnimationClip[] {
    const gltf = this.cache.get(name)
    if (!gltf) throw new Error(`Asset not loaded: ${name}`)
    return gltf.animations
  }

  /** Raw loaded scene of a model, for measuring its nominal size. */
  scene(name: string): THREE.Object3D {
    const gltf = this.cache.get(name)
    if (!gltf) throw new Error(`Asset not loaded: ${name}`)
    return gltf.scene
  }
}

/** Measures the bounding box height of an object in world space. */
export function measureHeight(object: THREE.Object3D): number {
  const box = new THREE.Box3().setFromObject(object)
  return Math.max(0.001, box.max.y - box.min.y)
}

/** The installed library, or null before boot has installed one. */
export function trySharedAssets(): AssetLibrary | null {
  return shared
}

let shared: AssetLibrary | null = null

/**
 * Installs the process-wide asset library. Entities build characters from it
 * by default, so chapter code keeps its plain `new Enemy(kit)` surface.
 */
export function setSharedAssetLibrary(library: AssetLibrary): void {
  shared = library
}

/** The installed library; throws before boot has installed one. */
export function sharedAssets(): AssetLibrary {
  if (!shared) throw new Error('Asset library not installed — call setSharedAssetLibrary at boot')
  return shared
}
