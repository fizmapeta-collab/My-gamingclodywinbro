/**
 * Verifying tests for spec art_Bq4aCv5s §3, интро-катсцена (правка
 * владельца 15.12): из тьмы поднимается пустой остров, облёт камеры,
 * «голос с неба», пропуск тапом; при «Продолжить» не повторяется —
 * то есть интро создаётся только на «Новый мир» (main.ts), а машина
 * здесь проверяет саму последовательность и пропуск.
 */
import { describe, expect, it } from 'vitest'
import {
  createIntro,
  introDarkness,
  introIslandRise,
  introOrbitAngle,
  introSubtitle,
  INTRO_TIMELINE,
  INTRO_VOICE_LINE,
  skipIntro,
  tickIntro,
  type IntroState,
} from '../src/game/intro'

const DT = 0.25

/** Ticks the intro until the phase changes or the budget runs out. */
function advanceTo(intro: IntroState, phase: string, budget = 30): IntroState {
  let s = intro
  for (let t = 0; t < budget && s.phase !== phase && !s.done; t += DT) {
    s = tickIntro(s, DT)
  }
  return s
}

describe('последовательность интро', () => {
  it('walks darkness → island rise → camera orbit → the voice → done', () => {
    let s = createIntro()
    expect(s.phase).toBe('darkness')
    expect(introDarkness(s)).toBe(1)
    expect(introIslandRise(s)).toBe(0)

    s = advanceTo(s, 'rise')
    expect(s.phase).toBe('rise')
    // Darkness lifts while the island climbs out of the sea.
    s = tickIntro(s, INTRO_TIMELINE.rise / 2)
    expect(introDarkness(s)).toBeGreaterThan(0)
    expect(introDarkness(s)).toBeLessThan(1)
    expect(introIslandRise(s)).toBeGreaterThan(0)
    expect(introIslandRise(s)).toBeLessThan(1)

    s = advanceTo(s, 'orbit')
    expect(s.phase).toBe('orbit')
    // A moment into the phase the flyby angle is already turning.
    s = tickIntro(s, 1)
    expect(introOrbitAngle(s)).toBeGreaterThan(0)

    s = advanceTo(s, 'voice')
    expect(introSubtitle(s)).toBe(INTRO_VOICE_LINE)

    s = advanceTo(s, 'done', INTRO_TIMELINE.voice + DT)
    expect(s.done).toBe(true)
    expect(introSubtitle(s)).toBeNull()
    expect(introDarkness(s)).toBe(0)
    expect(introIslandRise(s)).toBe(1)
  })

  it('runs its full length without user input (~15 s total)', () => {
    const total = INTRO_TIMELINE.darkness + INTRO_TIMELINE.rise + INTRO_TIMELINE.orbit + INTRO_TIMELINE.voice
    let s = createIntro()
    for (let t = 0; t < total - DT && !s.done; t += DT) s = tickIntro(s, DT)
    expect(s.done).toBe(false)
    s = tickIntro(s, DT)
    expect(s.done).toBe(true)
  })
})

describe('пропуск тапом', () => {
  it('any tap ends the cutscene immediately from any phase', () => {
    for (const phase of ['darkness', 'rise', 'orbit', 'voice'] as const) {
      let s = advanceTo(createIntro(), phase)
      s = skipIntro(s)
      expect(s.done).toBe(true)
      expect(introSubtitle(s)).toBeNull()
      expect(introDarkness(s)).toBe(0)
      expect(introIslandRise(s)).toBe(1)
    }
  })

  it('a skipped intro stays done — further ticks do not revive it', () => {
    let s = skipIntro(createIntro())
    s = tickIntro(s, 10)
    expect(s.done).toBe(true)
  })
})
