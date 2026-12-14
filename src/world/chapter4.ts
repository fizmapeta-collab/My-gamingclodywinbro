import * as THREE from 'three'
import { applySkyFog } from './celShading'
import {
  AbyssVoice,
  CelShadingKit,
  Drowned,
  DustParticles,
  Enemy,
  Player,
} from './entities'
import type { ChapterHooks } from './chapter'
import { clampToRadius, damageEnemy, movePlayerRoot } from './chapter'
import { resolveLanding, type Platform } from './platforming'
import { GroundSlam } from './vfx'
import { WaterSurface } from './water'
import type { Vec2 } from '../core/input'

const QUARTER_RADIUS = 26
const GROUND_Y = 0
const WATER_Y = -2.2
const GRAVITY = -22

/**
 * A floor trap: submerged spikes that snap shut when the player steps on
 * them, then recharge. The mesh doubles as the telegraph — it shivers while
 * armed and pops up on trigger.
 */
class FloorTrap {
  readonly spikes: THREE.Mesh
  private cooldown = 0

  constructor(
    kit: CelShadingKit,
    readonly center: THREE.Vector3,
    private readonly damage: number,
    private readonly recharge: number,
  ) {
    this.spikes = new THREE.Mesh(new THREE.ConeGeometry(0.7, 1.0, 6), kit.material(0x8a9aa8, 0x2a3a48))
    this.spikes.position.copy(center)
    this.spikes.scale.y = 0.25
    kit.outline(this.spikes)
  }

  /** Advances the trap; returns the damage dealt to the player this tick, or 0. */
  tick(dt: number, playerPos: THREE.Vector3): number {
    this.cooldown = Math.max(0, this.cooldown - dt)
    const onTrap = Math.hypot(playerPos.x - this.center.x, playerPos.z - this.center.z) < 1.2
    const pop = onTrap && this.cooldown === 0 ? 1 : 0.25
    this.spikes.scale.y += (pop - this.spikes.scale.y) * Math.min(1, dt * 12)
    if (onTrap && this.cooldown === 0) {
      this.cooldown = this.recharge
      return this.damage
    }
    return 0
  }
}

interface WaveSpec {
  drowned: number
}

const WAVES: readonly WaveSpec[] = [
  { drowned: 2 },
  { drowned: 3 },
  { drowned: 4 },
]

/** Rooftop chain along the main road — the trap-filled route. */
const MAIN_ROAD: readonly { x: number; y: number; z: number; sx: number; sz: number }[] = [
  { x: 0, y: 0.4, z: -8, sx: 4.5, sz: 4 },
  { x: 3, y: 1.2, z: -14, sx: 4, sz: 4 },
  { x: -2, y: 2.0, z: -19, sx: 4, sz: 4 },
  { x: 2, y: 2.8, z: -24, sx: 5, sz: 4 },
  { x: 0, y: 3.2, z: -30, sx: 7, sz: 5 },
]

/**
 * Hidden path: a narrow rooftop detour behind the flooded facade — harder to
 * spot, but free of traps, and it ends at a salvager's chest.
 */
const HIDDEN_PATH: readonly { x: number; y: number; z: number }[] = [
  { x: -7, y: 0.8, z: -6 },
  { x: -10.5, y: 1.4, z: -11 },
  { x: -8, y: 2.0, z: -16 },
  { x: -11, y: 2.6, z: -21 },
  { x: -8, y: 3.0, z: -27 },
]

/** Chapter 4 «Тишина»: flooded quarter, hidden paths, drowned and floor traps, Abyss Voice. */
export class Chapter4 {
  readonly scene = new THREE.Scene()
  readonly player: Player
  private readonly kit = new CelShadingKit()
  private readonly enemies: Enemy[] = []
  private readonly dust: DustParticles
  private readonly water: WaterSurface
  private readonly sun: THREE.DirectionalLight
  private readonly platforms: Platform[] = []
  private readonly traps: FloorTrap[] = []
  private elapsed = 0
  private vy = 0
  private wave = 0
  private readonly totalWaves = WAVES.length
  private bossSpawned = false
  private boss: AbyssVoice | null = null
  private spawnTimer = 0
  /** The Abyss Voice's telegraphed slam: a glowing zone, then the strike. */
  private readonly bossSlam = new GroundSlam({ interval: 5, radius: 3.2, damage: 18, warn: 1.2 })

  constructor(
    private readonly hooks: ChapterHooks,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    applySkyFog(this.scene, 0x7a9ab0, 16, 75)

    this.sun = new THREE.DirectionalLight(0xdfeaf2, 1.6)
    this.sun.position.set(-6, 18, 8)
    this.scene.add(this.sun, new THREE.AmbientLight(0x557788, 0.9))

    this.buildQuarter()
    this.water = new WaterSurface()
    this.water.mesh.position.y = WATER_Y
    this.scene.add(this.water.mesh)

    this.dust = new DustParticles(200, 44)
    this.dust.setColor(0xbfd8e0)
    this.scene.add(this.dust.points)

    this.player = new Player(this.kit)
    this.player.root.position.set(0, 0, 10)
    this.scene.add(this.player.root)

    this.camera.position.set(0, 6, 16)
    this.camera.lookAt(0, 1, 0)
  }

