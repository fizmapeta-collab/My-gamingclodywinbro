/**
 * THREE adapter for villagers (spec art_Bq4aCv5s §2 + §4): rigged CC0
 * KayKit human models (faces, arms, legs) animated from a shared donor
 * clip library — walk, work, pray, sleep, eat and the death animation
 * from stage 3's dying logic. No skeleton-humanoid: the donor model is
 * only a clip source and is never rendered.
 *
 * Perf contract (spec §2): ≤ 50 villagers, mixers updated phase-shifted
 * (each villager owns an animSlot; one slot per frame), distant villagers
 * freeze in an LOD pose. Until `attach()` delivers the GLB bundle the
 * renderer is invisible — the loading screen covers the wait.
 */
import * as THREE from 'three'
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { AssetBundle, LoadedModel } from '../game/assetRegistry'
import { ACTION_CLIPS, VILLAGER_MODEL_FILES, type VillagerActionName } from '../game/assetRegistry'
import { lifeStage, modelScale } from './growth'
import { bestBranch, villagerLevel, type SkillBranch, type SkillLevel } from './skills'
import { villagerAction, type Villager } from './villager'
import type { Settlement } from './settlement'

/** Slots for the phase-shifted animation update. */
export const ANIM_SLOTS = 4
/** Beyond this distance (world units) a villager freezes in an LOD pose. */
export const LOD_DISTANCE = 30
/** KayKit models are ~2 units tall; the world scale is 1.35. */
const VILLAGER_HEIGHT = 1.35
/** Animation crossfade length in seconds. */
const FADE = 0.25
/** Значок уровня: высота над головой и размер спрайта. */
const BADGE_HEIGHT = 2.35
const BADGE_SIZE = 0.55
/** Сгорбленная поза старика: наклон рига вперёд, радианы. */
const ELDER_LEAN = 0.14

/** Цвет значка по уровню: новичок — нейтральный, умелец — бронза, мастер — золото. */
const LEVEL_COLORS: Readonly<Record<SkillLevel, number>> = { novice: 0xbfc6cf, skilled: 0xc98a4a, master: 0xffd76a }

/** Иконка ветки на значке — простая пиктограмма на канве. */
const BRANCH_GLYPHS: Readonly<Record<SkillBranch, string>> = {
  gatherer: '🌿',
  builder: '🔨',
  farmer: '🌾',
  priest: '✨',
}

/** Круглый значок с глифом ветки; цвет — уровень. */
function makeBadgeTexture(branch: SkillBranch, level: SkillLevel): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.beginPath()
    ctx.arc(32, 32, 28, 0, Math.PI * 2)
    ctx.fillStyle = `#${LEVEL_COLORS[level].toString(16).padStart(6, '0')}`
    ctx.fill()
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(40, 30, 10, 0.85)'
    ctx.stroke()
    ctx.font = '30px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#1c1508'
    ctx.fillText(BRANCH_GLYPHS[branch], 32, 34)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Sim action → donor clip list (villagerAction string → ACTION_CLIPS key). */
function clipKeyFor(action: string): VillagerActionName {
  switch (action) {
    case 'walk':
      return 'walk'
    case 'work':
    case 'build':
      return 'work'
    case 'pray':
      return 'pray'
    case 'sleep':
      return 'sleep'
    case 'eat':
      return 'eat'
    case 'dying':
      return 'dying'
    default:
      return 'idle'
  }
}

interface VillagerRig {
  root: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Map<VillagerActionName, THREE.AnimationAction>
  current: VillagerActionName | null
  /** Model variant index (round-robin over the eight CC0 bodies). */
  variant: number
  /** Once-only animations (dying) keep playing to the end. */
  locked: VillagerActionName | null
  /** Значок уровня над головой; null у новичков и детей. */
  badge: THREE.Sprite | null
  /** Ветка на текущем значке (перестановка при смене роли). */
  badgeBranch: SkillBranch | null
  /** Последняя применённая стадия — старение применяется один раз. */
  stage: 'child' | 'adult' | 'elder'
  /** Последний применённый уровень — значок переставляется при росте. */
  level: SkillLevel
  /** Масштаб взрослого рига из createRig (ребёнок умножает его). */
  baseScale: number
}

