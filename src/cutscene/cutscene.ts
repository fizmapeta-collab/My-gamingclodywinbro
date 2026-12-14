/**
 * Reusable cutscene system: scripts are data (ordered steps with dialogue),
 * playback advances on the game loop and renders subtitles over the live
 * engine render. The intro, mid-point and final cutscenes all use the same
 * CutscenePlayer — only the scripts differ.
 */

/** One beat of a cutscene: a subtitle line held for `duration` seconds. */
export interface CutsceneStep {
  /** Speaker name shown above the subtitle; '' for narration. */
  speaker: string
  text: string
  duration: number
  /** Optional camera orbit angle (radians) the player drifts to during the step. */
  cameraAngle?: number
}

/** A named cutscene script. */
export interface CutsceneScript {
  id: string
  title: string
  steps: readonly CutsceneStep[]
}

/** Playback callbacks. */
export interface CutsceneCallbacks {
  /** Called for every step as it becomes active, in script order. */
  onStep: (step: CutsceneStep, index: number) => void
  /** Called once when the last step finishes or the scene is skipped. */
  onDone: () => void
}

export type PlayerState = 'idle' | 'playing' | 'finished'

/**
 * Drives one cutscene script: ordered steps, per-step timing, skip-to-end.
 * Purely time-driven — rendering and input stay with the caller.
 */
export class CutscenePlayer {
  private script: CutsceneScript | null = null
  private index = 0
  private elapsedInStep = 0
  private state: PlayerState = 'idle'
  private callbacks: CutsceneCallbacks

  constructor(callbacks: CutsceneCallbacks) {
    this.callbacks = callbacks
  }

  play(script: CutsceneScript): void {
    this.script = script
    this.index = 0
    this.elapsedInStep = 0
    this.state = 'playing'
    this.enterStep()
  }

  private enterStep(): void {
    const script = this.script
    const step = script?.steps[this.index]
    if (!script || !step) {
      this.finish()
      return
    }
    this.callbacks.onStep(step, this.index)
  }

  private finish(): void {
    this.state = 'finished'
    this.callbacks.onDone()
  }

  get playerState(): PlayerState {
    return this.state
  }

  get stepIndex(): number {
    return this.index
  }

  get totalSteps(): number {
    return this.script?.steps.length ?? 0
  }

  /** Advances playback by `dt` seconds. */
  tick(dt: number): void {
    if (this.state !== 'playing' || !this.script) return
    const step = this.script.steps[this.index]
    if (!step) {
      this.finish()
      return
    }
    this.elapsedInStep += dt
    if (this.elapsedInStep >= step.duration) {
      this.elapsedInStep = 0
      this.index += 1
      if (this.index >= this.script.steps.length) {
        this.finish()
      } else {
        this.enterStep()
      }
    }
  }

  /** Skips to the end immediately; idempotent after finish. */
  skip(): void {
    if (this.state !== 'playing') return
    this.finish()
  }
}

/** Groups steps into dialogue beats — used by tests and the UI progress label. */
export function scriptBeatCount(script: CutsceneScript): number {
  return new Set(script.steps.map((s) => s.speaker)).size
}

/** Builds the subtitles currently visible: `speaker — text`. */
export function subtitleText(step: CutsceneStep): string {
  return step.speaker === '' ? step.text : `${step.speaker} — ${step.text}`
}

/**
 * Поворотная катсцена — after chapter 3: the Time Keeper reveals the nature
 * of the Void; Lira loses the lighthouse.
 */
export const TURNING_POINT_SCRIPT: CutsceneScript = {
  id: 'turning-point',
  title: 'Хранитель Времени',
  steps: [
    { speaker: 'Хранитель Времени', text: 'Ты поднялась далеко, смотрительница.', duration: 3, cameraAngle: 0 },
    { speaker: 'Лира', text: 'Отдай Осколок. Город ещё можно спасти!', duration: 3, cameraAngle: 0.6 },
    { speaker: 'Хранитель Времени', text: 'Пустота — не враг. Это память самого Элариона.', duration: 3.5, cameraAngle: 1.2 },
    { speaker: 'Хранитель Времени', text: 'Её нельзя победить — только принять.', duration: 3, cameraAngle: 1.8 },
    { speaker: 'Лира', text: 'Маяк погас... Нет... я должна дойти до Сердца Неба.', duration: 3.5, cameraAngle: 2.4 },
    { speaker: '', text: 'Пока Лира держала Осколок, маяк на краю неба угас навсегда.', duration: 3.5, cameraAngle: 3 },
  ],
}
