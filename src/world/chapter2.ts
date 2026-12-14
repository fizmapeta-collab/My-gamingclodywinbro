import * as THREE from 'three'
import { applySkyFog } from './celShading'
import {
  CelShadingKit,
  DustParticles,
  Enemy,
  Player,
  VineMother,
  VinePredator,
  WingedShade,
} from './entities'
import type { ChapterHooks } from './chapter'
import { clampToRadius, damageEnemy, movePlayerRoot } from './chapter'
import { resolveLanding, swayOffset, windPushAt, type Platform, type WindZone } from './platforming'
import type { Vec2 } from '../core/input'

const GARDEN_RADIUS = 26
const GROUND_Y = 0
const GRAVITY = -22

interface WaveSpec {
  predators: number
  shades: number
}

const WAVES: readonly WaveSpec[] = [
  { predators: 2, shades: 1 },
  { predators: 3, shades: 2 },
  { predators: 3, shades: 3 },
]

/** Chapter 2 «Разрушенный сад»: floating garden platforms, winds, vines, winged shades, Vine Mother. */
export class Chapter2 {
  readonly scene = new THREE.Scene()
  readonly player: Player
  private readonly kit = new CelShadingKit()
  private readonly enemies: Enemy[] = []
  private readonly dust: DustParticles
  private readonly sun: THREE.DirectionalLight
  private readonly platforms: Platform[] = []
  private readonly swayingPlatforms: { mesh: THREE.Mesh; baseX: number; amplitude: number; period: number }[] = []
  private readonly winds: WindZone[] = []
  private elapsed = 0
  private vy = 0
  private wave = 0
  private readonly totalWaves = WAVES.length
  private bossSpawned = false
  private boss: VineMother | null = null
  private spawnTimer = 0

  constructor(
    private readonly hooks: ChapterHooks,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    applySkyFog(this.scene, 0x9fd8a8, 18, 85)

    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.2)
    this.sun.position.set(8, 20, 6)
    this.scene.add(this.sun, new THREE.AmbientLight(0x88bb99, 0.7))

    this.buildGarden()
    this.dust = new DustParticles(260, 46)
    this.dust.setColor(0xcffce0)
    this.scene.add(this.dust.points)

    this.player = new Player(this.kit)
    this.player.root.position.set(0, 0, 10)
    this.scene.add(this.player.root)

