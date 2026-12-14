import * as THREE from 'three'
import { attachOutline, createRampTexture, createToonMaterial } from './celShading'
import { buildCharacter, CLIP_MAPS, findBone, type CharacterRig } from './characters'
import { trySharedAssets } from './assetLibrary'

/** Shared cel-shading resources for a world scene. */
export class CelShadingKit {
  readonly ramp: THREE.DataTexture

  constructor() {
    this.ramp = createRampTexture()
  }

  material(color: number, emissive = 0x000000): THREE.MeshToonMaterial {
    return createToonMaterial(this.ramp, color, emissive)
  }

  outline(mesh: THREE.Mesh, thickness?: number): THREE.Mesh {
    attachOutline(mesh, thickness)
    return mesh
  }
}

const PLAYER_CLIP_MAP = { ...CLIP_MAPS.lira }
const SKELETON_CLIP_MAP = { ...CLIP_MAPS.skeleton }

/** Options shared by every humanoid enemy built on the skeleton rig. */
export interface EnemyLook {
  /** Multiplies the material color for chapter tinting. */
  tint?: number
  /** Target height in world units. */
  height?: number
}

/** Third-person player avatar: Lira, a rigged GLB character with a lantern. */
export class Player {
  readonly root: THREE.Group
  readonly rig: CharacterRig
  private readonly staffTip: THREE.PointLight
  private readonly lantern: THREE.Mesh
  private dashCooldown = 0
  private glowRemaining = 0

  constructor(kit: CelShadingKit) {
    this.root = new THREE.Group()

    this.rig = buildCharacter({
      library: trySharedAssets(),
      ramp: kit.ramp,
      asset: 'lira',
      options: {
        height: 1.75,
        clipMap: PLAYER_CLIP_MAP,
        oneShotStates: ['attack', 'dash', 'hit', 'death', 'victory'],
      },
    })
    this.root.add(this.rig.root)

    // The lantern rides the right hand bone when present, else the chest.
    const lanternRig = new THREE.Group()
    lanternRig.name = 'lantern-rig'
    const lantern = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14),
      kit.material(0xffd77a, 0xffaa33),
    )
    lantern.name = 'lantern'
    this.lantern = lantern
    lanternRig.add(lantern)
    this.staffTip = new THREE.PointLight(0xffc46b, 2.5, 12)
    lanternRig.add(this.staffTip)

    const hand = findBone(this.rig.root, /hand.*r$|hand_r|right.*hand/i)
    if (hand) {
      lanternRig.scale.setScalar(0.55)
      lanternRig.position.set(0, -0.1, 0.15)
      hand.add(lanternRig)
    } else {
      lanternRig.position.set(0.45, 1.2, 0.25)
      this.root.add(lanternRig)
    }
  }

  get position(): THREE.Vector3 {
    return this.root.position
  }

  /** Drives the locomotion animation from the current ground speed. */
  setLocomotion(speed: number): void {
    if (this.rig.state === 'attack' || this.rig.state === 'dash' || this.rig.state === 'hit') return
    if (speed < 0.1) this.rig.play('idle')
    else if (speed < 3.5) this.rig.play('walk')
    else this.rig.play('run')
  }

  playAttack(): void {
    this.rig.play('attack')
  }

  playDash(): void {
    this.rig.play('dash')
  }

  canDash(): boolean {
    return this.dashCooldown <= 0
  }

  startDash(): void {
    this.dashCooldown = 1.2
  }

  /** Sky Lantern flare: the lantern flares up for a moment when the ability fires. */
  abilityGlow(): void {
    this.glowRemaining = 0.8
  }

  get abilityGlowActive(): boolean {
    return this.glowRemaining > 0
  }

  tick(dt: number): void {
    this.dashCooldown = Math.max(0, this.dashCooldown - dt)
    this.glowRemaining = Math.max(0, this.glowRemaining - dt)
    this.rig.update(dt)
    // One-shot actions fall back to idle; the next setLocomotion refines it.
    if (this.rig.oneShotFinished()) this.rig.play('idle')
    // Lantern sway — cheap idle life — plus the ability flare.
    const flare = this.glowRemaining > 0 ? 1 + this.glowRemaining * 4 : 1
    this.staffTip.intensity = (2.5 + Math.sin(performance.now() * 0.004) * 0.5) * flare
    const glowPulse = 1 + Math.sin(performance.now() * 0.004) * 0.08
    this.lantern.scale.setScalar(glowPulse * flare)
  }
}

/**
 * Base enemy: a rigged skeleton shadow-guardian that chases and melees.
 * Chapter-specific enemies restyle it via tint/height and add decorations.
 */
export class Enemy {
  readonly root: THREE.Group
  hp: number
  readonly maxHp: number
  readonly rig: CharacterRig
  private attackCooldown = 0

