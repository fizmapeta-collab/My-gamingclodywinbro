/**
 * Copied from god-sim/src/engine (`animation.ts`) into
 * fps-shooter/src/engine as part of the fps-shooter scaffold
 * (spec art_08v4uNOl, Этап-0).
 * origin: fizmapeta-collab/My-gamingclodywinbro src/world/animation.ts (main@38c4fed)
 *   → god-sim/src/engine/animation.ts (main@8112ca5)
 *   → fps-shooter/src/engine/animation.ts
 * Modified here: crossFadeFrom uses warp=false — viewmodel one-shot clips
 * have heterogeneous durations and must not be time-warped.
 */
import * as THREE from 'three'

/**
 * Animation state machine over an AnimationMixer: named states mapped to
 * clips, with smooth crossfades between them. Pure logic over real THREE
 * objects, so it is unit-testable headlessly.
 */

/** Maps semantic states ("idle", "walk", ...) to clip names inside the model. */
export type ClipMap = Record<string, string>

export type AnimationStateName = string

export interface AnimationStateOptions {
  /** Crossfade duration in seconds when entering this state. */
  fadeIn?: number
  /** Loop mode for this state. */
  loop?: THREE.AnimationActionLoopStyles
  /** Play only once, then hold the last frame (attacks, deaths). */
  clampWhenFinished?: boolean
}

interface StateSpec {
  clip: THREE.AnimationClip
  options: Required<AnimationStateOptions>
}

const DEFAULTS: Required<AnimationStateOptions> = {
  fadeIn: 0.25,
  loop: THREE.LoopRepeat,
  clampWhenFinished: false,
}

export class AnimationStateMachine {
  private readonly states = new Map<AnimationStateName, StateSpec>()
  private current: THREE.AnimationAction | null = null
  private currentName: AnimationStateName | null = null

  constructor(
    readonly mixer: THREE.AnimationMixer,
    clips: THREE.AnimationClip[],
    clipMap: ClipMap,
    private readonly options: Partial<Record<AnimationStateName, AnimationStateOptions>> = {},
  ) {
    const byName = new Map(clips.map((c) => [c.name, c]))
    for (const [state, clipName] of Object.entries(clipMap)) {
      const clip = byName.get(clipName)
      if (clip) {
        this.states.set(state, { clip, options: { ...DEFAULTS, ...(this.options[state] ?? {}) } })
      }
    }
  }

  get state(): AnimationStateName | null {
    return this.currentName
  }

  /** QA/debug: the current action's local time and effective timeScale. */
  get actionDebug(): { time: number; timeScale: number; enabled: boolean; paused: boolean } | null {
    if (!this.current) return null
    return {
      time: this.current.time,
      timeScale: this.current.timeScale,
      enabled: this.current.enabled,
      paused: this.current.paused,
    }
  }

  has(state: AnimationStateName): boolean {
    return this.states.has(state)
  }

  /** Crossfades to `state`; repeated calls for the same state are no-ops. */
  play(state: AnimationStateName): void {
    const spec = this.states.get(state)
    if (!spec) return
    if (this.currentName === state && this.current !== null) return

    const next = this.mixer.clipAction(spec.clip)
    next.setLoop(spec.options.loop, Infinity)
    next.clampWhenFinished = spec.options.clampWhenFinished
    next.enabled = true
    next.reset()

    if (this.current && this.current !== next) {
      // warp=false: warping rescales the action's timeScale by the clip-
      // duration ratio, which freezes one-shot viewmodel clips crossfaded
      // from the short hip hold clip.
      next.crossFadeFrom(this.current, spec.options.fadeIn, false)
    }
    next.play()
    this.current = next
    this.currentName = state
  }

  /** Resumes time advancement; the game loop owns `update(dt)`. */
  update(dt: number): void {
    this.mixer.update(dt)
  }

  /** True when the current one-shot state finished playing its first loop. */
  isFinished(): boolean {
    if (!this.current || !this.currentName) return false
    const { loop, clampWhenFinished } = this.states.get(this.currentName)?.options ?? DEFAULTS
    if (loop !== THREE.LoopOnce) return false
    if (!clampWhenFinished) return false
    return this.current.time >= this.current.getClip().duration
  }
}

/**
 * Picks the locomotion state for a humanoid: idle when still, walk for slow
 * drift, run when moving fast. Pure — unit-testable without THREE objects.
 */
export function locomotionState(speed: number, idleAt = 0.1, runAt = 3.5): AnimationStateName {
  if (speed < idleAt) return 'idle'
  return speed < runAt ? 'walk' : 'run'
}
