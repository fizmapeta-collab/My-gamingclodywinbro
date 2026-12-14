import * as THREE from 'three'

/**
 * Combat and magic VFX layer: pooled GPU particles, shockwave rings, swing
 * and run trails, boss telegraph zones, enemy death dissolve, camera shake
 * and hit-stop. Pure logic (pools, state machines) is separated from the
 * THREE rendering adapters so it is unit-testable headlessly and free of
 * per-frame allocations.
 */

/** Mobile perf: never render above this device pixel ratio. */
export function cappedDpr(dpr: number, max = 2): number {
  return Math.max(1, Math.min(dpr, max))
}

/**
 * Fixed-capacity particle pool over flat typed arrays. `spawn` overwrites
 * the oldest slot (ring buffer), `tick` integrates motion in place — no
 * allocation after construction.
 */
export class ParticlePool {
  readonly capacity: number
  readonly positions: Float32Array
  readonly colors: Float32Array
  readonly sizes: Float32Array
  /** Remaining life as a fraction of the particle's full life (0..1). */
  readonly lifeFrac: Float32Array
  private readonly velocities: Float32Array
  private readonly lives: Float32Array
  private readonly maxLives: Float32Array
  private readonly gravities: Float32Array
  private cursor = 0
  private aliveCount = 0

  constructor(capacity: number) {
    this.capacity = capacity
    this.positions = new Float32Array(capacity * 3)
    this.colors = new Float32Array(capacity * 3)
    this.sizes = new Float32Array(capacity)
    this.lifeFrac = new Float32Array(capacity)
    this.velocities = new Float32Array(capacity * 3)
    this.lives = new Float32Array(capacity)
    this.maxLives = new Float32Array(capacity)
    this.gravities = new Float32Array(capacity)
  }

  get alive(): number {
    return this.aliveCount
  }

  spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    r: number,
    g: number,
    b: number,
    gravity = 0,
  ): void {
    const i = this.cursor
    this.cursor = (this.cursor + 1) % this.capacity
    this.positions[i * 3] = x
    this.positions[i * 3 + 1] = y
    this.positions[i * 3 + 2] = z
    this.velocities[i * 3] = vx
    this.velocities[i * 3 + 1] = vy
    this.velocities[i * 3 + 2] = vz
    this.lives[i] = life
    this.maxLives[i] = life
    this.sizes[i] = size
    this.colors[i * 3] = r
    this.colors[i * 3 + 1] = g
    this.colors[i * 3 + 2] = b
    this.gravities[i] = gravity
    this.lifeFrac[i] = 1
  }

  /** Advances every live particle; returns true when any particle is alive. */
  tick(dt: number): boolean {
    let any = false
    for (let i = 0; i < this.capacity; i++) {
      const life = this.lives[i] ?? 0
      if (life <= 0) continue
      const next = life - dt
      if (next <= 0) {
        this.lives[i] = 0
        this.sizes[i] = 0
        this.lifeFrac[i] = 0
        continue
      }
      any = true
      this.lives[i] = next
      this.velocities[i * 3 + 1] = (this.velocities[i * 3 + 1] ?? 0) - (this.gravities[i] ?? 0) * dt
      this.positions[i * 3] = (this.positions[i * 3] ?? 0) + (this.velocities[i * 3] ?? 0) * dt
      this.positions[i * 3 + 1] = (this.positions[i * 3 + 1] ?? 0) + (this.velocities[i * 3 + 1] ?? 0) * dt
      this.positions[i * 3 + 2] = (this.positions[i * 3 + 2] ?? 0) + (this.velocities[i * 3 + 2] ?? 0) * dt
      this.lifeFrac[i] = next / (this.maxLives[i] ?? 1)
    }
    this.aliveCount = any ? this.aliveCount : 0
    return any
  }

  /** Recounts live particles (used after bulk spawns and in tests). */
  recount(): number {
    let n = 0
    for (let i = 0; i < this.capacity; i++) {
      if ((this.lives[i] ?? 0) > 0) n++
    }
    this.aliveCount = n
    return n
  }
}

