import * as THREE from 'three'
import { applySkyFog } from './celShading'
import { CelShadingKit, DustParticles, Enemy, GateWarden, Player } from './entities'
import { AmbientParticles, SparkBursts } from './effects'
import { Sky } from './sky'
import { WaterSurface } from './water'
import { trySharedAssets, type AssetLibrary, type EnvironmentAssetName } from './assetLibrary'
import type { ChapterHooks } from './chapter'
import { clampToRadius, damageEnemy, movePlayerRoot } from './chapter'
import type { Vec2 } from '../core/input'

const ARENA_RADIUS = 24

/** Chapter 1 «Маяк на краю»: lighthouse island, 3 waves, Gate Warden mini-boss. */
export class Chapter1 {
  readonly scene = new THREE.Scene()
  readonly player: Player
  private readonly kit = new CelShadingKit()
  private readonly library: AssetLibrary | null
  private readonly enemies: Enemy[] = []
  private readonly dust: DustParticles
  private readonly particles: AmbientParticles
  private readonly sparks = new SparkBursts()
  private readonly sky = new Sky()
  private readonly water = new WaterSurface()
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
    this.library = trySharedAssets()
    applySkyFog(this.scene, 0x8fb8d8, 30, 120)

    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.2)
    this.sun.position.set(10, 18, 8)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    this.sun.shadow.camera.left = -32
    this.sun.shadow.camera.right = 32
    this.sun.shadow.camera.top = 32
    this.sun.shadow.camera.bottom = -32
    this.sun.shadow.camera.far = 60
    this.scene.add(this.sun, new THREE.AmbientLight(0x8899bb, 0.7))

    this.buildIsland()
    this.buildSkyAndWater()
    // CC0 props need the bundled models; headless construction skips them.
    if (this.library) this.buildEnvironment()

    this.dust = new DustParticles()
    this.particles = new AmbientParticles()
    this.scene.add(this.dust.points, this.particles.group, this.sparks.points)

    this.player = new Player(this.kit)
    this.player.root.position.set(0, 0, 8)
    this.scene.add(this.player.root)

    this.camera.position.set(0, 6, 14)
    this.camera.lookAt(0, 1, 0)
  }

  private buildIsland(): void {
    const ground = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS * 0.85, 2, 24),
      this.kit.material(0x5a9e6f),
    )
    ground.position.y = -1
    ground.receiveShadow = true
    this.kit.outline(ground)
    this.scene.add(ground)

    // The lighthouse itself.
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, 8, 12), this.kit.material(0xe8e2d0))
    tower.position.set(0, 4, -14)
    tower.castShadow = true
    this.kit.outline(tower)

    const lampRoom = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 1.6, 12), this.kit.material(0x88ccdd, 0x226688))
    lampRoom.position.set(0, 8.8, -14)
    this.kit.outline(lampRoom)

    const beacon = new THREE.PointLight(0xffe9b0, 3, 30)
    beacon.position.set(0, 9, -14)

    this.scene.add(tower, lampRoom, beacon)
  }

  private buildSkyAndWater(): void {
    this.scene.add(this.sky.group, this.water.mesh)
  }

  /**
   * Places a bundled environment piece, normalizing it to `height` units tall.
   * All bundled packs are Y-up with the piece's base at y = 0.
   */
  private place(
    asset: EnvironmentAssetName,
    x: number,
    z: number,
    opts: { height?: number; scale?: number; y?: number; rotY?: number } = {},
  ): void {
    const library = this.library
    if (!library) return
    const piece = library.clone(asset)
    const raw = new THREE.Box3().setFromObject(piece)
    const rawSize = raw.getSize(new THREE.Vector3())
    const normalized = opts.height !== undefined ? opts.height / Math.max(0.001, rawSize.y) : opts.scale ?? 1
    piece.scale.multiplyScalar(normalized)

    // Holder carries the yaw; the piece keeps its own orientation.
    const holder = new THREE.Group()
    holder.add(piece)
    holder.rotation.y = opts.rotY ?? 0

    // Sit the piece on the ground (or on opts.y) after scaling.
    const box = new THREE.Box3().setFromObject(holder)
    holder.position.set(x, (opts.y ?? 0) - box.min.y, z)
    holder.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (mesh.isMesh) {
        mesh.castShadow = true
        mesh.receiveShadow = true
      }
    })
    this.scene.add(holder)
  }

  /** Ruins, cottages and greenery from the bundled CC0 packs. */
  private buildEnvironment(): void {
    // Two cottages assembled from fantasy-town wall pieces.
    this.buildCottage(-14, 4, 0.4)
    this.buildCottage(13, -10, 2.2)

    // Ruins: a broken colonnade and scattered debris.
    const ruinSpots: Array<[number, number, number]> = [
      [-8, -12, 0.2], [-5.5, -13.5, 0.9], [-10.5, -13.8, 1.6],
      [9, 12, 0.4], [11.5, 13.5, 1.1],
    ]
    for (const [x, z, rot] of ruinSpots) {
      this.place('column_round_short', x, z, { height: 3.2, rotY: rot })
    }
    this.place('arch_gothic', 0, -18, { height: 4.5 })
    this.place('arch_round', 16, 2, { height: 3.6, rotY: Math.PI / 3 })
    this.place('bricks', -12, -8, { height: 0.8, rotY: 0.7 })
    this.place('barrel', -13, 8, { height: 1.0, rotY: 1.2 })
    this.place('barrel', -12.2, 8.8, { height: 1.0 })
    this.place('chest', 14, 14, { height: 0.9, rotY: -0.6 })

    // Greenery around the arena edge.
    const greenSpots: Array<[EnvironmentAssetName, number, number, number]> = [
      ['tree_high', -18, -4, 4.5], ['tree', 18, 8, 3.6], ['tree', -16, 14, 3.2],
      ['tree_high', 6, -20, 4.2], ['tree', -20, 6, 3.8],
      ['bush_large', -10, 16, 1.2], ['bush_round', 12, -16, 1.0], ['bush_round', -17, -1, 0.9],
      ['plant', 8, 6, 0.7], ['plant', -6, -16, 0.6],
      ['rocks_high', 20, -4, 1.6], ['rocks_high', -20, -10, 1.4], ['stones', 4, 18, 0.7],
      ['fence', -2, 21, 1.4], ['fence', 0.4, 21, 1.4], ['fence', -4.4, 21, 1.4],
    ]
    for (const [asset, x, z, h] of greenSpots) {
      this.place(asset, x, z, { height: h, rotY: Math.random() * Math.PI * 2 })
    }

    // Street lanterns near the cottages.
    this.place('lantern', -12, 6, { height: 2.6 })
    this.place('lantern', 11, -8, { height: 2.6 })
    const lampLight1 = new THREE.PointLight(0xffd9a0, 2.2, 10)
    lampLight1.position.set(-12, 2.4, 6)
    const lampLight2 = new THREE.PointLight(0xffd9a0, 2.2, 10)
    lampLight2.position.set(11, 2.4, -8)
    this.scene.add(lampLight1, lampLight2)
  }

  /**
   * A cottage from modular wall pieces. Kenney walls are 1×1 with 0.1
   * thickness along X, so side walls stay unrotated and front/back walls
   * yaw by 90°.
   */
  private buildCottage(x: number, z: number, rotY: number): void {
    const library = this.library
    if (!library) return
    const cottage = new THREE.Group()
    const s = 3 // wall height and width after scaling
    const addPiece = (asset: EnvironmentAssetName, px: number, py: number, pz: number, yaw: number, height = s): void => {
      const piece = library.clone(asset)
      const raw = new THREE.Box3().setFromObject(piece)
      piece.scale.multiplyScalar(height / Math.max(0.001, raw.getSize(new THREE.Vector3()).y))
      piece.position.set(px, py, pz)
      piece.rotation.y = yaw
      piece.traverse((node) => {
        const mesh = node as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = true
          mesh.receiveShadow = true
        }
      })
      cottage.add(piece)
    }

    // Square footprint: front (door, faces +Z), back (window), two sides.
    addPiece('wall_wood_door', 0, 0, s / 2, Math.PI / 2)
    addPiece('wall_wood_window_glass', 0, 0, -s / 2, Math.PI / 2)
    addPiece('wall_wood', -s / 2, 0, 0, 0)
    addPiece('wall_wood', s / 2, 0, 0, 0)

    // Roof cap and gable sit on top of the walls.
    addPiece('roof', 0, s, 0, Math.PI / 2, s * 0.6)
    addPiece('roof_gable', 0, s, 0, 0, s * 0.55)
    addPiece('chimney', s * 0.3, s, 0, 0, 1.4)

    cottage.position.set(x, 0, z)
    cottage.rotation.y = rotY
    this.scene.add(cottage)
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
    this.hooks.onProgress('Волна', this.wave, this.totalWaves)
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
    this.hooks.onBossAppeared('Страж ворот')
    this.hooks.onBossHp(this.boss.hp, this.boss.maxHp)
  }

  /** Player attack: damages the nearest enemy in front within reach. */
  attack(): void {
    this.player.playAttack()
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
      this.sparks.burst(nearest.root.position)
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
        this.sparks.burst(e.root.position, 10)
        const dead = damageEnemy(e, 35, this.hooks, true)
        if (dead) this.removeEnemy(e, true)
      }
    }
  }

  tick(dt: number, moveDir: Vec2, yaw: number): void {
    // Player movement relative to camera yaw.
    const moved = movePlayerRoot(this.player.root, moveDir, yaw, dt, 6)
    this.player.setLocomotion(moved ? 6 : 0)
    // Light footprints while sprinting.
    if (moved) this.hooks.vfx?.runTrail(this.player.root.position)

    // Keep the player on the island.
    clampToRadius(this.player.root, ARENA_RADIUS)

    this.player.tick(dt)
    this.dust.tick(dt)
    this.sky.tick(dt)
    this.water.tick(dt)
    this.particles.tick(dt)
    this.sparks.tick(dt)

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
