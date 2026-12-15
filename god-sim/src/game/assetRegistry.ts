/**
 * Asset registry (spec art_Bq4aCv5s §4): every model, texture and sound the
 * game ships, listed in one place and loaded through three.js loaders.
 * `MODEL_FILES` / `AUDIO_FILES` / `SPLAT_FILES` are the testable source of
 * truth — the registry test reads them from disk, so a missing or corrupt
 * file fails CI instead of showing a hole in the world.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

// ── Models (GLB, CC0 packs — see LICENSE.md in each folder) ────────────────

import barbarianUrl from '../assets/characters/barbarian.glb?url'
import druidUrl from '../assets/characters/druid.glb?url'
import engineerUrl from '../assets/characters/engineer.glb?url'
import knightUrl from '../assets/characters/knight.glb?url'
import mageUrl from '../assets/characters/mage.glb?url'
import rangerUrl from '../assets/characters/ranger.glb?url'
import rogueUrl from '../assets/characters/rogue.glb?url'
import rogueHoodedUrl from '../assets/characters/rogue_hooded.glb?url'
import animLibraryUrl from '../assets/characters/anim-library.glb?url'
import campfireBaseUrl from '../assets/props/campfire-base.glb?url'
import campfireLogsUrl from '../assets/props/campfire-logs.glb?url'
import bush1Url from '../assets/nature/Bush_1_A.glb?url'
import bush2Url from '../assets/nature/Bush_2_C.glb?url'
import grass1Url from '../assets/nature/Grass_1_A.glb?url'
import grass2Url from '../assets/nature/Grass_1_C.glb?url'
import grass3Url from '../assets/nature/Grass_2_B.glb?url'
import rock1Url from '../assets/nature/Rock_1.glb?url'
import rock2Url from '../assets/nature/Rock_2.glb?url'
import tree1Url from '../assets/nature/Tree_1_A.glb?url'
import tree2Url from '../assets/nature/Tree_1_B.glb?url'
import tree3Url from '../assets/nature/Tree_2_A.glb?url'
import tree4Url from '../assets/nature/Tree_3_A.glb?url'
import tree5Url from '../assets/nature/Tree_4_A.glb?url'
import tentUrl from '../assets/buildings/building_tent_green.glb?url'
import marketUrl from '../assets/buildings/building_market_green.glb?url'
import wellUrl from '../assets/buildings/building_well_green.glb?url'
import watchtowerUrl from '../assets/buildings/building_watchtower_green.glb?url'
import churchUrl from '../assets/buildings/building_church_green.glb?url'
import soilUrl from '../assets/farm/soil.glb?url'
import wheatUrl from '../assets/farm/wheat.glb?url'
import cornUrl from '../assets/farm/corn.glb?url'
import carrotUrl from '../assets/farm/carrot.glb?url'
import haystackUrl from '../assets/farm/haystack-round.glb?url'
import fenceUrl from '../assets/farm/fence.glb?url'

/** Villager bodies: eight rigged CC0 KayKit humans (no skeleton enemies). */
export const VILLAGER_MODEL_FILES = [
  'characters/barbarian.glb',
  'characters/druid.glb',
  'characters/engineer.glb',
  'characters/knight.glb',
  'characters/mage.glb',
  'characters/ranger.glb',
  'characters/rogue.glb',
  'characters/rogue_hooded.glb',
] as const

/** Donor animation library (KayKit rig, CC0) — clips only, never rendered. */
export const ANIM_LIBRARY_FILE = 'characters/anim-library.glb'

/** Clip names in the donor library, mapped to villager actions. */
export const ACTION_CLIPS = {
  idle: ['Idle', 'Idle_B', 'Battle_Idle'],
  walk: ['Walking_A', 'Walking_B'],
  work: ['1H_Melee_Attack_Chop', 'Digging', 'PickUp'],
  pray: ['Spellcast_Raise', 'Spellcasting'],
  sleep: ['Lie_Down', 'Lie_Idle', 'Sitting'],
  dying: ['Death_A', 'Death_B'],
  eat: ['Use_Item', 'PickUp'],
} as const

export type VillagerActionName = keyof typeof ACTION_CLIPS