  constructor(kit: CelShadingKit, hp = 30, look: EnemyLook = {}) {
    this.root = new THREE.Group()
    this.hp = hp
    this.maxHp = hp

    this.rig = buildCharacter({
      library: trySharedAssets(),
      ramp: kit.ramp,
      asset: 'enemy',
      options: {
        height: look.height ?? 1.55,
        tint: look.tint !== undefined ? new THREE.Color(look.tint) : undefined,
        clipMap: SKELETON_CLIP_MAP,
        oneShotStates: ['attack', 'hit', 'death'],
      },
    })
    this.root.add(this.rig.root)
    this.rig.play('idle')
  }

  tick(dt: number, playerPos: THREE.Vector3, onHitPlayer: (dmg: number) => void): void {
    this.attackCooldown = Math.max(0, this.attackCooldown - dt)
    this.rig.update(dt)
    const toPlayer = playerPos.clone().sub(this.root.position)
    const dist = toPlayer.length()
    if (dist > 1.2 && dist < 14) {
      toPlayer.normalize()
      this.root.position.addScaledVector(toPlayer, dt * 2.2)
      this.root.lookAt(playerPos.x, this.root.position.y, playerPos.z)
      if (this.rig.state !== 'attack') this.rig.play('walk')
    } else if (this.rig.state !== 'attack') {
      this.rig.play('idle')
    }
    if (dist <= 1.4 && this.attackCooldown === 0) {
      this.rig.play('attack')
      onHitPlayer(10)
      this.attackCooldown = 1.0
    }
    if (this.rig.oneShotFinished()) this.rig.play('idle')
  }

  takeDamage(amount: number): boolean {
    this.hp -= amount
    return this.hp <= 0
  }
}

/** The chapter 1 mini-boss: Gate Warden — a bigger, tougher skeleton. */
export class GateWarden extends Enemy {
  readonly crown: THREE.Mesh

  constructor(kit: CelShadingKit) {
    super(kit, 120, { tint: 0x8a7ab8, height: 2.4 })
    this.crown = new THREE.Mesh(
      new THREE.TorusGeometry(0.35, 0.06, 8, 16),
      kit.material(0xc9a227, 0x6b4f00),
    )
    this.crown.position.y = 2.15
    this.crown.rotation.x = Math.PI / 2
    this.root.add(this.crown)
  }
}

/** Chapter 2 enemy: an ivy predator rooted in place that lashes at nearby players. */
export class VinePredator extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 40, { tint: 0x9fd8a8, height: 1.5 })
    const maw = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x88ff66 }),
    )
    maw.position.set(0, 1.15, 0.3)
    this.root.add(maw)
  }
}

/** Chapter 2 enemy: a winged shade that hovers and dives at the player. */
export class WingedShade extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 25, { tint: 0x6a5590, height: 1.4 })
    const wings = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.5), kit.material(0x6a5590, 0x241a3a))
    wings.position.y = 1.2
    wings.material.side = THREE.DoubleSide
    this.root.add(wings)
    this.root.position.y = 2.2
  }
}

/** Chapter 3 enemy: a wind-up soldier that marches toward the player. */
export class ClockworkSoldier extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 45, { tint: 0xd8b878, height: 1.6 })
    const key = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 6, 12), kit.material(0xc9a227, 0x6b4f00))
    key.position.set(0, 1.45, -0.15)
    key.rotation.x = Math.PI / 2
    this.root.add(key)
  }
}

/** The chapter 2 mini-boss: the Vine Mother — a massive blooming ivy. */
export class VineMother extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 140, { tint: 0x7fc78e, height: 3.2 })
    const bloom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6), kit.material(0xe070a8, 0x662244))
    bloom.position.y = 2.6
    this.root.add(bloom)
  }
}

/** The chapter 3 boss: the Time Keeper — a brass automaton fused with the clockwork. */
export class TimeKeeper extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 200, { tint: 0xd8c078, height: 3.4 })
    const dial = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.09, 8, 20), kit.material(0xc9a227, 0x6b4f00))
    dial.position.y = 2.6
    dial.rotation.x = Math.PI / 2
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), kit.material(0xffe9b0, 0x806020))
    hand.position.set(0, 2.9, 0.7)
    this.root.add(dial, hand)
  }
}

/** Chapter 4 enemy: a drowned townsfolk rising from the flooded quarter. */
export class Drowned extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 50, { tint: 0x4a7a8a, height: 1.6 })
    // Seaweed strands clinging to the shoulders.
    for (const side of [-1, 1]) {
      const weed = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 1.1), kit.material(0x2a5a3a))
      weed.position.set(side * 0.35, 1.0, 0.1)
      weed.material.side = THREE.DoubleSide
      weed.rotation.z = side * 0.2
      this.root.add(weed)
    }
  }
}