/**
 * Camera shake and hit-stop. Pure state: `tick` advances decay with an
 * injectable RNG so tests are deterministic; the game reads `offsetX/Y` and
 * `timeScale` each frame.
 */
export class CameraFX {
  /** 0 while a hit-stop is active, 1 otherwise; multiplies the sim dt. */
  timeScale = 1
  offsetX = 0
  offsetY = 0
  private shakeStrength = 0
  private shakeRemaining = 0
  private shakeDuration = 0
  private hitStopRemaining = 0

  shake(strength: number, duration: number): void {
    // Keep the stronger of the current and new shake.
    if (strength >= this.shakeStrength) {
      this.shakeStrength = strength
      this.shakeDuration = duration
      this.shakeRemaining = duration
    }
  }

  hitStop(duration: number): void {
    this.hitStopRemaining = Math.max(this.hitStopRemaining, duration)
  }

  tick(dt: number, rng: () => number = Math.random): void {
    // Decrement first: the frame that ends the hit-stop already runs at
    // full speed, so `timeScale` reads 0 exactly while frozen.
    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - dt)
      this.timeScale = this.hitStopRemaining > 0 ? 0 : 1
    } else {
      this.timeScale = 1
    }

    if (this.shakeRemaining > 0) {
      this.shakeRemaining = Math.max(0, this.shakeRemaining - dt)
      const t = this.shakeDuration > 0 ? this.shakeRemaining / this.shakeDuration : 0
      const envelope = this.shakeStrength * t
      this.offsetX = (rng() * 2 - 1) * envelope
      this.offsetY = (rng() * 2 - 1) * envelope
      if (this.shakeRemaining === 0) {
        this.shakeStrength = 0
        this.offsetX = 0
        this.offsetY = 0
      }
    } else {
      this.offsetX = 0
      this.offsetY = 0
    }
  }
}

/** Boss ground-slam ability: telegraph a zone, then strike it. */
export class GroundSlam {
  private cooldown: number
  private warnRemaining = 0
  private targetX = 0
  private targetZ = 0
  private state: 'cool' | 'warn' = 'cool'

  constructor(
    private readonly config: { interval: number; radius: number; damage: number; warn: number },
  ) {
    // Grace period before the first slam so the boss does not open with it.
    this.cooldown = config.interval
  }

  get phase(): 'cool' | 'warn' {
    return this.state
  }

  /**
   * Advances the ability. `vfx` is optional so headless chapters without the
   * engine still run the damage logic.
   */
  tick(
    dt: number,
    playerPos: THREE.Vector3,
    vfx: ChapterVfx | undefined,
    onHitPlayer: (damage: number) => void,
  ): void {
    if (this.state === 'cool') {
      this.cooldown -= dt
      if (this.cooldown > 0) return
      this.state = 'warn'
      this.warnRemaining = this.config.warn
      this.targetX = playerPos.x
      this.targetZ = playerPos.z
      vfx?.telegraph(playerPos, this.config.radius, this.config.warn)
      return
    }
    // Warn phase: the zone glows, then the strike lands.
    this.warnRemaining -= dt
    if (this.warnRemaining > 0) return
    this.state = 'cool'
    this.cooldown = this.config.interval
    vfx?.shockwave(playerPos, 0xff7744)
    vfx?.shake(0.5, 0.35)
    const inside =
      Math.hypot(playerPos.x - this.targetX, playerPos.z - this.targetZ) <= this.config.radius
    if (inside) onHitPlayer(this.config.damage)
  }
}

/** Uniform sink for one dissolving material (real shader uniforms in prod). */
export interface DissolveTarget {
  uniforms: { uProgress: { value: number } }
}

/** Drives the dissolve shader progress from 0 (solid) to 1 (gone). */
export class DissolveEffect {
  private progress = 0

  constructor(
    private readonly targets: DissolveTarget[],
    private readonly duration = 0.9,
  ) {}

