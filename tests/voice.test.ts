import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  VoiceOver,
  voiceProfile,
  loadVoicePref,
  saveVoicePref,
  type SpeechSynthesisLike,
} from '../src/core/voice'

/** Minimal in-memory Storage stand-in (same as save.test.ts). */
class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
}

/** Minimal utterance fake: captures the fields the wrapper sets. */
class FakeUtterance {
  text: string
  lang = ''
  voice: SpeechSynthesisVoice | null = null
  pitch = 1
  rate = 1
  volume = 1
  constructor(text: string) {
    this.text = text
  }
}

function makeMockSynth(voices: SpeechSynthesisVoice[] = []): {
  synth: SpeechSynthesisLike
  speak: ReturnType<typeof vi.fn>
  cancel: ReturnType<typeof vi.fn>
} {
  const speak = vi.fn()
  const cancel = vi.fn()
  const synth = {
    getVoices: () => voices,
    speak,
    cancel,
  } as unknown as SpeechSynthesisLike
  return { synth, speak, cancel }
}

describe('VoiceOver', () => {
  beforeEach(() => {
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('speaks a cutscene line with the ru voice and the speaker profile', () => {
    const ruVoice = { lang: 'ru-RU', name: 'Milena' } as SpeechSynthesisVoice
    const { synth, speak } = makeMockSynth([ruVoice])
    const voice = new VoiceOver(synth)

    voice.speak('Лира', 'Маяк ещё горит?')

    expect(speak).toHaveBeenCalledTimes(1)
    const utterance = speak.mock.calls[0]?.[0] as FakeUtterance
    expect(utterance.text).toBe('Маяк ещё горит?')
    expect(utterance.lang).toBe('ru-RU')
    expect(utterance.voice).toBe(ruVoice)
    // Лира: above and softer than neutral.
    expect(utterance.pitch).toBe(1.25)
    expect(utterance.rate).toBe(1.05)
  })

  it('falls back to the system default voice when no ru voice exists', () => {
    const enVoice = { lang: 'en-US', name: 'Samantha' } as SpeechSynthesisVoice
    const { synth, speak } = makeMockSynth([enVoice])
    const voice = new VoiceOver(synth)

    voice.speak('', 'Пустота rising')

    const utterance = speak.mock.calls[0]?.[0] as FakeUtterance
    expect(utterance.lang).toBe('ru-RU')
    expect(utterance.voice).toBe(null)
  })

  it('cancels the previous line when a new step speaks', () => {
    const { synth, speak, cancel } = makeMockSynth()
    const voice = new VoiceOver(synth)

    voice.speak('Лира', 'первая реплика')
    voice.speak('Пустота', 'вторая реплика')

    expect(cancel).toHaveBeenCalledTimes(2) // speak pre-cancels before each line
    expect(speak).toHaveBeenCalledTimes(2)
  })

  it('cancels on skip and is idempotent afterwards', () => {
    const { synth, cancel } = makeMockSynth()
    const voice = new VoiceOver(synth)

    voice.speak('Лира', 'реплика')
    voice.cancel()
    voice.cancel()

    expect(cancel).toHaveBeenCalledTimes(3) // speak pre-cancel + 2 explicit
  })

  it('stays silent when disabled', () => {
    const { synth, speak, cancel } = makeMockSynth()
    const voice = new VoiceOver(synth)
    voice.enabled = false

    voice.speak('Лира', 'реплика')

    expect(speak).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
  })

  it('does nothing without a speechSynthesis implementation', () => {
    const voice = new VoiceOver()
    expect(() => voice.speak('Лира', 'реплика')).not.toThrow()
    expect(() => voice.cancel()).not.toThrow()
  })

  it('keeps voiceless bosses lower and slower than neutral', () => {
    const { synth, speak } = makeMockSynth()
    const voice = new VoiceOver(synth)

    voice.speak('Хранитель Времени', 'Ты поднялась далеко.')
    const utterance = speak.mock.calls[0]?.[0] as FakeUtterance
    expect(utterance.pitch).toBe(0.75)
    expect(utterance.rate).toBe(0.85)
  })
})

describe('voiceProfile', () => {
  it('maps Lyra higher and softer', () => {
    expect(voiceProfile('Лира')).toEqual({ pitch: 1.25, rate: 1.05 })
  })

  it('maps bosses lower and slower', () => {
    for (const boss of ['Хранитель Времени', 'Пустота', 'Голос бездны']) {
      expect(voiceProfile(boss)).toEqual({ pitch: 0.75, rate: 0.85 })
    }
  })

  it('keeps narration and unknown speakers neutral', () => {
    expect(voiceProfile('')).toEqual({ pitch: 1, rate: 1 })
    expect(voiceProfile('Кто-то ещё')).toEqual({ pitch: 1, rate: 1 })
  })
})

describe('voice preference persistence', () => {
  it('defaults to on and round-trips the off state', () => {
    const storage = new MemoryStorage()
    expect(loadVoicePref(storage)).toBe(true)
    saveVoicePref(false, storage)
    expect(loadVoicePref(storage)).toBe(false)
    saveVoicePref(true, storage)
    expect(loadVoicePref(storage)).toBe(true)
  })

  it('treats absent storage as on and writes nothing', () => {
    expect(loadVoicePref(null)).toBe(true)
    expect(() => saveVoicePref(false, null)).not.toThrow()
  })

  it('persists under the stable pref key', () => {
    const storage = new MemoryStorage()
    saveVoicePref(false, storage)
    expect(storage.getItem('shards:voice')).toBe('0')
    saveVoicePref(true, storage)
    expect(storage.getItem('shards:voice')).toBe('1')
  })
})
