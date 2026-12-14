import * as THREE from 'three'

/**
 * GPU particle systems built on THREE.Points: ambient dust, glowing
 * fireflies that bob over the grass, and short spark bursts on hits.
 * Motion is computed in the vertex shader where possible (drift, bob).
 */

const POINT_VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute vec3 aDrift;
  uniform float uTime;
  uniform float uSize;
  varying float vTwinkle;
  void main() {
    vec3 pos = position + aDrift * uTime;
    // Wrap drift into a soft band around the origin height.
    pos.y = mod(pos.y + aDrift.y * uTime, 14.0);
    pos.x = mod(pos.x + aDrift.x * uTime + 40.0, 80.0) - 40.0;
    pos.z = mod(pos.z + aDrift.z * uTime + 40.0, 80.0) - 40.0;
    vTwinkle = 0.55 + 0.45 * sin(uTime * 2.4 + aPhase * 6.283);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = uSize * (60.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`

const POINT_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vTwinkle;
  void main() {
    vec2 centered = gl_PointCoord - 0.5;
    float d = length(centered);
    if (d > 0.5) discard;
    float alpha = smoothstep(0.5, 0.05, d) * uOpacity * vTwinkle;
    gl_FragColor = vec4(uColor, alpha);
  }
`

interface ParticleLayerOptions {
  count: number
  color: number
  size: number
  opacity: number
  drift: number
  yRange?: [number, number]
}

class ParticleLayer {
  readonly points: THREE.Points
  private readonly material: THREE.ShaderMaterial
  private readonly timeUniform: { value: number } = { value: 0 }

  constructor(opts: ParticleLayerOptions) {
    const positions = new Float32Array(opts.count * 3)
    const drift = new Float32Array(opts.count * 3)
    const phase = new Float32Array(opts.count)
    const [yMin, yMax] = opts.yRange ?? [0, 14]
    for (let i = 0; i < opts.count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 80
      positions[i * 3 + 1] = yMin + Math.random() * (yMax - yMin)
      positions[i * 3 + 2] = (Math.random() - 0.5) * 80
      const dir = opts.drift
      drift[i * 3] = (Math.random() - 0.5) * dir
      drift[i * 3 + 1] = 0.1 + Math.random() * dir
      drift[i * 3 + 2] = (Math.random() - 0.5) * dir
      phase[i] = Math.random()
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aDrift', new THREE.BufferAttribute(drift, 3))
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: this.timeUniform,
        uSize: { value: opts.size },
        uColor: { value: new THREE.Color(opts.color) },
        uOpacity: { value: opts.opacity },
      },
      vertexShader: POINT_VERTEX,
      fragmentShader: POINT_FRAGMENT,
    })
    this.points = new THREE.Points(geometry, this.material)
    this.points.frustumCulled = false
  }

  tick(dt: number): void {
    this.timeUniform.value += dt
  }
}

/** Ambient particle ensemble: dust, fireflies and occasional sparks. */
export class AmbientParticles {
  readonly group = new THREE.Group()
  private readonly layers: ParticleLayer[] = []

  constructor(dustCount = 260, fireflyCount = 60) {
    this.layers.push(
      new ParticleLayer({
        count: dustCount,
        color: 0xfff2cc,
        size: 2.2,
        opacity: 0.35,
        drift: 0.4,
        yRange: [0, 14],
      }),
      new ParticleLayer({
        count: fireflyCount,
        color: 0xaaff88,
        size: 4.0,
        opacity: 0.85,
        drift: 0.25,
        yRange: [0.2, 3],
      }),
    )
    for (const layer of this.layers) this.group.add(layer.points)
  }

  tick(dt: number): void {
    for (const layer of this.layers) layer.tick(dt)
  }
}

const MAX_SPARKS = 240

/** Pooled spark bursts: `burst(pos)` emits a short radial explosion. */
export class SparkBursts {
  readonly points: THREE.Points
  private readonly velocities: Float32Array
  private readonly lives: Float32Array
  private cursor = 0
  private readonly material: THREE.PointsMaterial

  constructor() {
    this.velocities = new Float32Array(MAX_SPARKS * 3)
    this.lives = new Float32Array(MAX_SPARKS)
    const positions = new Float32Array(MAX_SPARKS * 3)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.material = new THREE.PointsMaterial({
      color: 0xffcc66,
      size: 0.22,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    this.points = new THREE.Points(geometry, this.material)
    this.points.frustumCulled = false
  }

  burst(at: THREE.Vector3, count = 18): void {
    const positions = this.points.geometry.getAttribute('position') as THREE.BufferAttribute
    for (let n = 0; n < count; n++) {
      const i = this.cursor
      this.cursor = (this.cursor + 1) % MAX_SPARKS
      positions.setXYZ(i, at.x, at.y + 0.8, at.z)
      const angle = Math.random() * Math.PI * 2
      const up = 1.5 + Math.random() * 3
      this.velocities[i * 3] = Math.cos(angle) * 2.5
      this.velocities[i * 3 + 1] = up
      this.velocities[i * 3 + 2] = Math.sin(angle) * 2.5
      this.lives[i] = 0.5 + Math.random() * 0.3
    }
    positions.needsUpdate = true
  }

  tick(dt: number): void {
    const positions = this.points.geometry.getAttribute('position') as THREE.BufferAttribute
    let anyAlive = false
    for (let i = 0; i < MAX_SPARKS; i++) {
      if ((this.lives[i] ?? 0) <= 0) continue
      anyAlive = true
      this.lives[i] = (this.lives[i] ?? 0) - dt
      const vx = this.velocities[i * 3] ?? 0
      const vy = this.velocities[i * 3 + 1] ?? 0
      const vz = this.velocities[i * 3 + 2] ?? 0
      positions.setXYZ(
        i,
        positions.getX(i) + vx * dt,
        Math.max(0, positions.getY(i) + vy * dt),
        positions.getZ(i) + vz * dt,
      )
      this.velocities[i * 3 + 1] = vy - 6 * dt
    }
    if (anyAlive) positions.needsUpdate = true
    this.material.opacity = Math.max(0, this.material.opacity - dt * 0.4)
    if (!anyAlive && this.material.opacity < 0.9) this.material.opacity = 0.9
  }
}