export class VillagerRenderer {
  private readonly rigs = new Map<number, VillagerRig>()
  private readonly group = new THREE.Group()
  private bundle: AssetBundle | null = null
  private templates: LoadedModel[] = []
  /** Donor clips per action, resolved once from the library. */
  private readonly clipsByAction = new Map<VillagerActionName, THREE.AnimationClip[]>()
  private frame = 0
  /** First paint flag: parents the group once models exist. */
  private attached = false

  constructor(
    scene: THREE.Scene,
    _ramp: THREE.DataTexture,
    /** Terrain height under a villager; flat 0 when omitted. */
    private readonly heightAt: (x: number, z: number) => number = () => 0,
    private readonly capacity: number = 50,
  ) {
    scene.add(this.group)
    this.group.visible = false
  }

  /** True once the GLB bundle is attached and models can spawn. */
  get ready(): boolean {
    return this.bundle !== null
  }

  /**
   * Attaches the loaded asset bundle and builds the clip library. Called
   * once from main after loadAssets resolves; sync() is a no-op before it.
   */
  attach(bundle: AssetBundle): void {
    this.bundle = bundle
    // Eight rigged humans, round-robin across the population.
    this.templates = VILLAGER_MODEL_FILES.map((key) => bundle.models.get(key))
      .filter((m): m is LoadedModel => m !== undefined)
    // Donor clips: the library GLB contributes its animations to `clips`
    // under their own names — resolve the ACTION_CLIPS candidates.
    for (const [action, names] of Object.entries(ACTION_CLIPS) as [VillagerActionName, readonly string[]][]) {
      const found: THREE.AnimationClip[] = []
      for (const name of names) {
        const clip = bundle.clips.get(name)
        if (clip) found.push(clip)
      }
      if (found.length > 0) this.clipsByAction.set(action, found)
    }
    this.group.visible = true
    this.attached = true
  }

  /** Assigns rigs to new villagers (births); dead villagers release theirs. */
  sync(settlement: Settlement): void {
    if (!this.attached) return
    const alive = new Set(settlement.villagers.map((v) => v.id))
    for (const [id, rig] of this.rigs) {
      if (alive.has(id)) continue
      this.group.remove(rig.root)
      rig.mixer.stopAllAction()
      this.rigs.delete(id)
    }
    for (const v of settlement.villagers) {
      if (this.rigs.has(v.id)) continue
      if (this.rigs.size >= this.capacity) continue
      const rig = this.createRig(v.id)
      this.rigs.set(v.id, rig)
      this.group.add(rig.root)
    }
  }

