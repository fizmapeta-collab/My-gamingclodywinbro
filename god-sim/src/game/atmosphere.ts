/**
 * Атмосфера (планка графики (в)): небесный купол с рассветной/закатной
 * палитрой, дрейфующие облака и пул частиц — пыльца днём, светлячки
 * ночью, дождь в непогоду, искры молнии и золотое восходящее свечение
 * благословения. Всё из одного пула движка, без аллокаций в кадре.
 */
import * as THREE from 'three'

// ── Sky dome ───────────────────────────────────────────────────────────────

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 viewPos = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewPos;
}
`

const SKY_FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunGlow;

void main() {
  float h = max(0.0, vDir.y);
  vec3 color = mix(uHorizon, uZenith, pow(h, 0.55));
  // Sun disc + halo.
  float sunAmount = max(0.0, dot(normalize(vDir), normalize(uSunDir)));
  float disc = smoothstep(0.9985, 0.9995, sunAmount);
  float halo = pow(sunAmount, 90.0) * 0.5 + pow(sunAmount, 8.0) * 0.18;
  color += uSunColor * (halo * uSunGlow);
  color = mix(color, vec3(1.0, 0.98, 0.9), disc * uSunGlow);
  gl_FragColor = vec4(color, 1.0);
}
`

export interface SkyDome {
  mesh: THREE.Mesh
  /** Palette from the day cycle light state. */
  setPalette(zenith: THREE.Color, horizon: THREE.Color, sunDir: THREE.Vector3, sunColor: THREE.Color, glow: number): void
}

/** Gradient sky dome (BackSide sphere, follows the camera). */
export function createSkyDome(radius = 300): SkyDome {
  const material = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      uZenith: { value: new THREE.Color(0x2a5caa) },
      uHorizon: { value: new THREE.Color(0xffc795) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(0xfff0d0) },
      uSunGlow: { value: 1 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16), material)
  mesh.renderOrder = -10
  return {
    mesh,
    setPalette(zenith, horizon, sunDir, sunColor, glow): void {
      ;(material.uniforms['uZenith']!.value as THREE.Color).copy(zenith)
      ;(material.uniforms['uHorizon']!.value as THREE.Color).copy(horizon)
      ;(material.uniforms['uSunDir']!.value as THREE.Vector3).copy(sunDir).normalize()
      ;(material.uniforms['uSunColor']!.value as THREE.Color).copy(sunColor)
      material.uniforms['uSunGlow']!.value = glow
    },
  }
}

// ── Clouds ─────────────────────────────────────────────────────────────────

export interface CloudLayer {
  group: THREE.Group
  update(dt: number): void
  setDaylight(daylight: number, storm: boolean): void
}

/** Soft drifting cloud billboards above the island (canvas-drawn puffs). */
export function createClouds(radius: number): CloudLayer {
  const texture = makeCloudTexture()
  const group = new THREE.Group()
  const sprites: THREE.Sprite[] = []
  for (let i = 0; i < 14; i += 1) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, fog: false }),
    )
    const angle = (i / 14) * Math.PI * 2
    const dist = radius * (0.4 + ((i * 37) % 100) / 200)
    sprite.position.set(Math.cos(angle) * dist, 26 + ((i * 13) % 12), Math.sin(angle) * dist)
    sprite.scale.set(14 + ((i * 7) % 10), 6 + ((i * 5) % 5), 1)
    sprite.userData['speed'] = 0.25 + ((i * 11) % 10) / 40
    sprites.push(sprite)
    group.add(sprite)
  }
  return {
    group,
    update(dt: number): void {
      for (const sprite of sprites) sprite.position.x += (sprite.userData['speed'] as number) * dt
    },
    setDaylight(daylight: number, storm: boolean): void {
      for (const sprite of sprites) {
        const mat = sprite.material as THREE.SpriteMaterial
        mat.opacity = (storm ? 0.95 : 0.7) * (0.25 + 0.75 * daylight) + (storm ? 0.25 : 0)
        mat.color.setHex(storm ? 0x555c6e : 0xffffff).multiplyScalar(0.35 + 0.65 * daylight)
      }
    },
  }
}

function makeCloudTexture(): THREE.Texture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    for (let i = 0; i < 7; i += 1) {
      const cx = size * (0.25 + Math.random() * 0.5)
      const cy = size * (0.35 + Math.random() * 0.3)
      const r = size * (0.12 + Math.random() * 0.12)
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
      grad.addColorStop(0, 'rgba(255,255,255,0.5)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, size, size)
    }
  }
  return new THREE.CanvasTexture(canvas)
}


// ── Particle pool ──────────────────────────────────────────────────────────

export type ParticleKind = 'pollen' | 'fireflies' | 'rain' | 'sparks' | 'blessing' | 'smoke'

/** Soft round glow for Points particles — without a map, Points render as squares. */
export function makeGlowTexture(): THREE.Texture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.35, 'rgba(255,255,255,0.8)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

interface PoolSpec {
  capacity: number
  color: number
  size: number
  gravity: number
  drift: number
  rise: number
  additive: boolean
}

