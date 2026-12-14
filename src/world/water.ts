import * as THREE from 'three'

/**
 * Water: a large plane around the floating island with animated specular
 * glints. Waves are layered sine fields in the shader; highlights come from
 * a fake sun direction — cheap enough for mobile GPUs.
 */
export class WaterSurface {
  readonly mesh: THREE.Mesh
  private readonly material: THREE.ShaderMaterial
  private readonly timeUniform: { value: number } = { value: 0 }

  constructor(size = 400, sunDirection = new THREE.Vector3(0.4, 0.8, 0.3)) {
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      fog: false,
      uniforms: {
        uTime: this.timeUniform,
        uDeep: { value: new THREE.Color(0x2a6d9e) },
        uShallow: { value: new THREE.Color(0x7fc4e0) },
        uSun: { value: sunDirection.clone().normalize() },
        uSky: { value: new THREE.Color(0xa8cbe8) },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vec3 pos = position;
          // Two crossing wave trains displace the surface gently.
          float w1 = sin(pos.x * 0.35 + uTime * 1.1);
          float w2 = sin(pos.y * 0.28 - uTime * 0.8);
          pos.z += (w1 + w2) * 0.25;
          // Analytic-ish normal from the same waves.
          float dx = cos(pos.x * 0.35 + uTime * 1.1) * 0.35 * 0.25;
          float dy = cos(pos.y * 0.28 - uTime * 0.8) * 0.28 * 0.25;
          vNormal = normalize(vec3(-dx, -dy, 1.0));
          vec4 world = modelMatrix * vec4(pos, 1.0);
          vWorldPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uSun;
        uniform vec3 uSky;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 normal = normalize(vNormal);
          // Glint: specular from the fake sun plus sparkle noise over time.
          vec3 halfDir = normalize(uSun + viewDir);
          float spec = pow(max(dot(normal, halfDir), 0.0), 90.0);
          float sparkle = sin(vWorldPos.x * 7.0 + uTime * 2.2) * sin(vWorldPos.z * 6.3 - uTime * 1.7);
          spec *= smoothstep(0.55, 1.0, sparkle * 0.5 + 0.6);
          float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.0);
          vec3 color = mix(uDeep, uShallow, fresnel * 0.7);
          color = mix(color, uSky, fresnel * 0.5);
          color += vec3(1.0, 0.95, 0.8) * spec * 1.4;
          gl_FragColor = vec4(color, 0.88);
        }
      `,
    })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 48, 48), this.material)
    this.mesh.rotation.x = -Math.PI / 2
    this.mesh.position.y = -14
  }

  tick(dt: number): void {
    this.timeUniform.value += dt
  }
}