    this.camera.position.set(0, 6, 16)
    this.camera.lookAt(0, 1, 0)
  }

  private buildGarden(): void {
    // Central hub island: broken garden tiles.
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(10, 8.5, 2, 20),
      this.kit.material(0x5a9e6f),
    )
    hub.position.y = -1
    this.kit.outline(hub)
    this.scene.add(hub)

    // Overgrown ruin arches for cover and the garden mood.
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4
      const arch = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.35, 8, 14, Math.PI), this.kit.material(0xb8c9a8))
      arch.position.set(Math.cos(angle) * 7, 0.2, Math.sin(angle) * 7)
      arch.rotation.y = -angle + Math.PI / 2
      this.kit.outline(arch)
      this.scene.add(arch)
    }

    // Platform chain out to the boss garden.
    const spots = [
      { x: 0, y: 1.5, z: -14, sx: 5, sz: 4 },
      { x: 7, y: 3, z: -19, sx: 4, sz: 4 },
      { x: -6, y: 4.5, z: -22, sx: 4, sz: 4 },
      { x: 0, y: 6, z: -27, sx: 7, sz: 5 },
    ]
    for (const s of spots) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(s.sx, 0.5, s.sz),
        this.kit.material(0x7a8a99),
      )
      mesh.position.set(s.x, s.y, s.z)
      this.kit.outline(mesh)
      this.scene.add(mesh)
      this.platforms.push({
        center: mesh.position.clone(),
        size: new THREE.Vector2(s.sx, s.sz),
        height: 0.5,
      })
    }

    // Two swaying platforms bridging the last gap.
    for (const base of [
      { x: 0, y: 3.2, z: -9.5 },
      { x: 0, y: 4.2, z: -17.5 },
    ]) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(3, 0.4, 3), this.kit.material(0x9a8a6a))
      mesh.position.set(base.x, base.y, base.z)
      this.kit.outline(mesh)
      this.scene.add(mesh)
      this.swayingPlatforms.push({ mesh, baseX: base.x, amplitude: 2.2, period: 5 })
      this.platforms.push({
        center: mesh.position.clone(),
        size: new THREE.Vector2(3, 3),
        height: 0.4,
      })
    }

    // Wind lifts: columns of upward-drift that carry a lateral push toward the platforms.
    this.winds.push(
      {
        center: new THREE.Vector3(0, 3, -9.5),
        radius: 5,
        dir: { x: 0, y: -1 },
        strength: 7,
      },
      {
        center: new THREE.Vector3(0, 4, -17.5),
        radius: 5,
        dir: { x: 0, y: -1 },
        strength: 7,
      },
    )
  }

  get currentWave(): number {
    return this.wave
  }

  get bossActive(): boolean {
    return this.boss !== null
  }

  startWaves(): void {
    if (this.wave === 0) this.spawnWave()
  }

  private spawnWave(): void {
    this.wave += 1
    const spec = WAVES[this.wave - 1]
    if (!spec) return
    this.hooks.onProgress('Волна', this.wave, this.totalWaves)
    for (let i = 0; i < spec.predators; i++) {
      const angle = Math.random() * Math.PI * 2
      const e = new VinePredator(this.kit)
      e.root.position.set(Math.cos(angle) * 8, GROUND_Y, Math.sin(angle) * 8)
      this.scene.add(e.root)
      this.enemies.push(e)
    }
    for (let i = 0; i < spec.shades; i++) {
      const angle = Math.random() * Math.PI * 2
      const e = new WingedShade(this.kit)
      e.root.position.set(Math.cos(angle) * 12, 2.5, Math.sin(angle) * 12)
      this.scene.add(e.root)
      this.enemies.push(e)
    }
  }

  private spawnBoss(): void {
    this.bossSpawned = true
    this.boss = new VineMother(this.kit)
    this.boss.root.position.set(0, 0, -8)
    this.scene.add(this.boss.root)
    this.hooks.onBossAppeared('Матерь плюща')
    this.hooks.onBossHp(this.boss.hp, this.boss.maxHp)
  }

  /** Player attack: damages the nearest enemy in front within reach. */
  attack(): void {
    const reach = 2.4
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
      if (this.wave < this.totalWaves) {
        this.spawnTimer = 1.5
      } else if (!this.bossSpawned) {
        this.spawnBoss()
      }
    }
  }

  ability(): void {
    // Sky Lantern: a burst of light damaging every enemy in a radius.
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

    // Swaying platforms carry their live position into the landing set.
    for (const sp of this.swayingPlatforms) {
      sp.mesh.position.x = sp.baseX + swayOffset(this.elapsed, sp.amplitude, sp.period)
    }

    const moved = movePlayerRoot(this.player.root, moveDir, yaw, dt, 6)
    if (moved) this.hooks.vfx?.runTrail(this.player.root.position)

    const wind = windPushAt(
      this.player.root.position.x,
      this.player.root.position.y,
      this.player.root.position.z,
      this.winds,
    )
    if (wind) {
      this.player.root.position.x += wind.x * dt
      this.player.root.position.z += wind.y * dt
    }

    // Vertical: simple gravity toward ground or platform tops.
    const prevY = this.player.root.position.y
    this.vy += GRAVITY * dt
    this.player.root.position.y += this.vy * dt
    const landed = resolveLanding(
      this.player.root.position.x,
      this.player.root.position.z,
      prevY,
      this.player.root.position.y,
      this.platforms,
      GROUND_Y,
    )
    if (this.player.root.position.y <= landed) {
      this.player.root.position.y = landed
      this.vy = 0
    }

    // Slow horizontal leash so the garden stays the playfield.
    clampToRadius(this.player.root, GARDEN_RADIUS)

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
      if (this.spawnTimer <= 0) this.spawnWave()
    }
  }
}