const MODEL_URLS: Readonly<Record<string, string>> = {
  'characters/barbarian.glb': barbarianUrl,
  'characters/druid.glb': druidUrl,
  'characters/engineer.glb': engineerUrl,
  'characters/knight.glb': knightUrl,
  'characters/mage.glb': mageUrl,
  'characters/ranger.glb': rangerUrl,
  'characters/rogue.glb': rogueUrl,
  'characters/rogue_hooded.glb': rogueHoodedUrl,
  'characters/anim-library.glb': animLibraryUrl,
  'props/campfire-base.glb': campfireBaseUrl,
  'props/campfire-logs.glb': campfireLogsUrl,
  'nature/Bush_1_A.glb': bush1Url,
  'nature/Bush_2_C.glb': bush2Url,
  'nature/Grass_1_A.glb': grass1Url,
  'nature/Grass_1_C.glb': grass2Url,
  'nature/Grass_2_B.glb': grass3Url,
  'nature/Rock_1.glb': rock1Url,
  'nature/Rock_2.glb': rock2Url,
  'nature/Tree_1_A.glb': tree1Url,
  'nature/Tree_1_B.glb': tree2Url,
  'nature/Tree_2_A.glb': tree3Url,
  'nature/Tree_3_A.glb': tree4Url,
  'nature/Tree_4_A.glb': tree5Url,
  'buildings/building_tent_green.glb': tentUrl,
  'buildings/building_market_green.glb': marketUrl,
  'buildings/building_well_green.glb': wellUrl,
  'buildings/building_watchtower_green.glb': watchtowerUrl,
  'buildings/building_church_green.glb': churchUrl,
  'farm/soil.glb': soilUrl,
  'farm/wheat.glb': wheatUrl,
  'farm/corn.glb': cornUrl,
  'farm/carrot.glb': carrotUrl,
  'farm/haystack-round.glb': haystackUrl,
  'farm/fence.glb': fenceUrl,
}

/** Every GLB the registry loads (test list — files must exist on disk). */
export const MODEL_FILES: readonly string[] = Object.keys(MODEL_URLS)

// ── Generated textures and audio (see assets/generated/LICENSE.md) ─────────

import terrainGrassUrl from '../assets/generated/terrain-grass.jpg?url'
import terrainRockUrl from '../assets/generated/terrain-rock.jpg?url'
import terrainSandUrl from '../assets/generated/terrain-sand.jpg?url'
import terrainSnowUrl from '../assets/generated/terrain-snow.jpg?url'

/** Splat layers: файлы — истина (тесты), URL-карта — по имени файла. */
export const SPLAT_FILES = ['terrain-grass.jpg', 'terrain-rock.jpg', 'terrain-sand.jpg', 'terrain-snow.jpg'] as const

export const SPLAT_URLS = {
  'terrain-grass.jpg': terrainGrassUrl,
  'terrain-rock.jpg': terrainRockUrl,
  'terrain-sand.jpg': terrainSandUrl,
  'terrain-snow.jpg': terrainSnowUrl,
} as const

import musicCalmUrl from '../assets/audio/music-calm.mp3?url'
import musicExploreUrl from '../assets/audio/music-explore.mp3?url'
import musicSolemnUrl from '../assets/audio/music-solemn.mp3?url'
import ambienceDayUrl from '../assets/audio/ambience-day.mp3?url'
import ambienceNightUrl from '../assets/audio/ambience-night-rain.ogg?url'
import fireCrackleUrl from '../assets/audio/fire-crackle.ogg?url'
import sfxWolfUrl from '../assets/audio/sfx-wolf.mp3?url'
import sfxDeathUrl from '../assets/audio/sfx-death.ogg?url'
import sfxChopUrl from '../assets/audio/sfx-chop.ogg?url'
import sfxFootstepUrl from '../assets/audio/sfx-footstep.ogg?url'
import sfxFaithUrl from '../assets/audio/sfx-faith.ogg?url'
import sfxUiUrl from '../assets/audio/sfx-ui.ogg?url'

/** Music state → loop file (calm village / explore / solemn celebration). */
export const MUSIC_FILES = {
  calm: 'music-calm.mp3',
  explore: 'music-explore.mp3',
  solemn: 'music-solemn.mp3',
} as const

