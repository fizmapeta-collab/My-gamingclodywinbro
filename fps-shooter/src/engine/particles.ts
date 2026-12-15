/**
 * Copied from the first game («Осколки Неба»), `src/world/vfx.ts`
 * @ main 768bd64, into fps-shooter/src/engine as part of the weapon
 * stage (spec art_08v4uNOl, этап «оружие»): the fixed-capacity
 * ParticlePool and its one-draw-call PooledPoints renderer, plus small
 * FPS-specific spawn helpers (muzzle flash, impact sparks).
 * origin: fizmapeta-collab/My-gamingclodywinbro src/world/vfx.ts (main@768bd64)
 */

import * as THREE from 'three'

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

/** Renders a ParticlePool as one THREE.Points draw call. */
export class PooledPoints {
  readonly points: THREE.Points
  private readonly geometry: THREE.BufferGeometry

  constructor(private readonly pool: ParticlePool) {
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(pool.positions, 3))
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(pool.colors, 3))
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(pool.sizes, 1))
    this.geometry.setAttribute('aLife', new THREE.BufferAttribute(pool.lifeFrac, 1))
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

/** Burst of hot muzzle gases drifting forward and up. */
export function spawnMuzzleFlash(
  pool: ParticlePool,
  at: THREE.Vector3,
  forward: THREE.Vector3,
  rng: () => number,
): void {
  for (let i = 0; i < 6; i += 1) {
    const jitter = (rng() - 0.5) * 0.6
    pool.spawn(
      at.x, at.y, at.z,
      forward.x * 2 + jitter, 0.5 + rng() * 0.5, forward.z * 2 + jitter,
      0.12 + rng() * 0.08,
      0.5 + rng() * 0.3,
      1.0, 0.75, 0.25,
    )
  }
}

/** Spark spray plus a little smoke at the surface the bullet hit. */
export function spawnImpact(
  pool: ParticlePool,
  at: THREE.Vector3,
  rng: () => number,
): void {
  for (let i = 0; i < 5; i += 1) {
    pool.spawn(
      at.x, at.y, at.z,
      (rng() - 0.5) * 1.6, 0.6 + rng() * 1.2, (rng() - 0.5) * 1.6,
      0.25 + rng() * 0.2,
      0.3 + rng() * 0.2,
      1.0, 0.55, 0.2,
      3.5,
    )
  }
  for (let i = 0; i < 3; i += 1) {
    pool.spawn(
      at.x, at.y, at.z,
      (rng() - 0.5) * 0.4, 0.3 + rng() * 0.3, (rng() - 0.5) * 0.4,
      0.5 + rng() * 0.3,
      0.7 + rng() * 0.4,
      0.45, 0.45, 0.45,
    )
  }
}
