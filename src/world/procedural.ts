import * as THREE from 'three'

/**
 * Procedural humanoid fallback: a jointed skeleton hierarchy (hips, spine,
 * head, arms with elbows, legs with knees) driven by generated AnimationClips
 * through the same AnimationStateMachine as the GLB rigs. Used when the
 * bundled models cannot be loaded, so the game stays playable everywhere.
 */

interface Joint {
  name: string
  pivot: THREE.Group
}

function limbMesh(length: number, radius: number, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 3, 8),
    new THREE.MeshLambertMaterial({ color }),
  )
  // Pivot at the top: the limb hangs down from its joint.
  mesh.position.y = -length / 2
  return mesh
}

function joint(name: string, x: number, y: number, z: number, mesh?: THREE.Mesh): Joint {
  const pivot = new THREE.Group()
  pivot.name = name
  pivot.position.set(x, y, z)
  if (mesh) pivot.add(mesh)
  return { name, pivot }
}

/** Builds the fallback humanoid; scale-normalized to `height` units tall. */
export function buildProceduralHumanoid(height: number, color = 0x8899bb): {
  root: THREE.Group
  clips: THREE.AnimationClip[]
} {
  const torso = color
  const skin = 0xf0d5b8
  const s = height / 1.8 // internal layout is designed at 1.8 units

  const root = new THREE.Group()
  const hips = joint('hips', 0, 0.95 * s, 0)
  root.add(hips.pivot)

  const spine = joint('spine', 0, 0.15 * s, 0)
  hips.pivot.add(spine.pivot)
  const chestMesh = limbMesh(0.55 * s, 0.22 * s, torso)
  chestMesh.position.y = 0.28 * s
  chestMesh.rotation.z = Math.PI // torso grows upward
  spine.pivot.add(chestMesh)

  const head = joint('head', 0, 0.55 * s, 0)
  spine.pivot.add(head.pivot)
  head.pivot.add(new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 12, 10), new THREE.MeshLambertMaterial({ color: skin })))

  const arms: Joint[] = []
  for (const side of ['L', 'R'] as const) {
    const x = (side === 'L' ? -1 : 1) * 0.28 * s
    const upper = joint(`arm${side}`, x, 0.5 * s, 0)
    upper.pivot.add(limbMesh(0.35 * s, 0.07 * s, torso))
    const fore = joint(`forearm${side}`, 0, -0.35 * s, 0)
    fore.pivot.add(limbMesh(0.32 * s, 0.06 * s, skin))
    upper.pivot.add(fore.pivot)
    spine.pivot.add(upper.pivot)
    arms.push(upper, fore)
  }

  const legs: Joint[] = []
  for (const side of ['L', 'R'] as const) {
    const x = (side === 'L' ? -1 : 1) * 0.12 * s
    const thigh = joint(`thigh${side}`, x, 0, 0)
    thigh.pivot.add(limbMesh(0.45 * s, 0.09 * s, torso))
    const shin = joint(`shin${side}`, 0, -0.45 * s, 0)
    shin.pivot.add(limbMesh(0.45 * s, 0.08 * s, torso))
    thigh.pivot.add(shin.pivot)
    hips.pivot.add(thigh.pivot)
    legs.push(thigh, shin)
  }

  return { root, clips: generateClips() }

  /** Quaternion tracks per semantic state, named to satisfy the clip maps. */
  function generateClips(): THREE.AnimationClip[] {
    const q = (x: number, y: number, z: number): number[] =>
      new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z)).toArray()
    const track = (node: string, times: number[], values: number[]): THREE.QuaternionKeyframeTrack =>
      new THREE.QuaternionKeyframeTrack(`${node}.quaternion`, times, values)

    const swing = (node: string, phase: number, amplitude: number, steps = 4): THREE.QuaternionKeyframeTrack => {
      const times: number[] = []
      const values: number[] = []
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        times.push(t)
        const a = Math.sin(t * Math.PI * 2 + phase) * amplitude
        values.push(...q(a, 0, 0))
      }
      return track(node, times, values)
    }

    const clips: THREE.AnimationClip[] = []
    const named = (name: string, tracks: THREE.KeyframeTrack[], duration: number): THREE.AnimationClip =>
      new THREE.AnimationClip(name, duration, tracks)

    // idle: gentle breathing sway.
    clips.push(named('Idle', [swing('spine', 0, 0.03), swing('head', 1, 0.02)], 2.4))

    // walk: opposite arm/leg swings with knee folds.
    clips.push(named('Walk', [
      swing('thighL', 0, 0.55), swing('thighR', Math.PI, 0.55),
      swing('shinL', Math.PI / 2, 0.5), swing('shinR', -Math.PI / 2, 0.5),
      swing('armL', Math.PI, 0.4), swing('armR', 0, 0.4),
      swing('spine', 0, 0.05),
    ], 1.0))

    // run: wider, faster.
    clips.push(named('Run', [
      swing('thighL', 0, 0.9), swing('thighR', Math.PI, 0.9),
      swing('shinL', Math.PI / 2, 0.8), swing('shinR', -Math.PI / 2, 0.8),
      swing('armL', Math.PI, 0.7), swing('armR', 0, 0.7),
      swing('spine', 0, 0.08),
    ], 0.7))

    // attack: right arm raises and slashes; one-shot.
    {
      const t = [0, 0.3, 0.5, 1]
      clips.push(named('SwordSlash', [
        track('armR', t, [...q(0, 0, -2.4), ...q(0, 0, -2.8), ...q(0, 0, 0.6), ...q(0, 0, 0)]),
        track('forearmR', t, [...q(-0.6, 0, 0), ...q(-1.2, 0, 0), ...q(-0.1, 0, 0), ...q(0, 0, 0)]),
        track('spine', t, [...q(0, 0, 0), ...q(0.1, 0.2, 0), ...q(-0.15, -0.1, 0), ...q(0, 0, 0)]),
      ], 1))
    }

    // hit: quick recoil; one-shot.
    {
      const t = [0, 0.25, 1]
      clips.push(named('Hit', [
        track('spine', t, [...q(0, 0, 0), ...q(-0.35, 0, 0), ...q(0, 0, 0)]),
        track('head', t, [...q(0, 0, 0), ...q(-0.3, 0, 0), ...q(0, 0, 0)]),
      ], 0.6))
    }

    // dash: forward roll; one-shot.
    {
      const t = [0, 0.5, 1]
      clips.push(named('Roll', [
        track('spine', t, [...q(0, 0, 0), ...q(1.2, 0, 0), ...q(0, 0, 0)]),
        track('thighL', t, [...q(0, 0, 0), ...q(-1.4, 0, 0), ...q(0, 0, 0)]),
        track('thighR', t, [...q(0, 0, 0), ...q(-1.4, 0, 0), ...q(0, 0, 0)]),
        track('shinL', t, [...q(0, 0, 0), ...q(1.6, 0, 0), ...q(0, 0, 0)]),
        track('shinR', t, [...q(0, 0, 0), ...q(1.6, 0, 0), ...q(0, 0, 0)]),
      ], 0.8))
    }

    // death: crumple; one-shot.
    {
      const t = [0, 0.6, 1]
      clips.push(named('Death', [
        track('spine', t, [...q(0, 0, 0), ...q(-1.1, 0, 0), ...q(-1.5, 0, 0)]),
        track('head', t, [...q(0, 0, 0), ...q(-0.6, 0, 0), ...q(-0.9, 0, 0)]),
        track('armL', t, [...q(0, 0, 0), ...q(0.3, 0, 1.2), ...q(0.2, 0, 1.6)]),
        track('armR', t, [...q(0, 0, 0), ...q(-0.3, 0, -1.2), ...q(-0.2, 0, -1.6)]),
        track('thighL', t, [...q(0, 0, 0), ...q(-0.8, 0, 0), ...q(-1.5, 0, 0)]),
        track('thighR', t, [...q(0, 0, 0), ...q(-0.8, 0, 0), ...q(-1.5, 0, 0)]),
      ], 1.2))
    }

    // Skeleton pack aliases (enemy rigs fall back to the same motions).
    clips.push(named('Walking_A', [...clips.find((c) => c.name === 'Walk')!.tracks], 1.0))
    clips.push(named('Running_A', [...clips.find((c) => c.name === 'Run')!.tracks], 0.7))
    clips.push(named('1H_Melee_Attack_Slice_Horizontal', [...clips.find((c) => c.name === 'SwordSlash')!.tracks], 1))
    clips.push(named('Hit_A', [...clips.find((c) => c.name === 'Hit')!.tracks], 0.6))
    clips.push(named('Death_A', [...clips.find((c) => c.name === 'Death')!.tracks], 1.2))
    clips.push(named('Idle_B', [...clips.find((c) => c.name === 'Idle')!.tracks], 2.4))
    clips.push(named('Victory', [swing('armL', 0, 0.8), swing('armR', Math.PI, 0.8)], 1.4))

    return clips
  }
}

/** The generated fallback clip set — clip names cover both the Lira and
 * skeleton clip maps, so the state machine binds them unchanged. */
export function proceduralClips(): THREE.AnimationClip[] {
  return buildProceduralHumanoid(1.8).clips
}
