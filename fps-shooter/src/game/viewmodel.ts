/**
 * First-person viewmodels (spec art_08v4uNOl, Этап-3): primitive box
 * builds for the rifle, pistol, sniper and knife, painted by the
 * equipped skin's palette. Mounted under the camera by the game page;
 * sway/bob ride on the group transform.
 */

import * as THREE from 'three'
import type { WeaponId } from './weapons'
import type { SkinDef } from './shop'

export interface ViewmodelParts {
  group: THREE.Group
  /** Parts painted by the skin: name → mesh ('body' | 'accent'). */
  painted: Map<string, THREE.Mesh>
}

function part(group: THREE.Group, painted: Map<string, THREE.Mesh>, name: string, w: number, h: number, d: number, x: number, y: number, z: number): void {
  // Unlit on purpose: a viewmodel rides the camera and often faces away
  // from the sun — fullbright paint keeps the equipped skin readable.
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }))
  mesh.position.set(x, y, z)
  mesh.name = name
  group.add(mesh)
  if (name === 'body' || name === 'accent') painted.set(name, mesh)
}

/** Builds one weapon's viewmodel in the skin's paint. */
export function buildViewmodel(weapon: WeaponId, skin: SkinDef): ViewmodelParts {
  const group = new THREE.Group()
  group.name = `viewmodel-${weapon}`
  const painted = new Map<string, THREE.Mesh>()

  switch (weapon) {
    case 'rifle':
      part(group, painted, 'body', 0.1, 0.12, 0.9, 0, 0, -0.35)
      part(group, painted, 'accent', 0.07, 0.2, 0.14, 0, -0.14, -0.28) // magazine
      part(group, painted, 'accent', 0.09, 0.1, 0.22, 0, -0.04, 0.18) // stock
      part(group, painted, 'grip', 0.06, 0.16, 0.06, 0, -0.12, -0.05)
      break
    case 'pistol':
      part(group, painted, 'body', 0.08, 0.1, 0.34, 0, 0, -0.2)
      part(group, painted, 'accent', 0.06, 0.18, 0.08, 0, -0.12, -0.06) // grip
      break
    case 'sniper':
      part(group, painted, 'body', 0.09, 0.1, 1.2, 0, 0, -0.5)
      part(group, painted, 'accent', 0.07, 0.09, 0.3, 0, 0.1, -0.25) // scope
      part(group, painted, 'accent', 0.09, 0.12, 0.28, 0, -0.06, 0.2) // stock
      part(group, painted, 'grip', 0.06, 0.16, 0.06, 0, -0.12, 0.0)
      break
    case 'knife':
      part(group, painted, 'body', 0.03, 0.09, 0.42, 0, 0.02, -0.28)
      part(group, painted, 'accent', 0.05, 0.1, 0.14, 0, -0.02, -0.02) // handle
      break
  }

  applySkin({ group, painted }, skin)
  return { group, painted }
}

/** Repaints a built viewmodel to a skin — equipping swaps the paint. */
export function applySkin(parts: ViewmodelParts, skin: SkinDef): void {
  const body = parts.painted.get('body')
  if (body) {
    const material = body.material as THREE.MeshBasicMaterial
    material.color.setHex(skin.body)
  }
  const accent = parts.painted.get('accent')
  if (accent) {
    const material = accent.material as THREE.MeshBasicMaterial
    material.color.setHex(skin.accent)
  }
}

/** Body paint of a built viewmodel — the test observable for "equip changed the model". */
export function bodyColorOf(parts: ViewmodelParts): number {
  const body = parts.painted.get('body') as THREE.Mesh
  return (body.material as THREE.MeshBasicMaterial).color.getHex()
}
