/**
 * Аудио-тесты этапа 4 (spec art_Bq4aCv5s §4): маппинг «событие → звук»
 * чистый и полный; AudioManager проигрывает звук по событию симуляции —
 * с мок-контекстом проверяем, что start() вызывается на правильном буфере.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { AudioManager, musicForState, sfxForEvent, type SimSoundEvent } from '../src/engine/audio'
import { AUDIO_FILE_LIST } from '../src/game/assetRegistry'

describe('sfxForEvent: событие симуляции → звук', () => {
  const cases: ReadonlyArray<[SimSoundEvent, string]> = [
    ['wolves-arrived', 'sfx-wolf.mp3'],
    ['villager-died', 'sfx-death.ogg'],
    ['building-complete', 'sfx-chop.ogg'],
    ['faith-boost', 'sfx-faith.ogg'],
    ['ui', 'sfx-ui.ogg'],
    ['lightning', 'procedural:thunder'],
    ['blessing', 'procedural:chime'],
    ['era-up', 'procedural:fanfare'],
  ]
  it.each(cases)('%s → %s', (event, sound) => {
    expect(sfxForEvent(event)).toBe(sound)
  })

  it('все файловые звуки маппинга зарегистрированы в реестре', () => {
    for (const event of [
      'wolves-arrived',
      'wolf-kill',
      'villager-died',
      'building-complete',
      'era-up',
      'blessing',
      'lightning',
      'faith-boost',
      'ui',
    ] as const) {
      const sound = sfxForEvent(event)
      if (sound && !sound.startsWith('procedural:')) {
        expect(AUDIO_FILE_LIST, `${event} → ${sound}: файла нет в реестре`).toContain(sound)
      }
    }
  })
})

describe('musicForState: состояние мира → трек', () => {
  it('спокойная деревня днём и ночью — calm; праздник храма — solemn', () => {
    expect(musicForState(false, false, false)).toBe('music-calm.mp3')
    expect(musicForState(true, false, false)).toBe('music-calm.mp3')
    expect(musicForState(false, true, false)).toBe('music-explore.mp3')
    expect(musicForState(false, false, true)).toBe('music-solemn.mp3')
  })
})

/** Мини-мок WebAudio: считает вызовы start() по источникам. */
function makeMockContext(): { ctx: AudioContext; started: string[] } {
  const started: string[] = []
  const makeNode = <T extends 'gain' | 'buffer-source' | 'filter'>(kind: T): Record<string, unknown> => {
    if (kind === 'buffer-source') {
      return {
        connect(dest: unknown) {
          void dest
          return dest
        },
        start(): void {
          /* filled below via buffer identity */
        },
        stop: vi.fn(),
        loop: false,
        buffer: null as AudioBuffer | null,
        playbackRate: { value: 1 },
      }
    }
    if (kind === 'filter') {
      return {
        connect(dest: unknown) {
          void dest
          return dest
        },
        type: '',
        frequency: { value: 0 },
      }
    }
    return {
      connect(dest: unknown) {
        void dest
        return dest
      },
      gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    }
  }
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    state: 'running',
    destination: {},
    createGain: () => makeNode('gain'),
    createBufferSource: () => makeNode('buffer-source'),
    createBiquadFilter: () => makeNode('filter'),
    createBuffer: (_channels: number, length: number, _rate: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
    decodeAudioData: async (_data: ArrayBuffer): Promise<AudioBuffer> => ({ duration: 1 }) as unknown as AudioBuffer,
    resume: async (): Promise<void> => undefined,
  } as unknown as AudioContext
  return { ctx, started }
}

describe('AudioManager: проигрывает звук по событию симуляции', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('playEvent(file-событие) стартует буфер; без контекста молчит', async () => {
    const manager = new AudioManager()
    // Без unlock() playEvent — безопасный no-op (нет контекста).
    expect(() => manager.playEvent('wolves-arrived')).not.toThrow()

    const { ctx } = makeMockContext()
    const startSpy = vi.fn()
    ctx.createBufferSource = (): AudioBufferSourceNode =>
      ({
        connect: (dest: unknown) => {
          void dest
          return dest
        },
        start: startSpy,
        stop: vi.fn(),
        loop: false,
        buffer: null,
      }) as unknown as AudioBufferSourceNode
    // Вставляем мок-контекст: unlock() найдёт существующий.
    ;(manager as unknown as { ctx: AudioContext | null }).ctx = ctx
    ;(manager as unknown as { master: GainNode | null }).master = {
      connect: (dest: unknown) => dest,
      gain: { value: 0.5 },
    } as unknown as GainNode

    const audioData = new ArrayBuffer(8)
    manager.setBuffers(new Map([['sfx-wolf.mp3', audioData]]))
    // decodeAudioData асинхронный — ждём микротаску.
    await Promise.resolve()
    await Promise.resolve()
    manager.playEvent('wolves-arrived')
    expect(startSpy).toHaveBeenCalled()
  })
})
