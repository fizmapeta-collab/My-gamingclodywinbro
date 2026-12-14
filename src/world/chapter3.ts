import * as THREE from 'three'
import { applySkyFog } from './celShading'
import {
  CelShadingKit,
  ClockworkSoldier,
  DustParticles,
  Enemy,
  Player,
  TimeKeeper,
} from './entities'
import type { ChapterHooks } from './chapter'
import { clampToRadius, damageEnemy, movePlayerRoot } from './chapter'
import { resolveLanding, type Platform } from './platforming'
import type { Vec2 } from '../core/input'

const ARENA_RADIUS = 22
const GRAVITY = -22

/** Ring definitions for the vertical climb: floor y, corridor width, wave enemies. */
const RINGS: readonly { y: number; waveCount: number }[] = [
  { y: 0, waveCount: 2 },
  { y: 7, waveCount: 2 },
  { y: 14, waveCount: 3 },
  { y: 21, waveCount: 3 },
]

/** Chapter 3 «Часовая башня»: vertical climb through the mechanism, wind-up soldiers, Time Keeper boss. */
export class Chapter3 {
  readonly scene = new THREE.Scene()
  readonly player: Player
  private readonly kit = new CelShadingKit()
  private readonly enemies: Enemy[] = []
  private readonly dust: DustParticles
  private readonly sun: THREE.DirectionalLight
  private readonly platforms: Platform[] = []
  private readonly gearSpokes: THREE.Mesh[] = []
  private elapsed = 0
  private vy = 0
  private ring = 0
  private readonly totalRings = RINGS.length
  private bossSpawned = false
  private boss: TimeKeeper | null = null
  private spawnTimer = 0

  constructor(
    private readonly hooks: ChapterHooks,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    applySkyFog(this.scene, 0x8fb8d8, 22, 100)

    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.2)
    this.sun.position.set(10, 30, 8)
    this.scene.add(this.sun, new THREE.AmbientLight(0x9988bb, 0.7))

    this.buildTower()
    this.dust = new DustParticles(240, 40)
    this.dust.setColor(0xd8ccb0)
    this.scene.add(this.dust.points)

    this.player = new Player(this.kit)
    this.player.root.position.set(0, 0, 12)
    this.scene.add(this.player.root)

    this.camera.position.set(0, 6, 18)
    this.camera.lookAt(0, 1, 0)
  }

  private buildTower(): void {
    // The tower shaft: a tall hollow-looking cylinder silhouette.
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 18, 80, 24, 1, true),
      this.kit.material(0xb8a888),
    )
    shaft.position.y = 40
    shaft.material.side = THREE.BackSide
    this.kit.outline(shaft)
    this.scene.add(shaft)

    // A great gear slowly turning at the shaft's heart.
    const gear = new THREE.Mesh(new THREE.TorusGeometry(6, 0.8, 10, 20), this.kit.material(0xc9a227, 0x6b4f00))
    gear.position.set(0, 36, 0)
    gear.rotation.x = Math.PI / 2
    this.kit.outline(gear)
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5, 0.5), this.kit.material(0x8a6a3a))
      spoke.position.set(Math.cos(angle) * 4, 36, Math.sin(angle) * 4)
      spoke.rotation.y = -angle
      this.gearSpokes.push(spoke)
      this.scene.add(spoke)
    }
    this.scene.add(gear)

    // Ring landings spiraling up the shaft, connected by short stair platforms.
    RINGS.forEach((ring, ri) => {
      const landing = new THREE.Mesh(
        new THREE.CylinderGeometry(9, 8, 1.2, 18),
        this.kit.material(ri % 2 === 0 ? 0x9a8a6a : 0x7a8a99),
      )
      landing.position.y = ring.y - 0.6
      this.kit.outline(landing)
      this.scene.add(landing)
      this.platforms.push({
        center: new THREE.Vector3(0, ring.y - 0.6, 0),
        size: new THREE.Vector2(18, 18),
        height: 1.2,
      })

      // Stair steps between this ring's landing and the next spiral level.
      if (ri < RINGS.length - 1) {
        const nextY = RINGS[ri + 1]!.y
        for (let s = 0; s < 5; s++) {
          const angle = (s / 5) * Math.PI / 2 + ri * Math.PI / 2
          const step = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.4, 2.6), this.kit.material(0x8a7a5a))
          const rr = 11 - s * 0.4
          step.position.set(Math.cos(angle) * rr, ring.y + ((nextY - ring.y) * (s + 1)) / 6, Math.sin(angle) * rr)
          this.kit.outline(step)
          this.scene.add(step)
          this.platforms.push({
            center: step.position.clone(),
            size: new THREE.Vector2(3.5, 2.6),
            height: 0.4,
          })
        }
      }
    })
  }

  get currentRing(): number {
    return this.ring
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
    this.hooks.onProgress('Ярус', this.ring, this.totalRings)
    const ringY = spec.y
    for (let i = 0; i < spec.waveCount; i++) {
      const angle = (i / spec.waveCount) * Math.PI * 2
      const e = new ClockworkSoldier(this.kit)
      e.root.position.set(Math.cos(angle) * 6, ringY, Math.sin(angle) * 6)
      this.scene.add(e.root)
      this.enemies.push(e)
    }
  }

  private spawnBoss(): void {
    this.bossSpawned = true
    this.boss = new TimeKeeper(this.kit)
    this.boss.root.position.set(0, 21, 0)
    this.scene.add(this.boss.root)
    this.hooks.onBossAppeared('Хранитель Времени')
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

    // The great gear turns; its spokes rotate with it.
    for (const [i, spoke] of this.gearSpokes.entries()) {
      const angle = this.elapsed * 0.3 + (i / this.gearSpokes.length) * Math.PI * 2
      spoke.position.x = Math.cos(angle) * 4
      spoke.position.z = Math.sin(angle) * 4
      spoke.rotation.y = -angle
    }

    const moved = movePlayerRoot(this.player.root, moveDir, yaw, dt, 6)
    if (moved) this.hooks.vfx?.runTrail(this.player.root.position)

    // Vertical: gravity and landings resolved against ring floors and steps.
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

    clampToRadius(this.player.root, ARENA_RADIUS)

    this.player.tick(dt)
    this.dust.tick(dt)

    for (const e of [...this.enemies]) {
      e.tick(dt, this.player.root.position, (damage) => this.hooks.onPlayerHit(damage))
    }
    if (this.boss) {
      this.boss.tick(dt, this.player.root.position, (damage) => this.hooks.onPlayerHit(damage))
      this.hooks.onBossHp(this.boss.hp, this.boss.maxHp)
    }

    if (this.spawnTimer > 0) {
      this.spawnTimer -= dt
      if (this.spawnTimer <= 0) this.spawnRing()
    }
  }
}
