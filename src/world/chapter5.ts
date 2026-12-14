import * as THREE from 'three'
import { applySkyFog } from './celShading'
import {
  CelShadingKit,
  DustParticles,
  Enemy,
  Player,
  VoidHeart,
  VoidSpawn,
  VOID_GUISE_NAME,
  type VoidGuise,
} from './entities'
import type { ChapterHooks } from './chapter'
import { clampToRadius, damageEnemy, movePlayerRoot } from './chapter'
import { resolveLanding, type Platform } from './platforming'
import { GroundSlam } from './vfx'
import type { Vec2 } from '../core/input'

const CORE_RADIUS = 20
const GRAVITY = -22

/** Ascent rings: each ring is one guise of the Void, the top one opens the Heart. */
const RINGS: readonly { y: number; guise: VoidGuise; count: number }[] = [
  { y: 0, guise: 'wraith', count: 2 },
  { y: 8, guise: 'stalker', count: 3 },
  { y: 16, guise: 'sentinel', count: 3 },
]

/** Chapter 5 «Сердце Неба»: the final ascent, the Void in three guises, the two-phase Void boss. */
export class Chapter5 {
  readonly scene = new THREE.Scene()
  readonly player: Player
  private readonly kit = new CelShadingKit()
  private readonly enemies: Enemy[] = []
  private readonly dust: DustParticles
  private readonly sun: THREE.DirectionalLight
  private readonly platforms: Platform[] = []
  private readonly heartCore: THREE.Mesh
  private elapsed = 0
  private vy = 0
  private ring = 0
  private readonly totalRings = RINGS.length
  private bossSpawned = false
  private boss: VoidHeart | null = null
  private spawnTimer = 0
  /** The Void's telegraphed slam: a glowing zone, then the strike. */
  private readonly bossSlam = new GroundSlam({ interval: 4.5, radius: 3.6, damage: 20, warn: 1.1 })

  constructor(
    private readonly hooks: ChapterHooks,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    applySkyFog(this.scene, 0x6a5a9a, 20, 90)

    this.sun = new THREE.DirectionalLight(0xe8dcff, 2.0)
    this.sun.position.set(6, 26, 8)
    this.scene.add(this.sun, new THREE.AmbientLight(0x8877bb, 0.85))

    this.buildAscent()
    this.dust = new DustParticles(280, 42)
    this.dust.setColor(0xd0bfff)
    this.scene.add(this.dust.points)

    this.player = new Player(this.kit)
    this.player.root.position.set(0, 0, 10)
    this.scene.add(this.player.root)

    this.camera.position.set(0, 6, 16)
    this.camera.lookAt(0, 1, 0)
    this.heartCore = this.buildHeart()
  }

  private buildAscent(): void {
    // The Heart spire: a pale column the player climbs toward the core.
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(13, 16, 70, 24, 1, true),
      this.kit.material(0x9a8ac0),
    )
    spire.position.y = 30
    spire.material.side = THREE.BackSide
    this.kit.outline(spire)
    this.scene.add(spire)