  /** Advances the effect; returns true when it has finished. */
  tick(dt: number): boolean {
    this.progress = Math.min(1, this.progress + dt / this.duration)
    for (const target of this.targets) {
      target.uniforms.uProgress.value = this.progress
    }
    return this.progress >= 1
  }
}

/** Everything a chapter needs from the VFX engine. Implemented by CombatVfx. */
export interface ChapterVfx {
  /** Spark burst at a hit point. */
  hitSparks(at: THREE.Vector3): void
  /** Floating damage number above a hit point. */
  damageNumber(at: THREE.Vector3, amount: number): void
  /** Expanding ground ring (heavy attacks, slams). */
  shockwave(at: THREE.Vector3, color?: number): void
  /** Sword/staff swing arc in front of the player. */
  swingTrail(playerRoot: THREE.Object3D): void
  /** Fading light footprint while sprinting (engine-throttled). */
  runTrail(at: THREE.Vector3): void
  /** Particle vortex around the player after a dash. */
  dashVortex(at: THREE.Vector3): void
  /** Glowing floor zone that warns for `warnSeconds`, then strikes. */
  telegraph(at: THREE.Vector3, radius: number, warnSeconds: number): void
  shake(strength: number, duration: number): void
  hitStop(duration: number): void
  /** Plays the death dissolve on an enemy root, then removes it. */
  dissolve(root: THREE.Object3D): void
  /** The Void boss shifting to phase 2: burst, shockwave, shake, hit-stop. */
  voidPhaseBurst(at: THREE.Vector3): void
}

// Reused vectors: the engine never allocates per frame.
const _v = new THREE.Vector3()
const _fwd = new THREE.Vector3()

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aLife;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vLife;
  void main() {
    vColor = aColor;
    vLife = aLife;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (160.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`

const PARTICLE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vLife;
  void main() {
    vec2 centered = gl_PointCoord - 0.5;
    float d = length(centered);
    if (d > 0.5) discard;
    float alpha = smoothstep(0.5, 0.1, d) * vLife;
    gl_FragColor = vec4(vColor, alpha);
  }
`

/** Renders a ParticlePool as one THREE.Points draw call. */
class PooledPoints {
  readonly points: THREE.Points
  private readonly geometry: THREE.BufferGeometry
  private readonly lifeAttr: THREE.BufferAttribute

  constructor(private readonly pool: ParticlePool) {
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pool.positions, 3))
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(pool.colors, 3))
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(pool.sizes, 1))
    this.lifeAttr = new THREE.BufferAttribute(pool.lifeFrac, 1)
    this.geometry.setAttribute('aLife', this.lifeAttr)
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
    })
    this.points = new THREE.Points(this.geometry, material)
    this.points.frustumCulled = false
  }

  tick(dt: number): void {
    const any = this.pool.tick(dt)
    if (any) {
      for (const key of ['position', 'aColor', 'aSize', 'aLife'] as const) {
        this.geometry.getAttribute(key).needsUpdate = true
      }
    }
  }
}

interface PooledQuad {
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial
  age: number
  life: number
  active: boolean
}

interface PooledRing {
  mesh: THREE.Mesh
  material: THREE.MeshBasicMaterial
  age: number
  life: number
  maxRadius: number
  active: boolean
}

interface PooledTelegraph {
  group: THREE.Group
  disc: THREE.Mesh
  border: THREE.Mesh
  discMaterial: THREE.MeshBasicMaterial
  borderMaterial: THREE.MeshBasicMaterial
  age: number
  warn: number
  active: boolean
}

/** DOM sink for floating damage numbers (implemented by the UI layer). */
export interface DamageNumberSink {
  spawnDamageNumber(xPercent: number, yPercent: number, text: string): void
}

const MAX_DISSOLVES = 12

/**
 * The VFX engine: owns every pool, is added to the active chapter's scene as
 * one group, and implements the ChapterVfx surface the chapters call.
 */
