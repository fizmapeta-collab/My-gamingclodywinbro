/**
 * Шейдерная вода (планка графики (б)): волны в вершинном шейдере,
 * цвет по глубине (мель светлая бирюзовая, глубина тёмная), пена у
 * берега и утренний/закатный блеск. Глубина читается из data-текстуры
 * высот террейна (128×128, обновляется после кистей).
 */
import * as THREE from 'three'

const WATER_VERT = /* glsl */ `
varying vec2 vXZ;
varying float vWave;
uniform float uTime;
uniform float uSeaLevel;

void main() {
  vec3 pos = position;
  vXZ = pos.xz;
  float t = uTime;
  // Two crossing wave trains, gentle amplitudes for the god-view scale.
  float wave = sin(pos.x * 0.25 + t * 1.3) * 0.12 + sin(pos.z * 0.2 - t * 1.1) * 0.1;
  wave += sin((pos.x + pos.z) * 0.12 + t * 0.7) * 0.08;
  vWave = wave;
  vec3 transformed = vec3(pos.x, pos.y + wave, pos.z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
}
`

const WATER_FRAG = /* glsl */ `
varying vec2 vXZ;
varying float vWave;
uniform sampler2D uHeightMap;
uniform float uTerrainSpan;
uniform float uSeaLevel;
uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform vec3 uSunGlow;
uniform float uTime;

float depthAt(vec2 worldXZ) {
  // Terrain heights grid → 0..1 texture space.
  vec2 uv = (worldXZ + uTerrainSpan * 0.5) / uTerrainSpan;
  float h = texture2D(uHeightMap, clamp(uv, 0.0, 1.0)).r * uTerrainSpan - uTerrainSpan * 0.5;
  return uSeaLevel - h;
}

void main() {
  float depth = depthAt(vXZ);
  float deep = smoothstep(0.2, 4.0, depth);
  vec3 color = mix(uShallowColor, uDeepColor, deep);
  // Shore foam: banded by depth with an animated ripple edge.
  float foamEdge = 0.45 + 0.12 * sin(vXZ.x * 2.0 + uTime * 1.7) * sin(vXZ.y * 2.3 - uTime * 1.3);
  float foam = smoothstep(foamEdge, 0.0, depth) * 0.85;
  color = mix(color, vec3(0.96, 0.99, 1.0), foam);
  // Wave crests catch the sun a little.
  color += uSunGlow * max(0.0, vWave) * 0.6;
  float alpha = 0.82 + foam * 0.15;
  gl_FragColor = vec4(color, alpha);
}
`

export interface WaterSurface {
  mesh: THREE.Mesh
  /** Advances waves and foam. */
  update(elapsed: number): void
  setDaylight(sunColor: THREE.Color, daylight: number): void
  /** Uploads refreshed terrain heights (after brushes / world load). */
  setHeights(heights: Float32Array, size: number): void
  dispose(): void
}

const GRID = 128

/** Builds the animated water plane spanning `span` world units. */
export function createWater(span: number, seaLevel: number): WaterSurface {
  const heightTexture = new THREE.DataTexture(new Float32Array(GRID * GRID), GRID, GRID, THREE.RedFormat, THREE.FloatType)
  heightTexture.minFilter = THREE.LinearFilter
  heightTexture.magFilter = THREE.LinearFilter
  heightTexture.needsUpdate = true

  const material = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uSeaLevel: { value: seaLevel },
      uTerrainSpan: { value: span },
      uHeightMap: { value: heightTexture },
      uShallowColor: { value: new THREE.Color(0x3fc0c8) },
      uDeepColor: { value: new THREE.Color(0x0c2e5c) },
      uSunGlow: { value: new THREE.Color(0xffd9a0) },
    },
    transparent: true,
    depthWrite: false,
  })

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(span * 2.2, span * 2.2, 64, 64), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = seaLevel
  mesh.renderOrder = 1

  return {
    mesh,
    update(elapsed: number): void {
      material.uniforms['uTime']!.value = elapsed
    },
    setDaylight(sunColor: THREE.Color, daylight: number): void {
      ;(material.uniforms['uShallowColor']!.value as THREE.Color).copy(sunColor).lerp(new THREE.Color(0x3fc0c8), 0.7)
      ;(material.uniforms['uSunGlow']!.value as THREE.Color).copy(sunColor).multiplyScalar(daylight)
      ;(material.uniforms['uDeepColor']!.value as THREE.Color).setHex(0x0c2e5c).lerp(new THREE.Color(0x060d1f), 1 - daylight)
    },
    setHeights(heights: Float32Array, size: number): void {
      const data = (heightTexture.image as unknown as { data: Float32Array }).data
      const maxH = span
      for (let z = 0; z < GRID; z += 1) {
        for (let x = 0; x < GRID; x += 1) {
          const sx = Math.min(size - 1, Math.floor((x / GRID) * size))
          const sz = Math.min(size - 1, Math.floor((z / GRID) * size))
          data[z * GRID + x] = Math.max(0, (heights[sz * size + sx] ?? 0) / maxH)
        }
      }
      heightTexture.needsUpdate = true
    },
    dispose(): void {
      mesh.geometry.dispose()
      material.dispose()
      heightTexture.dispose()
    },
  }
}

/** Convenience: initialise from a terrain state (size × size heights). */
export function waterFromTerrain(
  span: number,
  seaLevel: number,
  heights: Float32Array,
  size: number,
): WaterSurface {
  const water = createWater(span, seaLevel)
  water.setHeights(heights, size)
  return water
}
