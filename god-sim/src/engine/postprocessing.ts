/**
 * Copied from the first game («Осколки Неба»), `src/world/postprocessing.ts`
 * @ main 38c4fed, into god-sim/src/engine (spec art_Bq4aCv5s, §1). The only
 * change is the import of PerfProfile, which now lives in ./perfProfile
 * (in game one it is exported from ./vfx).
 * origin: fizmapeta-collab/My-gamingclodywinbro src/world/postprocessing.ts (main@38c4fed)
 */
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js'
import { DESKTOP_PERF, type PerfProfile } from './perfProfile'

/**
 * Post-processing: SSAO ambient occlusion, Unreal bloom, and a combined
 * vignette + color-grade pass. Tone mapping and sRGB conversion happen in
 * the final OutputPass, matching the ACESFilmic renderer setting.
 */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    vignette: { value: 0.55 },
    saturation: { value: 1.15 },
    tint: { value: new THREE.Color(0xffe8d0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float vignette;
    uniform float saturation;
    uniform vec3 tint;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);

      // Warm color grade: slight tint and a saturation lift.
      vec3 color = mix(vec3(dot(texel.rgb, vec3(0.299, 0.587, 0.114))), texel.rgb, saturation);
      color *= tint;

      // Smooth radial vignette.
      vec2 centered = vUv - 0.5;
      float d = smoothstep(0.35, 0.95, length(centered) * 1.6);
      color *= mix(1.0, 1.0 - vignette, d);

      gl_FragColor = vec4(color, texel.a);
    }
  `,
}

export interface SceneComposer {
  render(): void
  setSize(width: number, height: number): void
  dispose(): void
}

/** Builds the post-processing chain for one scene/camera pair. */
export function createSceneComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  profile: PerfProfile = DESKTOP_PERF,
): SceneComposer {
  const size = renderer.getSize(new THREE.Vector2())
  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))

  const flag = (name: string): boolean =>
    typeof window !== 'undefined' && window.location.search.includes(name)
  // QA flags (?nossao, ?nobloom) can additionally force a pass off.
  if (profile.ssao && !flag('nossao')) {
    // SSAO: contact shadows where geometry overlaps. Conservative settings —
    // this runs on mid-range phones (desktop profile only: the several full
    // scene pre-passes are the costliest part of the chain on tiled GPUs).
    const ssao = new SSAOPass(scene, camera, size.x, size.y)
    ssao.kernelRadius = 0.5
    ssao.minDistance = 0.005
    ssao.maxDistance = 0.12
    composer.addPass(ssao)
  }
  if (!flag('nobloom')) {
    const bloom = new UnrealBloomPass(
      size.clone().multiplyScalar(profile.bloomScale),
      0.35,
      0.6,
      0.92,
    )
    if (profile.bloomScale !== 1) {
      // Keep the bloom render targets at the scaled resolution through
      // composer resizes (EffectComposer calls setSize with full size).
      const origSetSize = bloom.setSize.bind(bloom)
      bloom.setSize = (w: number, h: number) => origSetSize(w * profile.bloomScale, h * profile.bloomScale)
    }
    composer.addPass(bloom)
  }
  if (!flag('nograde')) {
    composer.addPass(new ShaderPass(GradeShader))
  }

  composer.addPass(new OutputPass())
  composer.setSize(size.x, size.y)

  return {
    render: () => composer.render(),
    setSize: (w, h) => composer.setSize(w, h),
    dispose: () => composer.dispose(),
  }
}