    RINGS.forEach((ring, ri) => {
      const landing = new THREE.Mesh(
        new THREE.CylinderGeometry(8.5, 7.5, 1.2, 18),
        this.kit.material(ri % 2 === 0 ? 0x8a7ab8 : 0x7a6aa8),
      )
      landing.position.y = ring.y - 0.6
      this.kit.outline(landing)
      this.scene.add(landing)
      this.platforms.push({
        center: new THREE.Vector3(0, ring.y - 0.6, 0),
        size: new THREE.Vector2(17, 17),
        height: 1.2,
      })

      if (ri < RINGS.length - 1) {
        const nextY = RINGS[ri + 1]!.y
        for (let s = 0; s < 5; s++) {
          const angle = (s / 5) * Math.PI / 2 + ri * Math.PI / 2
          const step = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.4, 2.6), this.kit.material(0x6a5a9a))
          const rr = 10.5 - s * 0.4
          step.position.set(Math.cos(angle) * rr, ring.y + ((nextY - ring.y) * (s + 1)) / 6, Math.sin(angle) * rr)
          this.kit.outline(step)
          this.scene.add(step)
          this.platforms.push({
            center: step.position.clone(),
            size: new THREE.Vector2(3.4, 2.6),
            height: 0.4,
          })
        }
      }
    })

    // Side platforms: the arena floor around the base ring.
    const base = new THREE.Mesh(new THREE.CylinderGeometry(12, 11, 2, 24), this.kit.material(0x7a6a9a))
    base.position.y = -1
    this.kit.outline(base)
    this.scene.add(base)
  }

  /** The Heart of the Sky: the dormant core above the last ring. */
  private buildHeart(): THREE.Mesh {
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.6, 1),
      this.kit.material(0xffd77a, 0x805020),
    )
    core.position.set(0, 30, 0)
    this.kit.outline(core)
    const halo = new THREE.PointLight(0xffd77a, 2.2, 30)
    core.add(halo)
    this.scene.add(core)
    return core
  }

  get currentRing(): number {
    return this.ring
  }

  /** The altitude of the wave currently being fought — camera framing and tests. */
  get currentRingY(): number {
    return RINGS[Math.max(0, this.ring - 1)]?.y ?? 0
  }

  get bossActive(): boolean {
    return this.boss !== null
  }

  startWaves(): void {
    if (this.ring === 0) this.spawnRing()
  }

  private spawnRing(): void {
    this.ring += 1
    const spec = RINGS[this.ring - 1]
    if (!spec) return
    this.hooks.onProgress(VOID_GUISE_NAME[spec.guise], this.ring, this.totalRings)
    const ringY = spec.y
    for (let i = 0; i < spec.count; i++) {
      const angle = (i / spec.count) * Math.PI * 2
      const e = new VoidSpawn(this.kit, spec.guise)
      e.root.position.set(Math.cos(angle) * 6, ringY, Math.sin(angle) * 6)
      this.scene.add(e.root)
      this.enemies.push(e)
    }
  }

  private spawnBoss(): void {
    this.bossSpawned = true
    this.boss = new VoidHeart(this.kit)
    this.boss.root.position.set(0, 24, 0)
    this.scene.add(this.boss.root)
    this.hooks.onBossAppeared('Пустота — пробуждение')
    this.hooks.onBossHp(this.boss.hp, this.boss.maxHp)
  }

  attack(): void {
    const reach = 2.6
    const targets = this.boss ? [...this.enemies, this.boss] : this.enemies
    let nearest: Enemy | null = null
    let nearestDist = reach
    for (const e of targets) {
      const d = e.root.position.distanceTo(this.player.root.position)
      if (d < nearestDist) {
        nearest = e
        nearestDist = d
      }
    }
    if (nearest) {
      const dead = damageEnemy(nearest, 20, this.hooks)
      if (dead) this.removeEnemy(nearest, true)
    }
  }

  private removeEnemy(target: Enemy, dissolveHandled = false): void {
    if (target === this.boss) {
      this.scene.remove(target.root)
      this.boss = null
      this.hooks.onBossDefeated()
      return
    }
    const idx = this.enemies.indexOf(target)
    if (idx >= 0) this.enemies.splice(idx, 1)
    // The dissolve effect owns removing the root when it played.
    if (!dissolveHandled) this.scene.remove(target.root)
    if (this.enemies.length === 0) {
      if (this.ring < this.totalRings) {
        this.spawnTimer = 1.5
      } else if (!this.bossSpawned) {
        this.spawnBoss()
      }
    }
  }

  ability(): void {
    const radius = 6
    const targets = this.boss ? [...this.enemies, this.boss] : this.enemies
    for (const e of [...targets]) {
      if (e.root.position.distanceTo(this.player.root.position) <= radius) {
        const dead = damageEnemy(e, 35, this.hooks, true)
        if (dead) this.removeEnemy(e, true)
      }
    }
  }

  tick(dt: number, moveDir: Vec2, yaw: number): void {
    this.elapsed += dt

    // The Heart pulses — it beats faster as the player climbs.
    const pulse = 1 + Math.sin(this.elapsed * (this.bossSpawned ? 4 : 1.6)) * 0.08
    this.heartCore.scale.setScalar(pulse)
    this.heartCore.rotation.y += dt * 0.5

    movePlayerRoot(this.player.root, moveDir, yaw, dt, 6)

    const prevY = this.player.root.position.y
    this.vy += GRAVITY * dt
    this.player.root.position.y += this.vy * dt
    const landed = resolveLanding(
      this.player.root.position.x,
      this.player.root.position.z,
      prevY,
      this.player.root.position.y,
      this.platforms,
      0,
    )
    if (this.player.root.position.y <= landed) {
      this.player.root.position.y = landed
      this.vy = 0
    }

    clampToRadius(this.player.root, CORE_RADIUS)

    this.player.tick(dt)
    this.dust.tick(dt)

    for (const e of [...this.enemies]) {
      e.tick(dt, this.player.root.position, (damage) => this.hooks.onPlayerHit(damage))
    }
    if (this.boss) {
      // Phase 2 erupts: particle burst, double shockwave, shake, hit-stop.
      if (this.boss.phase === 2 && !this.phase2Flared) {
        this.phase2Flared = true
        this.hooks.vfx?.voidPhaseBurst(this.boss.root.position)
      }
      this.boss.tick(dt, this.player.root.position, (damage) => this.hooks.onPlayerHit(damage))
      this.hooks.onBossHp(this.boss.hp, this.boss.maxHp)
      // The Void slams the ground: a telegraphed zone, then the strike.
      this.bossSlam.tick(dt, this.player.root.position, this.hooks.vfx, (d) => this.hooks.onPlayerHit(d))
      // The boss surface reveals its current phase to the HUD nameplate.
      const label = this.boss.phase === 2 ? 'Пустота — второе обличье' : 'Пустота — пробуждение'
      if (this.bossAnnounced !== label) {
        this.bossAnnounced = label
        this.hooks.onBossAppeared(label)
      }
    }

    if (this.spawnTimer > 0) {
      this.spawnTimer -= dt
      if (this.spawnTimer <= 0) this.spawnRing()
    }
  }

  private bossAnnounced = ''
  private phase2Flared = false
}