  private createRig(id: number): VillagerRig {
    const template = this.templates[id % Math.max(1, this.templates.length)]
    if (!template || !this.bundle) throw new Error('VillagerRenderer: attach() must run before sync()')
    const root = skeletonClone(template.scene) as THREE.Group
    const baseScale = VILLAGER_HEIGHT / template.height
    root.scale.setScalar(baseScale)
    // Skinned meshes must not be frustum-culled: their bounding sphere does
    // not follow the bones, and culling recomputes it through bone transforms
    // that can be mid-bind during the first frames (renderer crash).
    root.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false
    })
    const mixer = new THREE.AnimationMixer(root)
    const actions = new Map<VillagerActionName, THREE.AnimationAction>()
    for (const [action, clips] of this.clipsByAction) {
      const clip = clips[id % clips.length]
      if (clip) actions.set(action, mixer.clipAction(clip))
    }
    const rig: VillagerRig = { root, mixer, actions, current: null, variant: id, locked: null, badge: null, badgeBranch: null, stage: 'adult', level: 'novice', baseScale }
    return rig
  }

  /**
   * Применяет развитие к ригу: масштаб ребёнка (растёт), седина и
   * сгорбленность старика, значок уровня над головой. Вызывается из
   * update() каждый кадр — дешёвые сравнения, тяжёлая работа только
   * при смене стадии/уровня.
   */
  private applyGrowth(rig: VillagerRig, v: Villager, settlement: Settlement): void {
    const stage = lifeStage(v.age, settlement.epoch, settlement.config)
    rig.root.scale.setScalar(rig.baseScale * modelScale(v.age, settlement.config))
    // Сгорбленность старика: наклон корпуса вперёд.
    rig.root.rotation.x = stage === 'elder' ? ELDER_LEAN : 0
    // Седина: осветляем материал головы один раз при входе в старость.
    if (stage === 'elder' && rig.stage !== 'elder') this.greyHair(rig.root)
    rig.stage = stage

    // Значок уровня: дети его не носят, уровень растёт — значок меняется.
    const level = villagerLevel(v, settlement.config)
    if (stage !== 'child' && level !== 'novice') {
      const branch = bestBranch(v.xp)
      if (!rig.badge) {
        rig.badge = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }))
        rig.badge.scale.setScalar(BADGE_SIZE)
        rig.badge.position.y = BADGE_HEIGHT
        rig.root.add(rig.badge)
      }
      if (rig.level !== level || rig.badgeBranch !== branch) {
        const material = rig.badge.material as THREE.SpriteMaterial
        material.map?.dispose()
        material.map = makeBadgeTexture(branch, level)
        material.needsUpdate = true
        rig.badgeBranch = branch
      }
      rig.level = level
    } else if (rig.badge) {
      rig.root.remove(rig.badge)
      rig.badge = null
      rig.level = 'novice'
    }
  }

  /** Седина: осветляем материал меша головы (клон — правка безопасна). */
  private greyHair(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const name = mesh.name.toLowerCase()
      if (!name.includes('head')) return
      const material = mesh.material
      const targets = Array.isArray(material) ? material : [material]
      for (const m of targets) {
        const standard = m as THREE.MeshStandardMaterial
        if (!('color' in standard) || !standard.color) continue
        standard.color = standard.color.clone().lerp(new THREE.Color(0xd8d8d8), 0.7)
      }
    })
  }

  /** Crossfades the rig to the action's clip (no-op for missing clips). */
  private play(rig: VillagerRig, name: VillagerActionName, once = false): void {
    if (rig.locked !== null && rig.locked !== name) return
    if (rig.current === name) return
    const next = rig.actions.get(name)
    if (!next) {
      rig.current = name
      return
    }
    const prev = rig.current !== null ? rig.actions.get(rig.current) : undefined
    next.reset()
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity)
    next.clampWhenFinished = once
    next.fadeIn(FADE)
    if (prev && prev !== next) prev.fadeOut(FADE)
    next.play()
    rig.current = name
    rig.locked = once ? name : null
  }

  /**
   * Per-frame sync. Root motion for everyone; mixer updates are
   * phase-shifted (one animSlot per frame) and only inside the LOD
   * distance — distant villagers freeze in their last pose.
   */
  update(settlement: Settlement, camera: THREE.Camera, dt: number): void {
    if (!this.attached) return
    this.frame += 1
    const slotFrame = this.frame % ANIM_SLOTS
    for (const v of settlement.villagers) {
      const rig = this.rigs.get(v.id)
      if (!rig) continue
      const action = villagerAction(v)
      const y = this.heightAt(v.x, v.z)

      // Развитие: масштаб стадии, старение, значок уровня.
      this.applyGrowth(rig, v, settlement)

      // Frozen LOD beyond the distance: no mixer work at all.
      const dx = camera.position.x - v.x
      const dy = camera.position.y - y
      const dz = camera.position.z - v.z
      const lod = dx * dx + dy * dy + dz * dz > LOD_DISTANCE * LOD_DISTANCE

      rig.root.position.set(v.x, y, v.z)
      rig.root.rotation.y = v.facing

      if (!lod && rig.variant % ANIM_SLOTS === slotFrame) {
        const simAction = clipKeyFor(action)
        // Dying is a once animation; a finished one stays lying (clamp).
        if (rig.locked === 'dying') {
          rig.mixer.update(dt)
        } else {
          this.play(rig, simAction, simAction === 'dying')
          rig.mixer.update(dt)
        }
      }
    }
  }

  /** Keeps the render list flat: no per-villager matrix juggling needed. */
  get renderedCount(): number {
    return this.rigs.size
  }
}
