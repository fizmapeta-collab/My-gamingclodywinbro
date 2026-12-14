import { describe, it, expect } from 'vitest'
import {
  CutscenePlayer,
  TURNING_POINT_SCRIPT,
  scriptBeatCount,
  subtitleText,
  type CutsceneStep,
} from '../src/cutscene/cutscene'

function makeScript(stepDurations: number[]): {
  id: string
  title: string
  steps: CutsceneStep[]
} {
  return {
    id: 'test-script',
    title: 'Test',
    steps: stepDurations.map((d, i) => ({ speaker: `S${i}`, text: `line ${i}`, duration: d })),
  }
}

describe('CutscenePlayer', () => {
  it('emits steps in script order with correct indices', () => {
    const seen: string[] = []
    const indices: number[] = []
    const p = new CutscenePlayer({
      onStep: (step, i) => {
        seen.push(step.speaker)
        indices.push(i)
      },
      onDone: () => {},
    })
    p.play(makeScript([1, 1, 2]))
    expect(seen).toEqual(['S0'])
    expect(indices).toEqual([0])
    // Each step fires as playback reaches it.
    p.tick(1)
    p.tick(1)
    expect(seen).toEqual(['S0', 'S1', 'S2'])
    expect(indices).toEqual([0, 1, 2])
  })

  it('advances to the next step only after the current duration elapses', () => {
    const p = new CutscenePlayer({ onStep: () => {}, onDone: () => {} })
    p.play(makeScript([2, 3]))
    p.tick(1.5)
    expect(p.stepIndex).toBe(0)
    p.tick(0.5)
    expect(p.stepIndex).toBe(1)
    p.tick(2.9)
    expect(p.stepIndex).toBe(1)
    p.tick(0.2)
    expect(p.playerState).toBe('finished')
  })

  it('fires onDone exactly once when the last step ends', () => {
    let doneCount = 0
    const p = new CutscenePlayer({ onStep: () => {}, onDone: () => (doneCount += 1) })
    p.play(makeScript([1]))
    p.tick(1)
    p.tick(5)
    expect(doneCount).toBe(1)
    expect(p.playerState).toBe('finished')
  })

  it('skip jumps to the end immediately and calls onDone once', () => {
    let doneCount = 0
    const p = new CutscenePlayer({ onStep: () => {}, onDone: () => (doneCount += 1) })
    p.play(makeScript([10, 10]))
    p.tick(1)
    p.skip()
    expect(doneCount).toBe(1)
    expect(p.playerState).toBe('finished')
    p.skip()
    expect(doneCount).toBe(1)
  })

  it('is inert before play and after finish', () => {
    let steps = 0
    const p = new CutscenePlayer({ onStep: () => (steps += 1), onDone: () => {} })
    p.tick(10)
    expect(steps).toBe(0)
    expect(p.playerState).toBe('idle')
    p.skip()
    expect(p.playerState).toBe('idle')
  })

  it('replays a new script after finishing the previous one', () => {
    const p = new CutscenePlayer({ onStep: () => {}, onDone: () => {} })
    p.play(makeScript([1]))
    p.tick(1)
    expect(p.playerState).toBe('finished')
    p.play(makeScript([2]))
    expect(p.playerState).toBe('playing')
    expect(p.stepIndex).toBe(0)
  })

  it('reports total steps for the loaded script', () => {
    const p = new CutscenePlayer({ onStep: () => {}, onDone: () => {} })
    expect(p.totalSteps).toBe(0)
    p.play(makeScript([1, 2, 3, 4]))
    expect(p.totalSteps).toBe(4)
  })
})

describe('Turning-point cutscene (after chapter 3)', () => {
  it('has ordered story steps with speakers and durations', () => {
    expect(TURNING_POINT_SCRIPT.id).toBe('turning-point')
    expect(TURNING_POINT_SCRIPT.steps.length).toBeGreaterThanOrEqual(3)
    const speakers = TURNING_POINT_SCRIPT.steps.map((s) => s.speaker)
    expect(speakers).toContain('Лира')
    expect(speakers).toContain('Хранитель Времени')
    for (const step of TURNING_POINT_SCRIPT.steps) {
      expect(step.duration).toBeGreaterThan(0)
      expect(step.text.length).toBeGreaterThan(0)
    }
  })

  it('counts distinct speaker beats', () => {
    // Лира, Хранитель Времени, narration ('') — three beats.
    expect(scriptBeatCount(TURNING_POINT_SCRIPT)).toBe(3)
  })
})

describe('subtitleText', () => {
  it('prefixes dialogue with the speaker name', () => {
    expect(subtitleText({ speaker: 'Лира', text: 'Привет', duration: 1 })).toBe('Лира — Привет')
  })

  it('renders narration without a speaker prefix', () => {
    expect(subtitleText({ speaker: '', text: 'Шло время', duration: 1 })).toBe('Шло время')
  })
})
