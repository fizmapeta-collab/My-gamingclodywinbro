/**
 * Многослойный сплат-маппинг террейна (правка владельца 15.12, планка
 * графики (б)): трава / скала / песок / снег, слои выбираются по высоте
 * и крутизне склона прямо в шейдере toon-материала — без второй
 * геометрии. Текстуры — сгенерированные тайлы из assets/generated.
 */
import * as THREE from 'three'

export interface SplatUniforms {
  [key: string]: { value: unknown }
}

/** Height thresholds (world units): sand below LOW, snow above HIGH. */
export interface SplatBands {
  sandTop: number
  grassTop: number
  snowBottom: number
  /** Slope (0..1 = flat) below which rock takes over. */
  rockSlope: number
}

export const DEFAULT_BANDS: SplatBands = {
  sandTop: 0.35,
  grassTop: 6.5,
  snowBottom: 9.5,
  rockSlope: 0.62,
}

/**
 * Turns a plain toon material into a 4-layer splat shader by patching its
 * map_fragment chunk: layers blend on world height and slope. Uniforms
 * `uSeaLevel`-style dependencies are read from globals already declared
 * (map textures). Returns the uniform bag to update per frame if needed.
 */
export function applySplatMapping(
  material: THREE.Material & { onBeforeCompile: THREE.Material['onBeforeCompile'] },
  textures: { grass: THREE.Texture; rock: THREE.Texture; sand: THREE.Texture; snow: THREE.Texture },
  bands: SplatBands = DEFAULT_BANDS,
): SplatUniforms {
  const uniforms: SplatUniforms = {
    uGrassMap: { value: textures.grass },
    uRockMap: { value: textures.rock },
    uSandMap: { value: textures.sand },
    uSnowMap: { value: textures.snow },
    uSandTop: { value: bands.sandTop },
    uGrassTop: { value: bands.grassTop },
    uSnowBottom: { value: bands.snowBottom },
    uRockSlope: { value: bands.rockSlope },
  }

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;\nvarying vec3 vWorldNormal;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWorldNormal = normalize(mat3(modelMatrix) * normal);',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        uniform sampler2D uGrassMap;
        uniform sampler2D uRockMap;
        uniform sampler2D uSandMap;
        uniform sampler2D uSnowMap;
        uniform float uSandTop;
        uniform float uGrassTop;
        uniform float uSnowBottom;
        uniform float uRockSlope;`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 splat;
        float upness = clamp(vWorldNormal.y, 0.0, 1.0);
        vec2 tile = vWorldPos.xz * 0.18;
        vec3 grassCol = texture2D(uGrassMap, tile).rgb;
        vec3 rockCol = texture2D(uRockMap, tile * 0.7).rgb;
        vec3 sandCol = texture2D(uSandMap, tile).rgb;
        vec3 snowCol = texture2D(uSnowMap, tile).rgb;
        // Base layering by height with soft 1.2-unit transitions…
        splat = mix(sandCol, grassCol, smoothstep(uSandTop, uSandTop + 1.2, vWorldPos.y));
        splat = mix(splat, snowCol, smoothstep(uSnowBottom, uSnowBottom + 1.5, vWorldPos.y));
        // …steep slopes become rock regardless of height.
        splat = mix(rockCol, splat, smoothstep(uRockSlope - 0.08, uRockSlope + 0.08, upness));
        diffuseColor.rgb *= splat;`,
      )
  }
  material.customProgramCacheKey = (): string => 'god-sim-splat-v1'
  return uniforms
}
