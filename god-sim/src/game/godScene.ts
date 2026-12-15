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
import type { AssetBundle } from './assetRegistry'
import { applySplatMapping } from './terrainSplat'
import { waterFromTerrain, type WaterSurface } from './water'
import { createClouds, createSkyDome, makeGlowTexture, ParticlePool, type CloudLayer, type SkyDome } from './atmosphere'
import { createCampfire, type Campfire } from './campfire'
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
import type { Weather, WolfState } from '../sim/events'
import type { Grave } from '../sim/settlement'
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
  private readonly hemisphere: THREE.HemisphereLight
  private readonly moon: THREE.DirectionalLight
  private readonly raycaster = new THREE.Raycaster()
  private readonly treeGeometry = new THREE.ConeGeometry(0.55, 1.4, 6)
  private readonly trunkGeometry = new THREE.CylinderGeometry(0.12, 0.16, 0.8, 5)
  private readonly stoneGeometry = new THREE.DodecahedronGeometry(0.42)
  private objects: WorldObject[] = []
  private ping: THREE.Mesh | null = null
  private pingLife = 0
  /** Terrain + decorations move together for the intro island rise. */
  private readonly landGroup = new THREE.Group()
  /** Graves, wolves, fires, bolts and spirits live here, not in saves. */
  private readonly fxGroup = new THREE.Group()
  /** Atmosphere systems (filled on attachAssets). */
  private skyDome: SkyDome | null = null
  private clouds: CloudLayer | null = null
  private particles: ParticlePool | null = null
  private waterSurface: WaterSurface | null = null
  private campfire: Campfire | null = null
  private elapsed = 0
  /** GLB templates for trees/stones (fallback cones until assets attach). */
  private assets: AssetBundle | null = null
  private readonly grassGroup = new THREE.Group()
  private weather: Weather = 'clear'
  private graveCount = -1
  private readonly graveMeshes: THREE.Object3D[] = []
  private readonly wolfMeshes = new Map<number, THREE.Group>()
  private readonly fireMeshes: THREE.Mesh[] = []
  private readonly buildingMeshes: THREE.Object3D[] = []
  private buildingKey = ''
  private bolt: THREE.Mesh | null = null
  private boltLife = 0
  private readonly spirits: Array<{ points: THREE.Points; life: number }> = []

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
    this.landGroup.add(this.terrainMesh)
    this.scene.add(this.landGroup)
    this.scene.add(this.fxGroup)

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
    // Night readability (owner fix): sky/ground bounce keeps forms lit after
    // sundown, and a dedicated cool moon directional takes over from the sun.
    this.hemisphere = new THREE.HemisphereLight(0x9db4e8, 0x5a4a38, 0.6)
    this.scene.add(this.hemisphere)
    this.moon = new THREE.DirectionalLight(0xbfd0ff, 0)
    this.moon.castShadow = false
    this.scene.add(this.moon)
    this.landGroup.add(this.objectsGroup)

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

  /**
   * Part 4 (spec §4): attaches the loaded asset bundle — splat terrain,
   * shader water, sky dome, clouds, particle pool, the living campfire and
   * GLB factories for nature and buildings. Sync; main awaits loadAssets.
   */
  attachAssets(bundle: AssetBundle): void {
    this.assets = bundle

    // Terrain: 4-layer splat (sand/grass/rock/snow by height + slope).
    if (this.terrainMesh.material instanceof THREE.Material) {
      applySplatMapping(this.terrainMesh.material as THREE.Material & { onBeforeCompile: THREE.Material['onBeforeCompile'] }, bundle.splat)
    }

    // Water: replace the Phong placeholder with the shader surface.
    this.scene.remove(this.waterMesh)
    this.waterSurface = waterFromTerrain(WORLD_SIZE, SEA_LEVEL, this.terrain.heights, this.terrain.size)
    this.scene.add(this.waterSurface.mesh)

    // Atmosphere: gradient sky above the fog, drifting clouds, particles.
    this.skyDome = createSkyDome(300)
    this.scene.add(this.skyDome.mesh)
    this.clouds = createClouds(WORLD_SIZE)
    this.scene.add(this.clouds.group)
    this.particles = new ParticlePool((x, z) => heightAtWorld(this.terrain, x, z))
    this.scene.add(this.particles.group)

    // The living campfire at the village heart (owner fix: not a primitive).
    const base = bundle.models.get('props/campfire-base.glb')
    const logs = bundle.models.get('props/campfire-logs.glb')
    if (base) {
      this.campfire = createCampfire(base, logs ?? null)
      this.campfire.group.position.set(4, heightAtWorld(this.terrain, 4, 4), 4)
      this.fxGroup.add(this.campfire.group)
    }

    // Grass clumps: scattered deterministically over the grass band —
    // greenery without touching the sim-driven objectsGroup.
    const grassKeys = ['nature/Grass_1_A.glb', 'nature/Grass_1_C.glb', 'nature/Grass_2_B.glb', 'nature/Bush_1_A.glb', 'nature/Bush_2_C.glb']
    let seed = 424242
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647
      return seed / 2147483647
    }
    let placed = 0
    for (let i = 0; i < 500 && placed < 240; i += 1) {
      const x = (rand() - 0.5) * WORLD_SIZE * 0.8
      const z = (rand() - 0.5) * WORLD_SIZE * 0.8
      const y = heightAtWorld(this.terrain, x, z)
      if (y < 0.6 || y > 6.0) continue
      const clump = this.fromTemplate(grassKeys[placed % grassKeys.length] ?? grassKeys[0]!, 0.45 + rand() * 0.25, 'Трава')
      if (!clump) break
      clump.position.set(x, y, z)
      clump.rotation.y = rand() * Math.PI * 2
      this.grassGroup.add(clump)
      placed += 1
    }
    this.landGroup.add(this.grassGroup)

    this.syncObjects()
  }

  /** Sparks at a lightning strike point (called with the bolt). */
  emitSparks(x: number, z: number): void {
    this.particles?.emit('sparks', x, heightAtWorld(this.terrain, x, z) + 1, z, 40, 1.2, 1.4)
  }

  /** Golden rising motes where a blessing lands. */
  emitBlessing(x: number, z: number): void {
    this.particles?.emit('blessing', x, heightAtWorld(this.terrain, x, z) + 0.4, z, 50, 0.8, 2.2)
  }

  /** Smoke burst when a tree catches fire. */
  emitTreeFire(x: number, z: number): void {
    this.particles?.emit('smoke', x, heightAtWorld(this.terrain, x, z) + 1.5, z, 20, 0.8, 3)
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
      this.waterSurface?.setHeights(this.terrain.heights, this.terrain.size)
      const drowned = pruneSubmerged(this.objects, this.terrain)
      this.objects = drowned.objects
      pruned = drowned.removed
    }
    if (added > 0 || pruned > 0) this.syncObjects()
    return { changedHeights, added, pruned }
  }

  /** World-space terrain point under a screen tap (powers, placement). */
  terrainPointAt(clientX: number, clientY: number): { x: number; z: number } | null {
    return this.screenToTerrainPoint(clientX, clientY)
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
    this.hemisphere.intensity = light.hemisphereIntensity
    // The moon rides opposite the sun and never casts shadows (one shadow
    // map per frame is the budget on mobile).
    this.moon.position.set(-this.sun.position.x, Math.abs(this.sun.position.y) + 10, -this.sun.position.z)
    this.moon.intensity = light.moonIntensity
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.setHex(light.fogColor)
    if (this.scene.background instanceof THREE.Color) this.scene.background.setHex(light.skyColor)
    const daylight = Math.max(0, Math.min(1, light.elevation))
    const water = this.waterMesh.material
    if (water instanceof THREE.MeshPhongMaterial) {
      water.color.setHex(lerpColor(0x123a66, 0x2a6db5, daylight))
    }

    // Atmosphere (part 4): sky palette, clouds, ambient particles, water.
    this.elapsed += dt
    this.skyDome?.setPalette(
      new THREE.Color(light.skyColor).lerp(new THREE.Color(0x0a1030), 1 - daylight),
      new THREE.Color(light.fogColor),
      this.sun.position.clone().normalize(),
      new THREE.Color(light.sunColor),
      Math.max(0.12, daylight),
    )
    this.clouds?.setDaylight(daylight, this.weather === 'rain' || this.weather === 'storm')
    this.clouds?.update(dt)
    this.waterSurface?.setDaylight(new THREE.Color(light.sunColor), daylight)
    this.waterSurface?.update(this.elapsed)
    this.campfire?.update(dt, this.elapsed)
    if (this.particles) {
      if (daylight > 0.3) this.particles.maintainAmbient('pollen', { x: 0, z: 0 }, WORLD_SIZE * 0.3, 40, dt)
      if (daylight <= 0.05) this.particles.maintainAmbient('fireflies', { x: 0, z: 0 }, WORLD_SIZE * 0.28, 34, dt)
      this.particles.setRain(this.weather === 'rain' || this.weather === 'storm')
      this.particles.update(dt)
    }

    // Weather tint: rain/storm dim the world, drought bakes it warm.
    if (this.weather === 'rain' || this.weather === 'storm') {
      if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.multiplyScalar(0.6)
      if (this.scene.background instanceof THREE.Color) this.scene.background.multiplyScalar(0.6)
      this.sun.intensity *= 0.5
    } else if (this.weather === 'drought') {
      if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.lerp(new THREE.Color(0xffd9a0), 0.35)
      if (this.scene.background instanceof THREE.Color) this.scene.background.lerp(new THREE.Color(0xffd9a0), 0.35)
    }

    if (this.bolt && this.boltLife > 0) {
      this.boltLife -= dt
      const material = this.bolt.material
      if (material instanceof THREE.MeshBasicMaterial) material.opacity = Math.max(0, this.boltLife / 0.3)
      if (this.boltLife <= 0) this.bolt.visible = false
    }
    for (let i = this.spirits.length - 1; i >= 0; i -= 1) {
      const s = this.spirits[i]
      if (!s) continue
      s.life += dt
      s.points.position.y += dt * 1.2
      const mat = s.points.material
      if (mat instanceof THREE.PointsMaterial) mat.opacity = Math.max(0, 0.95 * (1 - s.life / 2.5))
      if (s.life >= 2.5) {
        this.fxGroup.remove(s.points)
        s.points.geometry.dispose()
        this.spirits.splice(i, 1)
      }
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
    this.waterSurface?.setHeights(this.terrain.heights, this.terrain.size)
    this.objects = []
    this.syncObjects()
  }

  loadWorld(terrain: TerrainState, objects: WorldObject[]): void {
    this.terrain.heights.set(terrain.heights)
    this.refreshTerrainPositions()
    this.terrainMesh.geometry.computeVertexNormals()
    this.waterSurface?.setHeights(this.terrain.heights, this.terrain.size)
    this.objects = objects.map((o) => ({ ...o }))
    this.syncObjects()
  }

  /** Live decoration list for the save manager. */
  exportObjects(): WorldObject[] {
    return this.objects
  }

  /** Island rise for the intro: 0 under the sea, 1 resting. */
  setIslandRise(k: number): void {
    this.landGroup.position.y = -30 * (1 - Math.max(0, Math.min(1, k)))
  }

  /** Weather tint read each frame by update(). */
  setWeather(w: Weather): void {
    this.weather = w
  }

  /** God lightning visual: a bright bolt above the strike point. */
  strikeBolt(x: number, z: number): void {
    if (!this.bolt) {
      this.bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.35, 40, 6),
        new THREE.MeshBasicMaterial({ color: 0xfff8d8, transparent: true, opacity: 0.9 }),
      )
      this.fxGroup.add(this.bolt)
    }
    this.bolt.position.set(x, 20 + heightAtWorld(this.terrain, x, z), z)
    this.bolt.visible = true
    this.boltLife = 0.3
  }

  /** Дух света: a brief rising particle burst where someone died. */
  spawnSpirit(x: number, z: number): void {
    const y = heightAtWorld(this.terrain, x, z)
    const positions = new Float32Array(16 * 3)
    for (let i = 0; i < 16; i += 1) {
      positions[i * 3] = x + (Math.random() - 0.5) * 0.6
      positions[i * 3 + 1] = y + 0.3 + Math.random() * 0.4
      positions[i * 3 + 2] = z + (Math.random() - 0.5) * 0.6
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ color: 0xfff2c0, size: 0.35, map: makeGlowTexture(), transparent: true, opacity: 0.95, depthWrite: false }),
    )
    this.fxGroup.add(points)
    this.spirits.push({ points, life: 0 })
  }

  /** Graves, wolves, fires and completed buildings — rebuilt cheaply. */
  syncWorldFx(graves: readonly Grave[], wolves: readonly WolfState[], fires: readonly { x: number; z: number }[], settlement: Settlement): void {
    // Graves: a small standing stone per loss; rebuilt when the count moves.
    if (graves.length !== this.graveCount) {
      this.graveCount = graves.length
      for (const g of this.graveMeshes) this.fxGroup.remove(g)
      this.graveMeshes.length = 0
      for (const g of graves) {
        const stone = new THREE.Mesh(this.stoneGeometry, createToonMaterial(this.ramp, 0x8a8f96))
        stone.scale.set(0.5, 0.7, 0.25)
        stone.position.set(g.x, heightAtWorld(this.terrain, g.x, g.z) + 0.15, g.z)
        stone.userData['label'] = `Могилка: ${g.name}`
        this.fxGroup.add(stone)
        this.graveMeshes.push(stone)
      }
    }

    // Wolves: dark low bodies, added and removed by id.
    const seen = new Set<number>()
    for (const w of wolves) {
      seen.add(w.id)
      let mesh = this.wolfMeshes.get(w.id)
      if (!mesh) {
        mesh = this.makeWolf()
        this.wolfMeshes.set(w.id, mesh)
        this.fxGroup.add(mesh)
      }
      mesh.position.set(w.x, heightAtWorld(this.terrain, w.x, w.z), w.z)
      mesh.visible = true
    }
    for (const [id, mesh] of this.wolfMeshes) {
      if (!seen.has(id)) {
        this.fxGroup.remove(mesh)
        this.wolfMeshes.delete(id)
      }
    }

    // Fires: an emissive flame cone on each burning tree.
    while (this.fireMeshes.length > fires.length) {
      const mesh = this.fireMeshes.pop()
      if (mesh) this.fxGroup.remove(mesh)
    }
    while (this.fireMeshes.length < fires.length) {
      const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 6), new THREE.MeshBasicMaterial({ color: 0xff7a20 }))
      this.fireMeshes.push(mesh)
      this.fxGroup.add(mesh)
    }
    fires.forEach((f, i) => {
      const mesh = this.fireMeshes[i]
      mesh?.position.set(f.x, heightAtWorld(this.terrain, f.x, f.z) + 1.1, f.z)
    })

    // Buildings: huts, farms, the workshop and the temple.
    const key = `${settlement.huts.length}:${settlement.farms.length}:${settlement.workshops}:${settlement.templeBuilt}`
    if (key !== this.buildingKey) {
      this.buildingKey = key
      for (const b of this.buildingMeshes) this.fxGroup.remove(b)
      this.buildingMeshes.length = 0
      for (const h of settlement.huts) this.placeBuilding(this.makeHut(), h.x, h.z)
      for (const f of settlement.farms) this.placeBuilding(this.makeFarm(), f.x, f.z)
      for (let i = 0; i < settlement.workshops; i += 1) this.placeBuilding(this.makeWorkshop(), 8 + i * 4, -6)
      if (settlement.templeBuilt) this.placeBuilding(this.makeTemple(), 0, -14)
    }
  }

  private placeBuilding(mesh: THREE.Object3D, x: number, z: number): void {
    mesh.position.set(x, heightAtWorld(this.terrain, x, z), z)
    this.buildingMeshes.push(mesh)
    this.fxGroup.add(mesh)
  }

  private makeWolf(): THREE.Group {
    // Стилизованный волк: тело, шея, голова с мордой, уши, хвост и лапы —
    // силуэт читается ночью (доказательная сцена «волки ночью»).
    const g = new THREE.Group()
    const fur = createToonMaterial(this.ramp, 0x4a4a58)
    const furDark = createToonMaterial(this.ramp, 0x36363f)
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 0.42), fur)
    body.position.y = 0.52
    body.castShadow = true
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.3), fur)
    neck.position.set(0.5, 0.68, 0)
    neck.rotation.z = -0.5
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.32), fur)
    head.position.set(0.68, 0.78, 0)
    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.16), furDark)
    snout.position.set(0.9, 0.72, 0)
    const earGeo = new THREE.ConeGeometry(0.06, 0.14, 4)
    const earL = new THREE.Mesh(earGeo, furDark)
    earL.position.set(0.62, 0.98, 0.1)
    const earR = new THREE.Mesh(earGeo, furDark)
    earR.position.set(0.62, 0.98, -0.1)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.12), fur)
    tail.position.set(-0.6, 0.62, 0)
    tail.rotation.z = 0.5
    const legGeo = new THREE.BoxGeometry(0.1, 0.34, 0.12)
    const legSpots: Array<[number, number]> = [[0.35, 0.14], [0.35, -0.14], [-0.35, 0.14], [-0.35, -0.14]]
    for (const [lx, lz] of legSpots) {
      const leg = new THREE.Mesh(legGeo, furDark)
      leg.position.set(lx, 0.17, lz)
      g.add(leg)
    }
    g.add(body, neck, head, snout, earL, earR, tail)
    g.userData['label'] = 'Волк'
    return g
  }

  /** Model variants rotate per placement so the forest looks alive. */
  private modelVariant = 0

  /** Clones a GLB template, scaled to `targetHeight` world units. */
  private fromTemplate(key: string, targetHeight: number, label: string): THREE.Object3D | null {
    const template = this.assets?.models.get(key)
    if (!template) return null
    const clone = template.scene.clone(true)
    clone.scale.setScalar(targetHeight / template.height)
    clone.userData['label'] = label
    // GLB templates may carry skinned parts; never frustum-cull those (see
    // villagerRenderer — culling a bound-mid-frame SkinnedMesh crashes).
    clone.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false
    })
    return clone
  }

  private makeHut(): THREE.Object3D {
    const glb = this.fromTemplate('buildings/building_tent_green.glb', 2.2, 'Хижина')
    if (glb) return glb
    const g = new THREE.Group()
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 1, 8), createToonMaterial(this.ramp, 0x9a6a3f))
    base.position.y = 0.5
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1, 8), createToonMaterial(this.ramp, 0x6e4a28))
    roof.position.y = 1.5
    base.castShadow = true
    roof.castShadow = true
    g.add(base, roof)
    g.userData['label'] = 'Хижина'
    return g
  }

  private makeFarm(): THREE.Group {
    // Ферма: грядка soil + всходы (пшеница/кукуруза) + заборчик (Cozy Farm CC0).
    const g = new THREE.Group()
    const soil = this.fromTemplate('farm/soil.glb', 1.2, 'Ферма')
    if (soil) {
      soil.position.y = 0
      g.add(soil)
      const crop = this.modelVariant % 2 === 0 ? 'farm/wheat.glb' : 'farm/corn.glb'
      const cropSpots: Array<[number, number]> = [[-1.1, -0.6], [0, -0.6], [1.1, -0.6], [-1.1, 0.5], [0, 0.5], [1.1, 0.5]]
      for (const [dx, dz] of cropSpots) {
        const plant = this.fromTemplate(crop, 0.7, 'Ферма')
        if (plant) plant.position.set(dx, 0.18, dz)
        if (plant) g.add(plant)
      }
      const fence = this.fromTemplate('farm/fence.glb', 0.6, 'Ферма')
      if (fence) {
        fence.position.set(0, 0.1, 1.4)
        g.add(fence)
      }
      return g
    }
    const soilMesh = new THREE.Mesh(new THREE.BoxGeometry(4, 0.15, 3), createToonMaterial(this.ramp, 0x7a5a30))
    soilMesh.position.y = 0.08
    soilMesh.receiveShadow = true
    const sprouts = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.25, 2.4), createToonMaterial(this.ramp, 0x5fa04a))
    sprouts.position.y = 0.25
    g.add(soilMesh, sprouts)
    g.userData['label'] = 'Ферма'
    return g
  }

  private makeWorkshop(): THREE.Object3D {
    const glb = this.fromTemplate('buildings/building_market_green.glb', 3.2, 'Мастерская')
    if (glb) return glb
    const g = new THREE.Group()
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 2), createToonMaterial(this.ramp, 0x8a6a3f))
    base.position.y = 0.7
    base.castShadow = true
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2, 1, 4), createToonMaterial(this.ramp, 0x555a60))
    roof.position.y = 1.9
    roof.rotation.y = Math.PI / 4
    g.add(base, roof)
    g.userData['label'] = 'Мастерская'
    return g
  }

  private makeTemple(): THREE.Object3D {
    // Великий храм: церковь (эпоха 3) + колодец и башня как ансамбль.
    const g = new THREE.Group()
    const church = this.fromTemplate('buildings/building_church_green.glb', 5.5, 'Великий храм')
    if (church) g.add(church)
    const tower = this.fromTemplate('buildings/building_watchtower_green.glb', 3.4, 'Великий храм')
    if (tower) tower.position.set(-4.2, 0, 2.6)
    if (tower) g.add(tower)
    const well = this.fromTemplate('buildings/building_well_green.glb', 1.6, 'Великий храм')
    if (well) well.position.set(3.8, 0, 2.4)
    if (well) g.add(well)
    if (g.children.length > 0) return g
    const base = new THREE.Mesh(new THREE.BoxGeometry(6, 2.4, 4), createToonMaterial(this.ramp, 0xd8cba8))
    base.position.y = 1.2
    base.castShadow = true
    g.add(base)
    g.userData['label'] = 'Великий храм'
    return g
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

  private makeTree(): THREE.Object3D {
    // KayKit Forest Nature: пять вариантов деревьев, вращение по варианту.
    const keys = ['nature/Tree_1_A.glb', 'nature/Tree_1_B.glb', 'nature/Tree_2_A.glb', 'nature/Tree_3_A.glb', 'nature/Tree_4_A.glb']
    const key = keys[this.modelVariant % keys.length] ?? 'nature/Tree_1_A.glb'
    this.modelVariant += 1
    const glb = this.fromTemplate(key, 2.6, 'Дерево')
    if (glb) {
      glb.rotation.y = (this.modelVariant % 4) * Math.PI / 2
      return glb
    }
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

  private makeStone(): THREE.Object3D {
    const glb = this.fromTemplate(this.modelVariant % 2 === 0 ? 'nature/Rock_1.glb' : 'nature/Rock_2.glb', 0.9, 'Камень')
    this.modelVariant += 1
    if (glb) {
      glb.traverse((n) => {
        const mesh = n as THREE.Mesh
        if (mesh.isMesh) mesh.castShadow = true
      })
      glb.userData['label'] = 'Камень'
      return glb
    }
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
