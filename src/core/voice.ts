/**
 * Cutscene voice-over over the Web Speech API (speechSynthesis): cutscene
 * lines are spoken aloud with a per-character pitch/rate profile. Works
 * offline on Android WebView (system TTS), no audio files, no dependencies.
 */
import { defaultStorage } from './save'

/** Pitch/rate profile of a speaker group. */
export interface VoiceProfile {
  /** SpeechSynthesisUtterance.pitch (0–2): >1 higher/softer, <1 lower. */
  pitch: number
  /** SpeechSynthesisUtterance.rate (0.1–10): <1 slower. */
  rate: number
}

const LYRA_PROFILE: VoiceProfile = { pitch: 1.25, rate: 1.05 }
const BOSS_PROFILE: VoiceProfile = { pitch: 0.75, rate: 0.85 }
const NEUTRAL_PROFILE: VoiceProfile = { pitch: 1, rate: 1 }

const BOSS_SPEAKERS = new Set(['Хранитель Времени', 'Пустота', 'Голос бездны'])

/** Maps a speaker name to their voice profile. Narration ('') is neutral. */
export function voiceProfile(speaker: string): VoiceProfile {
  if (speaker === 'Лира') return LYRA_PROFILE
  if (BOSS_SPEAKERS.has(speaker)) return BOSS_PROFILE
  return NEUTRAL_PROFILE
}

/** Speech synthesis is injected so tests can mock it. */
export type SpeechSynthesisLike = SpeechSynthesis

export class VoiceOver {
  enabled = true
  private readonly synth: SpeechSynthesisLike | null

  constructor(synth?: SpeechSynthesisLike) {
    // typeof guard keeps headless test/DOM-less environments safe.
    this.synth = synth ?? (typeof speechSynthesis !== 'undefined' ? speechSynthesis : null)
  }

  /** Speaks one cutscene line; cancels any voice still talking. */
  speak(speaker: string, text: string): void {
    if (!this.enabled || !this.synth || !text) return
    this.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    const profile = voiceProfile(speaker)
    utterance.pitch = profile.pitch
    utterance.rate = profile.rate
    utterance.volume = 1
    // Voice lists populate asynchronously on Android/Chrome: pick per call,
    // falling back to the system default when no ru voice is installed.
    const ru = this.synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('ru'))
    if (ru) utterance.voice = ru
    utterance.lang = 'ru-RU'
    this.synth.speak(utterance)
  }

  /** Stops the current line; safe to call repeatedly or when nothing speaks. */
  cancel(): void {
    this.synth?.cancel()
  }
}

const VOICE_PREF_KEY = 'shards:voice'

/** Reads the persisted voice preference; on by default. */
export function loadVoicePref(storage: Storage | null = defaultStorage()): boolean {
  return storage?.getItem(VOICE_PREF_KEY) !== '0'
}

/** Persists the voice preference. */
export function saveVoicePref(enabled: boolean, storage: Storage | null = defaultStorage()): void {
  storage?.setItem(VOICE_PREF_KEY, enabled ? '1' : '0')
}
