import * as THREE from 'three'

/**
 * Sky: a gradient dome (zenith → horizon, layered haze band at the horizon)
 * plus drifting cloud sprites rendered from a canvas-generated blob texture.
 * Fully procedural — the build stays self-sufficient.
 */

export class Sky {
  readonly group = new THREE.Group()
  private readonly clouds: THREE.Sprite[] = []

  constructor(radius = 160) {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          zenith: { value: new THREE.Color(0x3f7fc4) },
          horizon: { value: new THREE.Color(0xa8cbe8) },
          haze: { value: new THREE.Color(0xdce8f0) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDirection;
          void main() {
            vDirection = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 zenith;
          uniform vec3 horizon;
          uniform vec3 haze;
          varying vec3 vDirection;
          void main() {
            float h = clamp(vDirection.y, 0.0, 1.0);
            vec3 color = mix(horizon, zenith, pow(h, 0.65));
            // Layered fog band hugging the horizon.
            float band = smoothstep(0.18, 0.0, abs(vDirection.y - 0.03));
            color = mix(color, haze, band * 0.7);
            gl_FragColor = vec4(color, 1.0);
          }
        `,
      }),
    )
    this.group.add(dome)

    const cloudTexture = makeCloudTexture()
    for (let i = 0; i < 14; i++) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: cloudTexture,
          transparent: true,
          opacity: 0.55 + Math.random() * 0.3,
          depthWrite: false,
          fog: false,
        }),
      )
      const angle = Math.random() * Math.PI * 2
      const dist = radius * (0.55 + Math.random() * 0.3)
      sprite.position.set(Math.cos(angle) * dist, 18 + Math.random() * 40, Math.sin(angle) * dist)
      const s = 30 + Math.random() * 45
      sprite.scale.set(s, s * 0.45, 1)
      this.clouds.push(sprite)
      this.group.add(sprite)
    }
  }

  tick(dt: number): void {
    // Slow drift; the dome itself is static.
    for (const cloud of this.clouds) {
      cloud.position.x += dt * 0.6
      if (cloud.position.x > 170) cloud.position.x = -170
    }
  }
}

/** Soft radial blob texture for clouds — painted into a DataTexture so it
 * works headlessly (tests) and in the browser alike. */
function makeCloudTexture(): THREE.Texture {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - size / 2) / (size / 2)
      const dy = (y - size / 2) / (size / 2)
      // A lumpy blob: radial falloff plus gentle lobes.
      const angle = Math.atan2(dy, dx)
      const lobes = 0.82 + 0.18 * Math.abs(Math.sin(angle * 3))
      const d = Math.hypot(dx, dy) / lobes
      const alpha = Math.max(0, Math.min(1, 1 - d)) ** 1.6
      const at = (y * size + x) * 4
      data[at] = 255
      data[at + 1] = 255
      data[at + 2] = 255
      data[at + 3] = Math.round(alpha * 255)
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}
