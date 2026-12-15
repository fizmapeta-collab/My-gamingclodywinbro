/**
 * Вступительная катсцена (правка владельца 15.12): из тьмы поднимается
 * пустой остров, облёт камеры, «голос с неба» («Сотвори мир...»).
 * Чистая машина состояний — сцену двигает main.ts; любой тап пропускает.
 * Играется только на «Новый мир», при «Продолжить» не повторяется.
 */

export type IntroPhase = 'darkness' | 'rise' | 'orbit' | 'voice' | 'done'

/** Phase lengths in seconds — the QA-friendly timeline. */
export const INTRO_TIMELINE: Readonly<Record<Exclude<IntroPhase, 'done'>, number>> = {
  darkness: 2,
  rise: 4,
  orbit: 5,
  voice: 4,
}

export const INTRO_VOICE_LINE = 'Сотвори мир...'

export interface IntroState {
  phase: IntroPhase
  /** Seconds elapsed inside the current phase. */
  t: number
  done: boolean
}

export function createIntro(): IntroState {
  return { phase: 'darkness', t: 0, done: false }
}

/** Advances the cutscene; a state per phase for the scene to stage. */
export function tickIntro(s: IntroState, dt: number): IntroState {
  if (s.done) return s
  let { phase, t } = s
  t += dt
  while (phase !== 'done' && t >= INTRO_TIMELINE[phase]) {
    t -= INTRO_TIMELINE[phase]
    phase = nextPhase(phase)
  }
  return { phase, t, done: phase === 'done' }
}

/** Any tap skips the cutscene entirely (state ignored — done is terminal). */
export function skipIntro(_s: IntroState): IntroState {
  return { phase: 'done', t: 0, done: true }
}

/** Overlay opacity (0..1) — darkness bookends, clear once done. */
export function introDarkness(s: IntroState): number {
  if (s.done) return 0
  switch (s.phase) {
    case 'darkness':
      return 1
    case 'rise':
      return 1 - s.t / INTRO_TIMELINE.rise
    default:
      return 0
  }
}

/** Island rise progress 0..1 — 0 fully under the sea, 1 resting. */
export function introIslandRise(s: IntroState): number {
  if (s.done) return 1
  if (s.phase === 'darkness') return 0
  if (s.phase === 'rise') return s.t / INTRO_TIMELINE.rise
  return 1
}

/** Camera orbit angle for the flyby phase (radians); 0 outside it. */
export function introOrbitAngle(s: IntroState): number {
  if (s.done) return 0
  if (s.phase === 'orbit') return (s.t / INTRO_TIMELINE.orbit) * Math.PI * 2
  if (s.phase === 'voice') return Math.PI * 2
  return 0
}

/** The voice line subtitle, or null when the sky is silent. */
export function introSubtitle(s: IntroState): string | null {
  return !s.done && s.phase === 'voice' ? INTRO_VOICE_LINE : null
}

function nextPhase(phase: IntroPhase): IntroPhase {
  switch (phase) {
    case 'darkness':
      return 'rise'
    case 'rise':
      return 'orbit'
    case 'orbit':
      return 'voice'
    case 'voice':
      return 'done'
    default:
      return 'done'
  }
}
