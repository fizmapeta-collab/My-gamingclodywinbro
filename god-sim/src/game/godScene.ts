/**
 * THREE adapter for the god view: builds the island mesh, water, sky and
 * decorations from the pure state modules and applies brushes to them.
 * Rendering uses the copied engine modules (cel shading + post-processing
 * with the PR #9 perf profile).
 */
import * as THREE from 'three'
import { applySkyFog, createRampTexture, createToonMaterial } from '../engine/celShading'
import { createSceneComposer, type SceneComposer } from '../engine/postprocessing'
import { cappedDpr, selectPerfProfile, type PerfProfile } from '../engine/perfProfile'
import {
  SEA_LEVEL,
  WORLD_SIZE,
  applyHeightBrush,
  applyWaterBrush,
  createTerrainState,
  generateIsland,
  gridToWorld,
  heightAtWorld,
  worldToGrid,
  type TerrainState,
} from './terrain'
import { pruneSubmerged, scatterObjects, type WorldObject } from './objects'
import { Settlement } from '../sim/settlement'
import { VillagerRenderer } from '../sim/villagerRenderer'
import { SIM_CONFIG } from '../sim/config'
import { dayPhase, lightingAt, lerpColor, DAY_LENGTH_SECONDS } from './sky'
import { orbitPosition, type OrbitState } from './orbitCamera'
import type { ToolId } from './touchControls'

/** Brush footprint in grid cells (~4 world units across the island grid). */
export const BRUSH_RADIUS_CELLS = 8
/** Height delta per paint dab at the brush center. */
export const BRUSH_HEIGHT_AMOUNT = 0.5

export interface BrushResult {
  changedHeights: number
  added: number
  pruned: number
}

const ISLAND_SEED = 7

export class GodScene {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly terrain: TerrainState
  /** Village simulation (spec §2); null until the first two are placed. */
  readonly settlement = new Settlement({
    stockpile: { x: 0, z: 0 },
    spots: { wood: { x: 12, z: 6 }, stone: { x: -12, z: 4 }, food: { x: 6, z: 12 } },
  })
  /** Villager meshes; public so the stress page's QA handle can inspect it. */
  readonly villagerRenderer: VillagerRenderer

  private readonly composer: SceneComposer
  /** Shared toon ramp; villagers and other actors shade with it too. */
  readonly ramp: THREE.DataTexture
  private readonly terrainMesh: THREE.Mesh
  private readonly terrainPositions: THREE.BufferAttribute
  private readonly waterMesh: THREE.Mesh
  private readonly objectsGroup = new THREE.Group()
  private readonly sun: THREE.DirectionalLight
  private readonly ambient: THREE.AmbientLight
  private readonly raycaster = new THREE.Raycaster()
  private readonly treeGeometry = new THREE.ConeGeometry(0.55, 1.4, 6)
  private readonly trunkGeometry = new THREE.CylinderGeometry(0.12, 0.16, 0.8, 5)
  private readonly stoneGeometry = new THREE.DodecahedronGeometry(0.42)
  private objects: WorldObject[] = []
  private ping: THREE.Mesh | null = null
  private pingLife = 0

