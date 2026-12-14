import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { AnimationStateMachine, locomotionState } from '../src/world/animation'

/** A walk clip: 1s cycle over the mixer root's position. */
function makeClip(name: string, duration = 1): THREE.AnimationClip {
  const times = [0, duration / 2, duration]
  const values = [0, 0, 0, 0, 1, 0, 0, 0, 0]
  const track = new THREE.VectorKeyframeTrack('.position', times, values)
  return new THREE.AnimationClip(name, duration, [track])
}

function makeMachine(clipMap: Record<string, string>, extra: string[] = []): AnimationStateMachine {
  const clips = [...Object.values(clipMap), ...extra].map((n) => makeClip(n, n.toLowerCase() === 'attack' ? 0.5 : 1))
  return new AnimationStateMachine(new THREE.AnimationMixer(new THREE.Object3D()), clips, clipMap, {
    attack: { loop: THREE.LoopOnce, clampWhenFinished: true, fadeIn: 0.1 },
  })
}

/** Typed view of the mixer's action list (private in three's typings). */
function actionsOf(mixer: THREE.AnimationMixer): THREE.AnimationAction[] {
  return (mixer as unknown as { _actions: THREE.AnimationAction[] })._actions ?? []
}

describe('AnimationStateMachine', () => {
  it('starts with no state', () => {
    const machine = makeMachine({ idle: 'Idle', walk: 'Walk' })
    expect(machine.state).toBeNull()
  })

  it('plays a registered state and reports it', () => {
    const machine = makeMachine({ idle: 'Idle', walk: 'Walk' })
    machine.play('idle')
    expect(machine.state).toBe('idle')
  })

  it('ignores states without a mapped clip', () => {
    const machine = makeMachine({ idle: 'Idle' })
    machine.play('fly')
    expect(machine.state).toBeNull()
  })

  it('repeated play for the same state is a no-op', () => {
    const machine = makeMachine({ idle: 'Idle', walk: 'Walk' })
    machine.play('walk')
    machine.update(0.1)
    machine.play('walk')
    expect(machine.state).toBe('walk')
  })

  it('crossfades: the previous action keeps weight during the fade', () => {
    const machine = makeMachine({ idle: 'Idle', walk: 'Walk' })
    machine.play('idle')
    machine.update(0.2)
    machine.play('walk')
    machine.update(0.05)
    // Both actions influence the mixer mid-fade; interpolation weights sum to 1.
    const actions = actionsOf(machine.mixer)
    const weights = actions.filter((a) => a.getEffectiveWeight() > 0).map((a) => a.getEffectiveWeight())
    expect(weights.length).toBe(2)
    const total = weights.reduce((a, b) => a + b, 0)
    expect(total).toBeGreaterThan(0.5)
    expect(total).toBeLessThanOrEqual(1.5)
  })

  it('completes the crossfade over time', () => {
    const machine = makeMachine({ idle: 'Idle', walk: 'Walk' })
    machine.play('idle')
    machine.update(0.2)
    machine.play('walk')
    machine.update(2)
    const active = actionsOf(machine.mixer).filter((a) => a.getEffectiveWeight() > 0.99)
    expect(active).toHaveLength(1)
    expect(active[0]?.getClip().name).toBe('Walk')
  })

  it('advances mixer time in update', () => {
    const machine = makeMachine({ idle: 'Idle' })
    machine.play('idle')
    machine.update(0.5)
    const action = actionsOf(machine.mixer)[0]
    expect(action?.time).toBeCloseTo(0.5, 5)
  })

  it('flags a clamped one-shot as finished after its duration', () => {
    const machine = makeMachine({ idle: 'Idle', attack: 'Attack' })
    machine.play('attack')
    expect(machine.isFinished()).toBe(false)
    machine.update(0.6)
    expect(machine.isFinished()).toBe(true)
  })

  it('never flags a looping state as finished', () => {
    const machine = makeMachine({ idle: 'Idle', attack: 'Attack' })
    machine.play('idle')
    machine.update(5)
    expect(machine.isFinished()).toBe(false)
  })

  it('has() reports which states exist', () => {
    const machine = makeMachine({ idle: 'Idle' })
    expect(machine.has('idle')).toBe(true)
    expect(machine.has('run')).toBe(false)
  })
})

describe('locomotionState', () => {
  it('is idle when nearly still', () => {
    expect(locomotionState(0)).toBe('idle')
    expect(locomotionState(0.05)).toBe('idle')
  })

  it('walks at moderate speed', () => {
    expect(locomotionState(1)).toBe('walk')
    expect(locomotionState(3.4)).toBe('walk')
  })

  it('runs at high speed', () => {
    expect(locomotionState(3.5)).toBe('run')
    expect(locomotionState(10)).toBe('run')
  })
})