export const AUDIO_FILES: Readonly<Record<string, string>> = {
  'music-calm.mp3': musicCalmUrl,
  'music-explore.mp3': musicExploreUrl,
  'music-solemn.mp3': musicSolemnUrl,
  'ambience-day.mp3': ambienceDayUrl,
  'ambience-night-rain.ogg': ambienceNightUrl,
  'fire-crackle.ogg': fireCrackleUrl,
  'sfx-wolf.mp3': sfxWolfUrl,
  'sfx-death.ogg': sfxDeathUrl,
  'sfx-chop.ogg': sfxChopUrl,
  'sfx-footstep.ogg': sfxFootstepUrl,
  'sfx-faith.ogg': sfxFaithUrl,
  'sfx-ui.ogg': sfxUiUrl,
}

/** Every audio file the registry loads (test list — files must exist). */
export const AUDIO_FILE_LIST: readonly string[] = Object.keys(AUDIO_FILES)

// ── Loading ────────────────────────────────────────────────────────────────

/** A loaded GLB scene template: clones are made per placement. */
export interface LoadedModel {
  scene: THREE.Object3D
  /** Height of the model's bounding box (for grounding and scaling). */
  height: number
}

/** Loaded world assets: models, splat textures and decoded audio buffers. */
export interface AssetBundle {
  models: Map<string, LoadedModel>
  /** Animation clips from the donor library, by clip name. */
  clips: Map<string, THREE.AnimationClip>
  splat: {
    grass: THREE.Texture
    rock: THREE.Texture
    sand: THREE.Texture
    snow: THREE.Texture
  }
  audio: Map<string, ArrayBuffer>
}

function measureHeight(obj: THREE.Object3D): number {
  const box = new THREE.Box3().setFromObject(obj)
  return Math.max(0.001, box.max.y - box.min.y)
}

/**
 * Loads every registered asset. Files that fail individually reject the
 * whole bundle — the game would rather not boot than boot half-dressed
 * (the asset registry test keeps that from ever happening in CI).
 */
export async function loadAssets(onProgress?: (done: number, total: number) => void): Promise<AssetBundle> {
  const models = new Map<string, LoadedModel>()
  const clips = new Map<string, THREE.AnimationClip>()
  const audio = new Map<string, ArrayBuffer>()
  const loader = new GLTFLoader()
  const total = MODEL_FILES.length + SPLAT_FILES.length + AUDIO_FILE_LIST.length
  let done = 0
  const step = (): void => {
    done += 1
    onProgress?.(done, total)
  }

  await Promise.all([
    ...MODEL_FILES.map(async (key) => {
      const gltf = await loader.loadAsync(MODEL_URLS[key] as string)
      const scene = gltf.scene
      // Keep the ORIGINAL gltf.scene: cloning it here would detach every
      // SkinnedMesh from its skeleton (the clone's meshes keep referencing
      // the source skeleton's bones, so SkeletonUtils.clone on this template
      // maps no bones and the rigged characters collapse to invisible points).
      scene.traverse((node) => {
        const mesh = node as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = true
          mesh.receiveShadow = true
        }
      })
      models.set(key, { scene, height: measureHeight(gltf.scene) })
      for (const clip of gltf.animations) clips.set(clip.name, clip)
      step()
    }),
    ...SPLAT_FILES.map(async (file) => {
      const texture = await new Promise<THREE.Texture>((resolve, reject) => {
        const texLoader = new THREE.TextureLoader()
        texLoader.load(SPLAT_URLS[file as keyof typeof SPLAT_URLS], resolve, undefined, reject)
      })
      texture.wrapS = THREE.RepeatWrapping
      texture.wrapT = THREE.RepeatWrapping
      texture.colorSpace = THREE.SRGBColorSpace
      splatTextures.set(file, texture)
      step()
    }),
    ...AUDIO_FILE_LIST.map(async (file) => {
      const response = await fetch(AUDIO_FILES[file] as string)
      if (!response.ok) throw new Error(`audio ${file}: HTTP ${response.status}`)
      audio.set(file, await response.arrayBuffer())
      step()
    }),
  ])

  return {
    models,
    clips,
    splat: {
      grass: splatTextures.get('terrain-grass.jpg') as THREE.Texture,
      rock: splatTextures.get('terrain-rock.jpg') as THREE.Texture,
      sand: splatTextures.get('terrain-sand.jpg') as THREE.Texture,
      snow: splatTextures.get('terrain-snow.jpg') as THREE.Texture,
    },
    audio,
  }
}

const splatTextures = new Map<string, THREE.Texture>()
