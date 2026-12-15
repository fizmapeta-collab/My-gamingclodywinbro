/**
 * Copied unchanged from god-sim/src/engine (`celShading.ts`) into
 * fps-shooter/src/engine as part of the fps-shooter scaffold
 * (spec art_08v4uNOl, Этап-0).
 * origin: fizmapeta-collab/My-gamingclodywinbro src/world/celShading.ts (main@38c4fed)
 *   → god-sim/src/engine/celShading.ts (main@8112ca5)
 */
import * as THREE from 'three'

/**
 * Cel-shading look: MeshToonMaterial with a hard-step gradientMap ramp for
 * banded lighting, plus inverted-hull outline meshes for the toon contour.
 */

/** Builds a 3-step gradient ramp texture (shadow → mid → light). */
export function createRampTexture(): THREE.DataTexture {
  const steps = [0.35, 0.7, 1.0]
  const data = new Uint8Array(steps.length * 4)
  steps.forEach((v, i) => {
    const at = i * 4
    data[at] = Math.round(v * 255)
    data[at + 1] = Math.round(v * 255)
    data[at + 2] = Math.round(v * 255)
    data[at + 3] = 255
  })
  const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat)
  tex.minFilter = THREE.NearestFilter
  tex.magFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** A toon (cel-shaded) material banded through the shared ramp texture. */
export function createToonMaterial(ramp: THREE.DataTexture, color: number, emissive = 0x000000): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color, emissive, gradientMap: ramp })
}

/** Creates an inverted-hull outline mesh around a source mesh. */
export function createOutline(source: THREE.Mesh, thickness = 0.03): THREE.Mesh {
  const outline = new THREE.Mesh(source.geometry, createOutlineMaterial(thickness))
  outline.scale.multiplyScalar(1 + thickness)
  outline.name = 'outline'
  return outline
}

/** Shared outline material for inverted-hull contours (uniform scale variant). */
export function createOutlineMaterial(thickness = 0.03): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    color: 0x1a1030,
    side: THREE.BackSide,
  })
  material.userData.thickness = thickness
  return material
}

/** Attaches an outline child to a mesh (inverted hull technique). */
export function attachOutline(source: THREE.Mesh, thickness = 0.03): void {
  const outline = createOutline(source, thickness)
  source.add(outline)
}

/** Scene fog tuned for the floating-islands palette. */
export function applySkyFog(scene: THREE.Scene, color = 0x8fb8d8, near = 20, far = 90): void {
  scene.fog = new THREE.Fog(color, near, far)
  scene.background = new THREE.Color(color)
}