  constructor(canvas: HTMLCanvasElement, profileOverride?: PerfProfile) {
    // QA flags (?noantialias, ?noshadows) match the ?nossao/?nobloom
    // pattern of the post-processing chain — used by the stress harness.
    const flag = (name: string): boolean => typeof window !== 'undefined' && window.location.search.includes(name)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !flag('noantialias') })
    const profile = profileOverride ?? selectPerfProfile(
      window.matchMedia('(pointer: coarse)').matches,
      navigator.maxTouchPoints,
      navigator.userAgent,
    )
    this.renderer.setPixelRatio(cappedDpr(window.devicePixelRatio, profile.dprCap))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = !flag('noshadows')
    this.renderer.shadowMap.type = profile.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400)

    this.ramp = createRampTexture()
    // Fog tuned to the island scale (spans ~64 world units): the game-one
    // defaults (20/90) washed everything out at orbit distance.
    applySkyFog(this.scene, 0x8fb8d8, 70, 260)

    this.terrain = createTerrainState()
    generateIsland(this.terrain, ISLAND_SEED)
    const geo = new THREE.BufferGeometry()
    this.terrainPositions = new THREE.BufferAttribute(new Float32Array(this.terrain.size * this.terrain.size * 3), 3)
    geo.setIndex(new THREE.BufferAttribute(this.buildTerrainIndices(), 1))
    geo.setAttribute('position', this.terrainPositions)
    this.refreshTerrainPositions()
    geo.computeVertexNormals()
    const terrainMaterial = createToonMaterial(this.ramp, 0x7da85a)
    this.terrainMesh = new THREE.Mesh(geo, terrainMaterial)
    this.terrainMesh.receiveShadow = true
    this.scene.add(this.terrainMesh)

    this.waterMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(WORLD_SIZE * 2.2, WORLD_SIZE * 2.2),
      new THREE.MeshPhongMaterial({
        color: 0x2a6db5,
        transparent: true,
        opacity: 0.78,
        shininess: 90,
        specular: 0x88aaff,
      }),
    )
    this.waterMesh.rotation.x = -Math.PI / 2
    this.waterMesh.position.y = SEA_LEVEL
    this.scene.add(this.waterMesh)

    this.sun = new THREE.DirectionalLight(0xfff4e0, 1.2)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    this.sun.shadow.camera.left = -WORLD_SIZE
    this.sun.shadow.camera.right = WORLD_SIZE
    this.sun.shadow.camera.top = WORLD_SIZE
    this.sun.shadow.camera.bottom = -WORLD_SIZE
    this.scene.add(this.sun)
    this.ambient = new THREE.AmbientLight(0x88a0c0, 0.6)
    this.scene.add(this.ambient)
    this.scene.add(this.objectsGroup)

    this.composer = createSceneComposer(this.renderer, this.scene, this.camera, profile)
    this.villagerRenderer = new VillagerRenderer(
      this.scene,
      this.ramp,
      (x, z) => heightAtWorld(this.terrain, x, z),
      SIM_CONFIG.limits.maxVillagers,
    )
    this.syncObjects()
  }

  /** Camera from the orbit state; the god always looks at the island heart. */
  applyOrbit(s: OrbitState): void {
    const p = orbitPosition(s)
    this.camera.position.set(p.x, p.y, p.z)
    this.camera.lookAt(0, 0, 0)
  }

  resize(width: number, height: number): void {
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
    this.composer.setSize(width, height)
  }

  render(): void {
    this.composer.render()
  }

  /** Applies a tool at a screen point. Faith spending is the caller's job. */
  paint(tool: ToolId, clientX: number, clientY: number): BrushResult {
    const empty: BrushResult = { changedHeights: 0, added: 0, pruned: 0 }
    if (tool === 'camera') return empty
    const point = this.screenToTerrainPoint(clientX, clientY)
    if (!point) return empty

    const gx = worldToGrid(point.x, this.terrain.size)
    const gz = worldToGrid(point.z, this.terrain.size)
    let changedHeights = 0
    let added = 0

    if (tool === 'raise' || tool === 'lower') {
      const amount = tool === 'raise' ? BRUSH_HEIGHT_AMOUNT : -BRUSH_HEIGHT_AMOUNT
      changedHeights = applyHeightBrush(this.terrain, gx, gz, BRUSH_RADIUS_CELLS, amount)
    } else if (tool === 'water') {
      changedHeights = applyWaterBrush(this.terrain, gx, gz, BRUSH_RADIUS_CELLS)
    } else if (tool === 'forest' || tool === 'stones') {
      const type = tool === 'forest' ? 'tree' : 'stone'
      const result = scatterObjects(
        this.terrain,
        this.objects,
        type,
        point.x,
        point.z,
        BRUSH_RADIUS_CELLS,
        4,
        Math.random,
      )
      this.objects = result.objects
      added = result.added.length
    }

    let pruned = 0
    if (changedHeights > 0) {
      this.refreshTerrainPositions()
      this.terrainMesh.geometry.computeVertexNormals()
      const drowned = pruneSubmerged(this.objects, this.terrain)
      this.objects = drowned.objects
      pruned = drowned.removed
    }
    if (added > 0 || pruned > 0) this.syncObjects()
    return { changedHeights, added, pruned }
  }

  /** Tap selection: names a decoration or pings the ground. */
  selectAt(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    const objHit = this.raycaster.intersectObject(this.objectsGroup, true)[0]
    if (objHit) {
      const label = objHit.object.userData['label']
      return typeof label === 'string' ? label : 'Дерево'
    }
    const point = this.screenToTerrainPoint(clientX, clientY)
    if (!point) return null
    this.spawnPing(point.x, point.z)
    return `${point.x.toFixed(1)}, ${point.z.toFixed(1)}`
  }

  /** Первые два жителя — игрок ставит их точкой кисти (spec §2). */
  placeFirstVillagers(clientX: number, clientY: number): number {
    const point = this.screenToTerrainPoint(clientX, clientY)
    if (!point) return 0
    const placed = this.settlement.placeFirstVillagers(point.x, point.z)
    this.villagerRenderer.sync(this.settlement)
    return placed.length
  }

  /** Simulation tick + villager pose update (called once per frame). */
  updateVillagers(dt: number): void {
    if (dt <= 0) return
    this.settlement.tick(dt)
    this.villagerRenderer.sync(this.settlement)
    this.villagerRenderer.update(this.settlement, this.camera, dt)
  }

  /** Live settlement snapshot for the HUD and save manager. */
  exportSettlement(): ReturnType<Settlement['snapshot']> {
    return this.settlement.snapshot()
  }

  /** Day/night lighting from the world clock; water reacts to the light. */
  update(dt: number, timeOfDay: number): void {
    const light = lightingAt(dayPhase(timeOfDay, DAY_LENGTH_SECONDS))
    const azimuth = dayPhase(timeOfDay, DAY_LENGTH_SECONDS) * Math.PI * 2
    const elevationAngle = Math.asin(Math.max(-1, Math.min(1, light.elevation)))
    this.sun.position.set(
      Math.cos(azimuth) * Math.cos(elevationAngle) * 80,
      Math.sin(elevationAngle) * 80,
      Math.sin(azimuth) * Math.cos(elevationAngle) * 80,
    )
    this.sun.intensity = light.sunIntensity
    this.sun.color.setHex(light.sunColor)
    this.ambient.color.setHex(light.ambientColor)
    this.ambient.intensity = light.ambientIntensity
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.setHex(light.fogColor)
    if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(light.skyColor)
    const daylight = Math.max(0, Math.min(1, light.elevation))
    const water = this.waterMesh.material
    if (water instanceof THREE.MeshPhongMaterial) {
      water.color.setHex(lerpColor(0x123a66, 0x2a6db5, daylight))
    }

    if (this.ping && this.pingLife > 0) {
      this.pingLife -= dt
      const material = this.ping.material
      if (material instanceof THREE.MeshBasicMaterial) material.opacity = Math.max(0, this.pingLife * 2)
      if (this.pingLife <= 0) this.ping.visible = false
    }
  }

  /** Replaces the world with a freshly generated island (Новый мир). */
  resetWorld(seed = ISLAND_SEED): void {
    generateIsland(this.terrain, seed)
    this.refreshTerrainPositions()
    this.terrainMesh.geometry.computeVertexNormals()
    this.objects = []
    this.syncObjects()
  }

  loadWorld(terrain: TerrainState, objects: WorldObject[]): void {
    this.terrain.heights.set(terrain.heights)
    this.refreshTerrainPositions()
    this.terrainMesh.geometry.computeVertexNormals()
    this.objects = objects.map((o) => ({ ...o }))
    this.syncObjects()
  }

  /** Live decoration list for the save manager. */
  exportObjects(): WorldObject[] {
    return this.objects
  }

  dispose(): void {
    this.composer.dispose()
    this.renderer.dispose()
  }

  private screenToTerrainPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    const hit = this.raycaster.intersectObject(this.terrainMesh, false)[0]
    return hit ? { x: hit.point.x, z: hit.point.z } : null
  }

  private refreshTerrainPositions(): void {
    const size = this.terrain.size
    for (let gz = 0; gz < size; gz += 1) {
      for (let gx = 0; gx < size; gx += 1) {
        const i = gz * size + gx
        const h = this.terrain.heights[i]
        this.terrainPositions.setXYZ(i, gridToWorld(gx, size), h === undefined ? SEA_LEVEL : h, gridToWorld(gz, size))
      }
    }
    this.terrainPositions.needsUpdate = true
  }

  private buildTerrainIndices(): Uint32Array {
    const size = this.terrain.size
    const indices = new Uint32Array((size - 1) * (size - 1) * 6)
    let o = 0
    for (let gz = 0; gz < size - 1; gz += 1) {
      for (let gx = 0; gx < size - 1; gx += 1) {
        const a = gz * size + gx
        const b = a + 1
        const c = a + size
        const d = c + 1
        indices[o] = a
        indices[o + 1] = c
        indices[o + 2] = b
        indices[o + 3] = b
        indices[o + 4] = c
        indices[o + 5] = d
        o += 6
      }
    }
    return indices
  }

  private syncObjects(): void {
    this.objectsGroup.clear()
    for (const o of this.objects) {
      const y = heightAtWorld(this.terrain, o.x, o.z)
      const mesh = o.type === 'tree' ? this.makeTree() : this.makeStone()
      mesh.position.set(o.x, y, o.z)
      this.objectsGroup.add(mesh)
    }
  }

  private makeTree(): THREE.Group {
    const g = new THREE.Group()
    const foliage = new THREE.Mesh(this.treeGeometry, createToonMaterial(this.ramp, 0x3f7d3a))
    foliage.position.y = 1.0
    foliage.castShadow = true
    const trunk = new THREE.Mesh(this.trunkGeometry, createToonMaterial(this.ramp, 0x7a5230))
    trunk.position.y = 0.4
    g.add(foliage, trunk)
    g.userData['label'] = 'Дерево'
    return g
  }

  private makeStone(): THREE.Mesh {
    const mesh = new THREE.Mesh(this.stoneGeometry, createToonMaterial(this.ramp, 0x9aa3ab))
    mesh.castShadow = true
    mesh.userData['label'] = 'Камень'
    return mesh
  }

  private spawnPing(x: number, z: number): void {
    if (!this.ping) {
      this.ping = new THREE.Mesh(
        new THREE.RingGeometry(0.5, 0.7, 32),
        new THREE.MeshBasicMaterial({ color: 0xffe8a0, transparent: true, side: THREE.DoubleSide }),
      )
      this.ping.rotation.x = -Math.PI / 2
      this.scene.add(this.ping)
    }
    this.ping.position.set(x, heightAtWorld(this.terrain, x, z) + 0.15, z)
    this.ping.visible = true
    this.pingLife = 0.5
  }
}
