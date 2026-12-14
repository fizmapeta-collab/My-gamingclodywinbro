import * as THREE from 'three'
import { applySkyFog } from './celShading'
import { CelShadingKit, DustParticles, Enemy, GateWarden, Player } from './entities'
import type { Vec2 } from '../core/input'

export interface ChapterHooks {
  onPlayerHit: (damage: number) => void
  onWaveChanged: (wave: number, total: number) => void
  onBossHp: (hp: number, max: number) => void
  onBossDefeated: () => void
  onShardCollected: () => void
}

const ARENA_RADIUS = 24

/** Chapter 1 «Маяк на краю»: lighthouse island, 3 waves, Gate Warden mini-boss. */
export class Chapter1 {
  readonly scene = new THREE.Scene()
  readonly player: Player
  private readonly kit = new CelShadingKit()
  private readonly enemies: Enemy[] = []
  private readonly dust: DustParticles
  private readonly sun: THREE.DirectionalLight
  private wave = 0
  private readonly totalWaves = 3
  private bossSpawned = false
  private boss: GateWarden | null = null
  private spawnTimer = 0

  constructor(
    private readonly hooks: ChapterHooks,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    applySkyFog(this.scene, 0x8fb8d8, 20, 90)

    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.2)
    this.sun.position.set(10, 18, 8)
    this.scene.add(this.sun, new THREE.AmbientLight(0x8899bb, 0.7))

    this.buildIsland()
    this.dust = new DustParticles()
    this.scene.add(this.dust.points)

    this.player = new Player(this.kit)
    this.player.root.position.set(0, 0, 8)
    this.scene.add(this.player.root)

    this.camera.position.set(0, 6, 14)
    this.camera.lookAt(0, 1, 0)
  }

  private buildIsland(): void {
    const ground = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS * 0.85, 2, 24), this.kit.material(0x5a9e6f))
    ground.position.y = -1
    this.kit.outline(ground)
    this.scene.add(ground)

    // The lighthouse itself.
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, 8, 12), this.kit.material(0xe8e2d0))
    tower.position.set(0, 4, -14)
    this.kit.outline(tower)

    const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 1.6, 12), this.kit.material(0x88ccdd, 0x226688))
    lampRoom.position.set(0, 8.8, -14)
    this.kit.outline(lampRoom)

    const beacon = new THREE.PointLight(0xffe9b0, 3, 30)
    beacon.position.set(0, 9, -14)

    // A few rocks for cover.
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9 + Math.random() * 0.6), this.kit.material(0x7a8a99))
      rock.position.set(Math.cos(angle) * 10, 0.4, Math.sin(angle) * 10)
      rock.rotation.set(Math.random(), Math.random(), Math.random())
      this.kit.outline(rock)
      this.scene.add(rock)
    }

    this.scene.add(tower, lampRoom, beacon)
  }

  get currentWave(): number {
    return this.wave
  }

  get bossActive(): boolean {
    return this.boss !== null
  }

  /** Starts the first wave; called when the chapter begins. */
  startWaves(): void {
    if (this.wave === 0) this.spawnWave()
  }

  private spawnWave(): void {
    this.wave += 1
    this.hooks.onWaveChanged(this.wave, this.totalWaves)
    const count = 2 + this.wave
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2
      const enemy = new Enemy(this.kit)
      enemy.root.position.set(Math.cos(angle) * 14, 0, Math.sin(angle) * 14)
      this.scene.add(enemy.root)
      this.enemies.push(enemy)
    }
  }

  private spawnBoss(): void {
    this.bossSpawned = true
    this.boss = new GateWarden(this.kit)
    this.boss.root.position.set(0, 0, -8)
    this.scene.add(this.boss.root)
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
      const dead = nearest.takeDamage(20)
      if (dead) this.removeEnemy(nearest)
    }
  }

  private removeEnemy(target: Enemy): void {
    if (target === this.boss) {
      this.scene.remove(target.root)
      this.boss = null
      this.hooks.onBossDefeated()
      return
    }
    const idx = this.enemies.indexOf(target)
    if (idx >= 0) this.enemies.splice(idx, 1)
    this.scene.remove(target.root)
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
        if (e.takeDamage(35)) this.removeEnemy(e)
      }
    }
  }

  tick(dt: number, moveDir: Vec2, yaw: number): void {
    // Player movement relative to camera yaw.
    const speed = 6
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
    const vel = new THREE.Vector3()
      .addScaledVector(forward, -moveDir.y)
      .addScaledVector(right, moveDir.x)
    if (vel.lengthSq() > 0) {
      vel.normalize().multiplyScalar(speed * dt)
      this.player.root.position.add(vel)
      this.player.root.lookAt(
        this.player.root.position.x + vel.x * 10,
        this.player.root.position.y,
        this.player.root.position.z + vel.z * 10,
      )
    }

    // Keep the player on the island.
    const horiz = new THREE.Vector2(this.player.root.position.x, this.player.root.position.z)
    if (horiz.length() > ARENA_RADIUS) {
      horiz.normalize().multiplyScalar(ARENA_RADIUS)
      this.player.root.position.x = horiz.x
      this.player.root.position.z = horiz.y
    }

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