/** Per-kind behaviour; all particles share the pool buffer. */
const SPECS: Record<ParticleKind, PoolSpec> = {
  pollen: { capacity: 120, color: 0xfff3b0, size: 0.09, gravity: 0, drift: 0.25, rise: 0.05, additive: false },
  fireflies: { capacity: 90, color: 0xd8ff8a, size: 0.14, gravity: 0, drift: 0.4, rise: 0.08, additive: true },
  rain: { capacity: 500, color: 0xaac8e8, size: 0.06, gravity: -14, drift: 0.1, rise: 0, additive: false },
  sparks: { capacity: 80, color: 0xfff4c0, size: 0.16, gravity: -9, drift: 0.5, rise: 0.4, additive: true },
  blessing: { capacity: 120, color: 0xffe08a, size: 0.13, gravity: 0, drift: 0.3, rise: 1.4, additive: true },
  smoke: { capacity: 60, color: 0x9a9aa2, size: 0.35, gravity: 0, drift: 0.2, rise: 0.9, additive: false },
}

interface Slot {
  life: number
  ttl: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
}

/**
 * One pooled emitter: fixed buffers per kind, recycled slots — nothing is
 * allocated after construction (spec §2 pooling contract).
 */
export class ParticlePool {
  readonly group = new THREE.Group()
  private readonly systems = new Map<ParticleKind, { points: THREE.Points; slots: Slot[]; geo: THREE.BufferGeometry }>()
  private readonly alive = new Map<ParticleKind, number>()

  constructor(private readonly heightAt: (x: number, z: number) => number) {
    for (const [kind, spec] of Object.entries(SPECS) as [ParticleKind, PoolSpec][]) {
      const slots: Slot[] = new Array(spec.capacity)
      const positions = new Float32Array(spec.capacity * 3)
      for (let i = 0; i < spec.capacity; i += 1) {
        slots[i] = { life: -1, ttl: 0, x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0 }
        positions[i * 3 + 1] = -100
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const points = new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: spec.color,
          size: spec.size,
          map: makeGlowTexture(),
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          blending: spec.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        }),
      )
      points.frustumCulled = false
      this.systems.set(kind, { points, slots, geo })
      this.alive.set(kind, 0)
      this.group.add(points)
    }
  }

  /** Spawns `count` particles of a kind around a point. */
  emit(kind: ParticleKind, x: number, y: number, z: number, count: number, spread = 0.6, ttl = 2.5): void {
    const system = this.systems.get(kind)
    const spec = SPECS[kind]
    if (!system) return
    let spawned = 0
    for (const slot of system.slots) {
      if (spawned >= count) break
      if (slot.life >= 0) continue
      slot.life = 0
      slot.ttl = ttl * (0.7 + Math.random() * 0.6)
      slot.x = x + (Math.random() - 0.5) * spread * 2
      slot.y = y + (Math.random() - 0.5) * spread
      slot.z = z + (Math.random() - 0.5) * spread * 2
      slot.vx = (Math.random() - 0.5) * spec.drift
      slot.vy = spec.rise + Math.random() * spec.drift
      slot.vz = (Math.random() - 0.5) * spec.drift
      spawned += 1
    }
  }

  /**
   * Ambient systems: pollen in daylight, fireflies at night. `active`
   * kinds keep a steady population around the island centre.
   */
  maintainAmbient(kind: ParticleKind, centre: { x: number; z: number }, radius: number, target: number, dt: number): void {
    const alive = this.alive.get(kind) ?? 0
    if (alive < target && Math.random() < dt * 12) {
      const angle = Math.random() * Math.PI * 2
      const dist = Math.sqrt(Math.random()) * radius
      this.emit(kind, centre.x + Math.cos(angle) * dist, this.heightAt(centre.x, centre.z) + 0.5 + Math.random(), centre.z + Math.sin(angle) * dist, 1, 0.3, 6)
    }
  }

  /** Advances every particle; dead slots recycle. */
  update(dt: number): void {
    for (const [kind, system] of this.systems) {
      const spec = SPECS[kind]
      const positions = system.geo.attributes['position'] as THREE.BufferAttribute
      const arr = positions.array as Float32Array
      let count = 0
      for (let i = 0; i < system.slots.length; i += 1) {
        const slot = system.slots[i]
        if (!slot) continue
        if (slot.life < 0) continue
        slot.life += dt
        if (slot.life >= slot.ttl) {
          slot.life = -1
          arr[i * 3 + 1] = -100
          continue
        }
        count += 1
        slot.vy += spec.gravity * dt
        slot.x += slot.vx * dt
        slot.y += slot.vy * dt
        slot.z += slot.vz * dt
        arr[i * 3] = slot.x
        arr[i * 3 + 1] = slot.y
        arr[i * 3 + 2] = slot.z
      }
      this.alive.set(kind, count)
      positions.needsUpdate = true
    }
  }

  /** Rain system toggles wholesale (weather). */
  setRain(on: boolean): void {
    const system = this.systems.get('rain')
    if (system) system.points.visible = on
  }
}