export class CombatVfx implements ChapterVfx {
  readonly group = new THREE.Group()
  readonly cameraFx = new CameraFX()
  private readonly pool = new ParticlePool(320)
  private readonly points: PooledPoints
  private readonly quads: PooledQuad[] = []
  private readonly rings: PooledRing[] = []
  private readonly telegraphs: PooledTelegraph[] = []
  private readonly dissolves: { effect: DissolveEffect; root: THREE.Object3D }[] = []
  private runTrailCooldown = 0
  private quadCursor = 0
  private ringCursor = 0
  private telegraphCursor = 0

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly ui: DamageNumberSink,
  ) {
    this.points = new PooledPoints(this.pool)
    this.group.add(this.points.points)

    // Pooled billboard quads for swing/run trails.
    const quadGeometry = new THREE.PlaneGeometry(1, 1)
    for (let i = 0; i < 40; i++) {
      const material = new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
      const mesh = new THREE.Mesh(quadGeometry, material)
      mesh.visible = false
      this.group.add(mesh)
      this.quads.push({ mesh, material, age: 0, life: 0, active: false })
    }

    // Pooled shockwave rings.
    const ringGeometry = new THREE.RingGeometry(0.82, 1, 32)
    for (let i = 0; i < 8; i++) {
      const material = new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
      const mesh = new THREE.Mesh(ringGeometry, material)
      mesh.rotation.x = -Math.PI / 2
      mesh.visible = false
      this.group.add(mesh)
      this.rings.push({ mesh, material, age: 0, life: 0, maxRadius: 4, active: false })
    }

    // Pooled telegraph zones: a pulsing disc with a bright border.
    const discGeometry = new THREE.CircleGeometry(1, 24)
    const borderGeometry = new THREE.RingGeometry(0.9, 1, 24)
    for (let i = 0; i < 8; i++) {
      const discMaterial = new THREE.MeshBasicMaterial({
        color: 0xff5544,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
      const borderMaterial = new THREE.MeshBasicMaterial({
        color: 0xff8855,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
      const disc = new THREE.Mesh(discGeometry, discMaterial)
      const border = new THREE.Mesh(borderGeometry, borderMaterial)
      disc.rotation.x = -Math.PI / 2
      border.rotation.x = -Math.PI / 2
      const group = new THREE.Group()
      group.add(disc, border)
      group.visible = false
      this.group.add(group)
      this.telegraphs.push({
        group, disc, border, discMaterial, borderMaterial,
        age: 0, warn: 0, active: false,
      })
    }
  }

  hitSparks(at: THREE.Vector3): void {
    for (let n = 0; n < 14; n++) {
      const angle = Math.random() * Math.PI * 2
      const speed = 1.5 + Math.random() * 2.5
      this.pool.spawn(
        at.x,
        at.y + 0.9,
        at.z,
        Math.cos(angle) * speed,
        1.5 + Math.random() * 2.5,
        Math.sin(angle) * speed,
        0.35 + Math.random() * 0.25,
        0.32,
        1.0,
        0.8,
        0.35,
        7,
      )
    }
  }

  damageNumber(at: THREE.Vector3, amount: number): void {
    _v.copy(at)
    _v.y += 1.7
    _v.project(this.camera)
    if (_v.z > 1) return // behind the camera
    this.ui.spawnDamageNumber((_v.x * 0.5 + 0.5) * 100, (-_v.y * 0.5 + 0.5) * 100, String(Math.round(amount)))
  }

  shockwave(at: THREE.Vector3, color = 0xffd77a): void {
    const ring = this.rings[this.ringCursor]
    this.ringCursor = (this.ringCursor + 1) % this.rings.length
    if (!ring) return
    ring.active = true
    ring.age = 0
    ring.life = 0.5
    ring.maxRadius = 4.5
    ring.mesh.visible = true
    ring.mesh.position.set(at.x, at.y + 0.12, at.z)
    ring.mesh.scale.setScalar(0.4)
    ring.material.color.setHex(color)
    ring.material.opacity = 0.9
  }

  swingTrail(playerRoot: THREE.Object3D): void {
    _fwd.set(0, 0, 1).applyQuaternion(playerRoot.quaternion)
    const yaw = Math.atan2(_fwd.x, _fwd.z)
    const p = playerRoot.position
    for (let i = 0; i < 7; i++) {
      const t = i / 6
      const a = yaw + (t - 0.5) * 2.4
      this.spawnQuad(
        p.x + Math.sin(a) * 1.3,
        p.y + 1.1,
        p.z + Math.cos(a) * 1.3,
        0xffe9a0,
        0.95,
        0.5,
        0.14 + t * 0.12,
        a,
        0,
      )
    }
  }

  runTrail(at: THREE.Vector3): void {
    if (this.runTrailCooldown > 0) return
    this.runTrailCooldown = 0.09
    this.spawnQuad(at.x, at.y + 0.06, at.z, 0x9fd8ff, 0.7, 0.7, 0.45, 0, -Math.PI / 2)
  }

  dashVortex(at: THREE.Vector3): void {
    for (let n = 0; n < 26; n++) {
      const angle = Math.random() * Math.PI * 2
      const r = 0.8 + Math.random() * 0.7
      this.pool.spawn(
        at.x + Math.cos(angle) * r,
        at.y + 0.3 + Math.random() * 1.4,
        at.z + Math.sin(angle) * r,
        // Tangential velocity: the vortex spins around the player.
        -Math.sin(angle) * 5,
        0.6 + Math.random(),
        Math.cos(angle) * 5,
        0.45 + Math.random() * 0.2,
        0.3,
        0.62,
        0.45,
        1.0,
        0,
      )
    }
    this.shockwave(at, 0xb088ff)
  }

  telegraph(at: THREE.Vector3, radius: number, warnSeconds: number): void {
    const t = this.telegraphs[this.telegraphCursor]
    this.telegraphCursor = (this.telegraphCursor + 1) % this.telegraphs.length
    if (!t) return
    t.active = true
    t.age = 0
    t.warn = warnSeconds
    t.group.visible = true
    t.group.position.set(at.x, at.y + 0.08, at.z)
    t.group.scale.setScalar(radius)
  }

  shake(strength: number, duration: number): void {
    this.cameraFx.shake(strength, duration)
  }

  hitStop(duration: number): void {
    this.cameraFx.hitStop(duration)
  }

  dissolve(root: THREE.Object3D): void {
    const targets = patchDissolve(root)
    if (targets.length === 0) {
      root.removeFromParent()
      return
    }
    if (this.dissolves.length >= MAX_DISSOLVES) {
      // Pool cap: finish the oldest immediately instead of growing unbounded.
      const oldest = this.dissolves.shift()
      if (oldest) oldest.root.removeFromParent()
    }
    this.dissolves.push({ effect: new DissolveEffect(targets), root })
  }

  voidPhaseBurst(at: THREE.Vector3): void {
    for (let n = 0; n < 40; n++) {
      const angle = Math.random() * Math.PI * 2
      const speed = 2 + Math.random() * 4
      this.pool.spawn(
        at.x,
        at.y + 1.5,
        at.z,
        Math.cos(angle) * speed,
        1 + Math.random() * 3,
        Math.sin(angle) * speed,
        0.6 + Math.random() * 0.4,
        0.4,
        0.69,
        0.53,
        1.0,
        3,
      )
    }
    this.shockwave(at, 0xb088ff)
    this.shockwave(at, 0x6a4aff)
    this.shake(0.6, 0.5)
    this.hitStop(0.12)
  }

  /** Advances every effect. `dt` is the (hit-stop scaled) simulation dt. */
  tick(dt: number): void {
    this.runTrailCooldown = Math.max(0, this.runTrailCooldown - dt)
    this.points.tick(dt)

    for (const q of this.quads) {
      if (!q.active) continue
      q.age += dt
      if (q.age >= q.life) {
        q.active = false
        q.mesh.visible = false
        continue
      }
      q.material.opacity = 0.85 * (1 - q.age / q.life)
    }

    for (const r of this.rings) {
      if (!r.active) continue
      r.age += dt
      if (r.age >= r.life) {
        r.active = false
        r.mesh.visible = false
        continue
      }
      const t = r.age / r.life
      r.mesh.scale.setScalar(0.4 + t * r.maxRadius)
      r.material.opacity = 0.9 * (1 - t)
    }

    for (const t of this.telegraphs) {
      if (!t.active) continue
      t.age += dt
      if (t.age >= t.warn + 0.15) {
        t.active = false
        t.group.visible = false
        continue
      }
      if (t.age < t.warn) {
        // Pulsing warning glow that brightens as the strike approaches.
        const ramp = 0.5 + 0.5 * (t.age / t.warn)
        t.discMaterial.opacity = (0.16 + 0.14 * Math.sin(t.age * 18)) * ramp + 0.08
        t.borderMaterial.opacity = 0.5 + 0.4 * ramp
      } else {
        // Strike flash.
        t.discMaterial.opacity = 0.85
        t.borderMaterial.opacity = 1
      }
    }

    for (let i = this.dissolves.length - 1; i >= 0; i--) {
      const d = this.dissolves[i]
      if (!d) continue
      if (d.effect.tick(dt)) {
        d.root.removeFromParent()
        this.dissolves.splice(i, 1)
      }
    }
  }

  /** Deactivates everything (chapter change). */
  reset(): void {
    this.pool.tick(999)
    for (const q of this.quads) {
      q.active = false
      q.mesh.visible = false
    }
    for (const r of this.rings) {
      r.active = false
      r.mesh.visible = false
    }
    for (const t of this.telegraphs) {
      t.active = false
      t.group.visible = false
    }
    this.dissolves.length = 0
  }

  private spawnQuad(
    x: number,
    y: number,
    z: number,
    color: number,
    scaleX: number,
    scaleY: number,
    life: number,
    rotY: number,
    rotX: number,
  ): void {
    const q = this.quads[this.quadCursor]
    this.quadCursor = (this.quadCursor + 1) % this.quads.length
    if (!q) return
    q.active = true
    q.age = 0
    q.life = life
    q.mesh.visible = true
    q.mesh.position.set(x, y, z)
    q.mesh.scale.set(scaleX, scaleY, 1)
    q.mesh.rotation.set(rotX, rotY, 0)
    q.material.color.setHex(color)
    q.material.opacity = 0.85
  }
}

/**
 * Death dissolve: patches every material of the root with a noise-threshold
 * discard and a glowing edge, driven by a single uProgress uniform. Object
 * space is used for the noise so skinned meshes stay stable.
 */
function patchDissolve(root: THREE.Object3D): DissolveTarget[] {
  const targets: DissolveTarget[] = []
  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    const material = mesh.material as THREE.Material & {
      onBeforeCompile?: (shader: THREE.WebGLProgramParametersWithUniforms) => void
      needsUpdate?: boolean
    }
    if (!material || material.userData?.dissolvePatched) return
    material.userData = material.userData ?? {}
    material.userData.dissolvePatched = true
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = 'varying vec3 vDissolvePos;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vDissolvePos = position;')
      shader.fragmentShader = `
        varying vec3 vDissolvePos;
        uniform float uProgress;
        float dissolveHash(vec3 p) {
          return fract(sin(dot(floor(p * 8.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        }
      ` + shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        float dNoise = dissolveHash(vDissolvePos);
        if (dNoise < uProgress) discard;
        if (dNoise < uProgress + 0.1) gl_FragColor.rgb += vec3(0.55, 0.35, 1.0);
        #include <dithering_fragment>
        `,
      )
      shader.uniforms.uProgress = { value: 0 }
      targets.push(shader as unknown as DissolveTarget)
    }
    material.needsUpdate = true
  })
  return targets
}
