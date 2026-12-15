/**
 * Живой костёр (правка владельца 15.12: «костёр — не примитив»): KayKit
 * Caveman модель (камни + брёвна, CC0) + шейдерное пламя на скрещенных
 * плоскостях, искры, дым из пула частиц и мерцающий тёплый свет.
 * Один такой костёр горит в центре поселения; пожары деревьев используют
 * упрощённую версию (только пламя).
 */
import * as THREE from 'three'
import { makeGlowTexture } from './atmosphere'
import type { LoadedModel } from './assetRegistry'

/** Fire shader: layered fbm-ish noise scrolling up, white-hot core. */
const FIRE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const FIRE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uStrength;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  vec2 uv = vUv;
  float t = uTime;
  // Rising, wobbling flame shape.
  float wobble = noise(vec2(uv.x * 3.0, t * 2.0)) * 0.15;
  float shape = smoothstep(0.0, 0.35, uv.x + wobble * (1.0 - uv.y)) *
                smoothstep(1.0, 0.65, uv.x - wobble * (1.0 - uv.y)) *
                smoothstep(0.0, 0.15, uv.y);
  float flicker = noise(vec2(uv.x * 4.0, uv.y * 3.0 - t * 6.0));
  float body = shape * (0.6 + 0.4 * flicker);
  // Color ramp: white core → yellow → orange → deep red edge.
  vec3 color = mix(vec3(0.55, 0.08, 0.01), vec3(1.0, 0.45, 0.05), smoothstep(0.0, 0.45, body));
  color = mix(color, vec3(1.0, 0.9, 0.55), smoothstep(0.55, 0.9, body));
  float alpha = smoothstep(0.1, 0.4, body) * uStrength;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(color * (1.2 + body), alpha);
}
`

export interface Campfire {
  group: THREE.Group
  /** Advances flames, embers, smoke and the light flicker. */
  update(dt: number, elapsed: number): void
  /** Douses/re-lights the flames (rain god power). */
  setLit(lit: boolean): void
  readonly light: THREE.PointLight
}

/** Builds one campfire; `logs` optional (a second Caveman GLB). */
export function createCampfire(base: LoadedModel, logs: LoadedModel | null): Campfire {
  const group = new THREE.Group()
  const baseClone = base.scene.clone(true)
  baseClone.traverse((n) => {
    const mesh = n as THREE.Mesh
    if (mesh.isMesh) {
      mesh.castShadow = true
      mesh.receiveShadow = true
    }
  })
  group.add(baseClone)
  if (logs) {
    const logsClone = logs.scene.clone(true)
    group.add(logsClone)
  }

  // Two crossed flame planes, additive, double-sided.
  const flameMaterial = new THREE.ShaderMaterial({
    vertexShader: FIRE_VERT,
    fragmentShader: FIRE_FRAG,
    uniforms: { uTime: { value: 0 }, uStrength: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  const flames: THREE.Mesh[] = []
  for (let i = 0; i < 2; i += 1) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.5), flameMaterial)
    plane.rotation.y = (i * Math.PI) / 2
    plane.position.y = 0.75
    flames.push(plane)
    group.add(plane)
  }

  // Warm flickering light above the logs.
  const light = new THREE.PointLight(0xff9a3c, 2.2, 14, 1.6)
  light.position.set(0, 1.2, 0)
  group.add(light)

  // Embers: a small looping Points cloud above the fire.
  const EMBERS = 24
  const emberPositions = new Float32Array(EMBERS * 3)
  const emberPhases = new Float32Array(EMBERS)
  for (let i = 0; i < EMBERS; i += 1) emberPhases[i] = Math.random() * Math.PI * 2
  const emberGeo = new THREE.BufferGeometry()
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3))
  const embers = new THREE.Points(
    emberGeo,
    new THREE.PointsMaterial({
      color: 0xffb050,
      size: 0.08,
      map: makeGlowTexture(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  group.add(embers)

  // Smoke: a few soft sprites drifting up (pooled, always the same 6).
  const smokeTexture = makeSmokeTexture()
  const smokeSprites: THREE.Sprite[] = []
  for (let i = 0; i < 6; i += 1) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: smokeTexture, color: 0x888888, transparent: true, opacity: 0.25, depthWrite: false }),
    )
    sprite.userData['phase'] = i / 6
    smokeSprites.push(sprite)
    group.add(sprite)
  }

  let lit = true
  return {
    group,
    light,
    setLit(on: boolean): void {
      lit = on
      flameMaterial.uniforms['uStrength']!.value = on ? 1 : 0
      light.intensity = on ? 2.2 : 0
    },
    update(dt: number, elapsed: number): void {
      if (!lit) return
      flameMaterial.uniforms['uTime']!.value = elapsed
      // Light flicker: fast noise-driven surge around a warm mean.
      light.intensity = 2.0 + Math.sin(elapsed * 11.3) * 0.35 + Math.sin(elapsed * 23.7) * 0.2
      // Embers rise and loop.
      for (let i = 0; i < EMBERS; i += 1) {
        const phase = ((emberPhases[i] ?? 0) + elapsed * (0.5 + (i % 5) * 0.1)) % 1
        emberPositions[i * 3] = Math.sin(elapsed * 2.2 + (emberPhases[i] ?? 0) * 7) * 0.25 * phase
        emberPositions[i * 3 + 1] = 0.9 + phase * 1.6
        emberPositions[i * 3 + 2] = Math.cos(elapsed * 1.9 + (emberPhases[i] ?? 0) * 5) * 0.25 * phase
      }
      emberGeo.attributes['position']!.needsUpdate = true
      // Smoke puffs: rise, expand, fade, restart.
      for (const sprite of smokeSprites) {
        const stored = sprite.userData['phase'] as number
        const phase = ((stored ?? 0) + dt * 0.14) % 1
        sprite.userData['phase'] = phase
        sprite.position.set(Math.sin(phase * 9) * 0.3, 1.2 + phase * 2.4, 0)
        sprite.scale.setScalar(0.4 + phase * 1.3)
        ;(sprite.material as THREE.SpriteMaterial).opacity = 0.28 * (1 - phase) * (lit ? 1 : 0)
      }
    },
  }
}

/** Soft radial blob for smoke sprites (in-house, no asset). */
function makeSmokeTexture(): THREE.Texture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}