/** The chapter 4 mini-boss: the Voice of the Abyss — a column of dark water. */
export class AbyssVoice extends Enemy {
  readonly maw: THREE.Mesh

  constructor(kit: CelShadingKit) {
    super(kit, 180, { tint: 0x1a3a4a, height: 3.6 })
    this.maw = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0x66ddff }),
    )
    this.maw.position.y = 2.9
    this.root.add(this.maw)
    const halo = new THREE.PointLight(0x66ddff, 1.8, 14)
    halo.position.y = 2.9
    this.root.add(halo)
  }
}

/** The Void manifests in three guises during the final ascent. */
export type VoidGuise = 'wraith' | 'stalker' | 'sentinel'

const VOID_GUISE_LOOK: Readonly<Record<VoidGuise, { hp: number; height: number; tint: number }>> = {
  wraith: { hp: 45, height: 1.7, tint: 0x4a3a6a },
  stalker: { hp: 55, height: 1.9, tint: 0x363055 },
  sentinel: { hp: 70, height: 2.2, tint: 0x241f3d },
}

const VOID_GUISE_NAME: Readonly<Record<VoidGuise, string>> = {
  wraith: 'Пустота-призрак',
  stalker: 'Пустота-преследователь',
  sentinel: 'Пустота-страж',
}

export { VOID_GUISE_NAME }

/** A Void manifestation: one of the three guises met on the final climb. */
export class VoidSpawn extends Enemy {
  readonly guise: VoidGuise

  constructor(kit: CelShadingKit, guise: VoidGuise) {
    const look = VOID_GUISE_LOOK[guise]
    super(kit, look.hp, { tint: look.tint, height: look.height })
    this.guise = guise
    // Embers of forgetting drifting around every manifestation.
    const ember = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12),
      new THREE.MeshBasicMaterial({ color: 0xb088ff }),
    )
    ember.position.y = look.height + 0.2
    this.root.add(ember)
  }
}

/**
 * The chapter 5 boss: the Void itself, fought in two phases.
 * Phase 1 — a slow closing shadow. Phase 2 (below half health) — the
 * manifestation flares up: faster, more aggressive, ringed by shards.
 */
export class VoidHeart extends Enemy {
  private bossPhase: 1 | 2 = 1
  private readonly shardRing: THREE.Group
  private readonly aura: THREE.PointLight

  constructor(kit: CelShadingKit) {
    super(kit, 280, { tint: 0x2a2450, height: 3.8 })
    this.shardRing = new THREE.Group()
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), kit.material(0xb088ff, 0x402080))
      shard.position.set(Math.cos(angle) * 1.4, 2.4, Math.sin(angle) * 1.4)
      this.shardRing.add(shard)
    }
    this.shardRing.visible = false
    this.root.add(this.shardRing)
    this.aura = new THREE.PointLight(0x9966ff, 1.2, 16)
    this.aura.position.y = 2.6
    this.root.add(this.aura)
  }

  get phase(): 1 | 2 {
    return this.bossPhase
  }

  /** Phase 2 multipliers read by the chapter's AI. */
  get speedScale(): number {
    return this.bossPhase === 2 ? 1.6 : 1
  }

  get attackInterval(): number {
    return this.bossPhase === 2 ? 0.7 : 1.1
  }

  takeDamage(amount: number): boolean {
    const dead = super.takeDamage(amount)
    if (this.bossPhase === 1 && !dead && this.hp <= this.maxHp / 2) {
      this.bossPhase = 2
      this.shardRing.visible = true
      this.aura.intensity = 3
    }
    return dead
  }

  tick(dt: number, playerPos: THREE.Vector3, onHitPlayer: (dmg: number) => void): void {
    super.tick(dt, playerPos, onHitPlayer)
    if (this.bossPhase === 2) this.shardRing.rotation.y += dt * 2
  }
}

/** Ambient floating dust particles around the islands. */
export class DustParticles {
  readonly points: THREE.Points
  private readonly mat: THREE.PointsMaterial

  constructor(count = 300, spread = 40) {
    this.mat = new THREE.PointsMaterial({ color: 0xfff2cc, size: 0.12, transparent: true, opacity: 0.7 })
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * spread
      positions[i * 3 + 1] = Math.random() * 12
      positions[i * 3 + 2] = (Math.random() - 0.5) * spread
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.points = new THREE.Points(geometry, this.mat)
  }

  /** Tints the dust motes to the chapter's palette. */
  setColor(hex: number): void {
    this.mat.color.setHex(hex)
  }

  tick(dt: number): void {
    this.points.rotation.y += dt * 0.02
  }
}