  private buildQuarter(): void {
    // Central plaza island: the dry hub above the flood line.
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(10, 9, 2.4, 20),
      this.kit.material(0x6a7a86),
    )
    plaza.position.y = -1.2
    this.kit.outline(plaza)
    this.scene.add(plaza)

    // Sunken rooftops: the main road across the quarter.
    MAIN_ROAD.forEach((s, i) => {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(s.sx, 0.5, s.sz), this.kit.material(i % 2 === 0 ? 0x5a6a76 : 0x4f6270))
      roof.position.set(s.x, s.y, s.z)
      this.kit.outline(roof)
      this.scene.add(roof)
      this.platforms.push({ center: roof.position.clone(), size: new THREE.Vector2(s.sx, s.sz), height: 0.5 })
    })

    // The hidden detour behind the facade wall — narrow, dark, trap-free.
    const facade = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4.5, 12), this.kit.material(0x4a5866))
    facade.position.set(-4.5, 1.2, -10)
    this.kit.outline(facade)
    this.scene.add(facade)
    HIDDEN_PATH.forEach((s) => {
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.4, 2.6), this.kit.material(0x54626e))
      step.position.set(s.x, s.y, s.z)
      this.kit.outline(step)
      this.scene.add(step)
      this.platforms.push({ center: step.position.clone(), size: new THREE.Vector2(2.4, 2.6), height: 0.4 })
    })

    // A salvager's chest marks the end of the hidden path.
    const chest = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.8), this.kit.material(0x8a6a3a, 0x3a2408))
    chest.position.set(-8, 3.6, -27)
    this.kit.outline(chest)
    this.scene.add(chest)

    // Traps on the main road — the flooded quarter bites back.
    for (const spot of [
      { x: 0, z: -8 },
      { x: 3, z: -14 },
      { x: -2, z: -19 },
    ]) {
      const trap = new FloorTrap(this.kit, new THREE.Vector3(spot.x, 0.9, spot.z), 15, 2.5)
      this.traps.push(trap)
      this.scene.add(trap.spikes)
    }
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
    for (let i = 0; i < spec.drowned; i++) {
      const angle = Math.random() * Math.PI * 2
      const e = new Drowned(this.kit)
      e.root.position.set(Math.cos(angle) * 9, GROUND_Y, Math.sin(angle) * 9)
      this.scene.add(e.root)
      this.enemies.push(e)
    }
  }

  private spawnBoss(): void {
    this.bossSpawned = true
    this.boss = new AbyssVoice(this.kit)
    this.boss.root.position.set(0, 0, -14)
    this.scene.add(this.boss.root)
    this.hooks.onBossAppeared('Голос бездны')
    this.hooks.onBossHp(this.boss.hp, this.boss.maxHp)
  }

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
    // Sky Lantern: a burst of light that also staggers the flood for a moment.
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
    this.water.tick(dt)

    movePlayerRoot(this.player.root, moveDir, yaw, dt, 6)

    // Vertical: gravity toward rooftops, plaza or the water line.
    const prevY = this.player.root.position.y
    this.vy += GRAVITY * dt
    this.player.root.position.y += this.vy * dt
    const landed = resolveLanding(
      this.player.root.position.x,
      this.player.root.position.z,
      prevY,
      this.player.root.position.y,
      this.platforms,
      WATER_Y,
    )
    if (this.player.root.position.y <= landed) {
      this.player.root.position.y = landed
      this.vy = 0
    }
    // Treading water is survivable but punishing: the flood drains the keeper.
    if (this.player.root.position.y <= WATER_Y + 0.01) {
      this.hooks.onPlayerHit(4 * dt)
    }

    // Traps trigger underfoot.
    for (const trap of this.traps) {
      const dmg = trap.tick(dt, this.player.root.position)
      if (dmg > 0) this.hooks.onPlayerHit(dmg)
    }

    clampToRadius(this.player.root, QUARTER_RADIUS)

    this.player.tick(dt)
    this.dust.tick(dt)

    for (const e of [...this.enemies]) {
      e.tick(dt, this.player.root.position, (damage) => this.hooks.onPlayerHit(damage))
    }
    if (this.boss) {
      this.boss.tick(dt, this.player.root.position, (damage) => this.hooks.onPlayerHit(damage))
      this.hooks.onBossHp(this.boss.hp, this.boss.maxHp)
      // The Voice slams the ground: a telegraphed zone, then the strike.
      this.bossSlam.tick(dt, this.player.root.position, this.hooks.vfx, (d) => this.hooks.onPlayerHit(d))
    }

    if (this.spawnTimer > 0) {
      this.spawnTimer -= dt
      if (this.spawnTimer <= 0) this.spawnWave()
    }
  }
}
