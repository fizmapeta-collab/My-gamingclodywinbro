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


/**
 * Вступительная катсцена — the fall of the city, Lira's awakening and her
 * keeper's oath. Plays over the chapter 1 scene at the start of a new game.
 */
export const INTRO_SCRIPT: CutsceneScript = {
  id: 'intro',
  title: 'Падение Элариона',
  steps: [
    { speaker: '', text: 'Небесный город Эларион был прикован цепями к самому небу.', duration: 3.5, cameraAngle: 0 },
    { speaker: '', text: 'В ту ночь цепи лопнули — и город рассыпался на парящие острова.', duration: 3.5, cameraAngle: 0.8 },
    { speaker: '', text: 'Из осколков поднялась Пустота, жадная и безмолвная.', duration: 3, cameraAngle: 1.6 },
    { speaker: 'Лира', text: 'Холодно... Маяк? Маяк ещё горит?', duration: 3, cameraAngle: 2.4 },
    { speaker: 'Лира', text: 'Смотрители не покидают своих постов. Я верну Осколки — все три.', duration: 3.5, cameraAngle: 3.2 },
    { speaker: 'Лира', text: 'Клянусь огнём маяка: Сердце Неба снова забьётся.', duration: 3.5, cameraAngle: 4 },
  ],
}

/**
 * Финальная катсцена — after the Void falls in chapter 5: Lira's decision,
 * the fate of the city. On its last step the credits begin to roll.
 */
export const FINAL_SCRIPT: CutsceneScript = {
  id: 'final',
  title: 'Сердце Неба',
  steps: [
    { speaker: 'Пустота', text: 'Я — город. Его память, его боль, его последний вздох.', duration: 3.5, cameraAngle: 0 },
    { speaker: 'Лира', text: 'Ты не враг. Ты — то, что Эларион не смог забыть.', duration: 3.5, cameraAngle: 0.7 },
    { speaker: 'Пустота', text: 'Тогда прими меня, смотрительница. Или потеряй всё.', duration: 3.5, cameraAngle: 1.4 },
    { speaker: 'Лира', text: 'Принимаю. Возвращайся домой — в Сердце Неба.', duration: 3.5, cameraAngle: 2.1 },
    { speaker: '', text: 'Пустота влилась в ядро, и маяки островов зажглись один за другим.', duration: 4, cameraAngle: 2.8 },
    { speaker: 'Лира', text: 'Город вспомнил себя. С этого утра Эларион снова помнит небо.', duration: 4, cameraAngle: 3.5 },
  ],
}
