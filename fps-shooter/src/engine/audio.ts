/**
 * Copied from god-sim/src/engine (`audio.ts`) and reduced to the Этап-0
 * stub the fps-shooter brief asks for: the AudioManager shell stays, the
 * sim-event map is empty until the audio stage of spec art_08v4uNOl.
 * origin: fizmapeta-collab/My-gamingclodywinbro src/core/audio.ts (main@38c4fed)
 *   → god-sim/src/engine/audio.ts (main@8112ca5)
 *   → fps-shooter/src/engine/audio.ts (Этап-0 stub)
 */

/**
 * Sim events that will carry sound. Deliberately empty at Этап-0 — the
 * mapping function below stays exhaustive over this union, so adding the
 * first event forces the wiring point to show up in the typechecker.
 */
export type SimSoundEvent = never

/**
 * Event → sound mapping. Empty stub: no event has a sound yet.
 * Returns a registered audio file key, or a 'procedural:*' name
 * synthesized on the spot, or null (no sound).
 */
export function sfxForEvent(_event: SimSoundEvent): string | null {
  return null
}

type SfxName =
  | 'attack'
  | 'hit'
  | 'hurt'
  | 'reload'
  | 'weapon-switch'
  | 'ui'
  | 'footstep'
  | 'headshot'
  | 'victory'
  | 'defeat'
  | 'purchase'
  | 'case-open'
  | 'respawn'

/**
 * Procedural manager: gesture-unlock shell, synthesized SFX for the
 * Этап-3 sound set, and a looped menu theme. Sampled buffers arrive if
 * a CC0 pack is adopted later.
 */
export class AudioManager {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  enabled = true

  /** Must be called from a user gesture (tap) to satisfy autoplay policies. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    const Ctor = window.AudioContext
    if (!Ctor) return
    this.ctx = new Ctor()
    this.master = this.ctx.createGain()
    this.master.gain.value = this.enabled ? 0.5 : 0
    this.master.connect(this.ctx.destination)
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (this.master) this.master.gain.value = on ? 0.5 : 0
  }

  private tone(freq: number, duration: number, type: OscillatorType, gain: number, when = 0): void {
    if (!this.ctx || !this.master || !this.enabled) return
    const t = this.ctx.currentTime + when
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t)
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + duration)
    osc.connect(g).connect(this.master)
    osc.start(t)
    osc.stop(t + duration + 0.05)
  }

  play(name: SfxName): void {
    if (!this.ctx || !this.enabled) return
    switch (name) {
      case 'attack':
        this.tone(220, 0.08, 'square', 0.15)
        break
      case 'hit':
        this.tone(110, 0.12, 'sawtooth', 0.2)
        break
      case 'hurt':
        this.tone(90, 0.25, 'sawtooth', 0.25)
        break
      case 'reload':
        this.tone(160, 0.1, 'triangle', 0.18)
        this.tone(240, 0.1, 'triangle', 0.15, 0.15)
        break
      case 'weapon-switch':
        this.tone(520, 0.07, 'sine', 0.14)
        this.tone(660, 0.07, 'sine', 0.12, 0.08)
        break
      case 'ui':
        this.tone(520, 0.06, 'sine', 0.12)
        break
      case 'footstep':
        this.tone(70 + Math.random() * 20, 0.07, 'triangle', 0.08)
        break
      case 'headshot':
        this.tone(880, 0.09, 'sine', 0.2)
        this.tone(1320, 0.12, 'sine', 0.15, 0.06)
        break
      case 'victory':
        this.tone(440, 0.15, 'sine', 0.2)
        this.tone(554, 0.15, 'sine', 0.2, 0.15)
        this.tone(659, 0.3, 'sine', 0.22, 0.3)
        break
      case 'defeat':
        this.tone(330, 0.2, 'sine', 0.18)
        this.tone(262, 0.35, 'sine', 0.18, 0.2)
        break
      case 'purchase':
        this.tone(660, 0.08, 'sine', 0.16)
        this.tone(880, 0.12, 'sine', 0.16, 0.09)
        break
      case 'case-open':
        this.tone(392, 0.1, 'triangle', 0.16)
        this.tone(523, 0.1, 'triangle', 0.16, 0.12)
        this.tone(784, 0.2, 'triangle', 0.2, 0.24)
        break
      case 'respawn':
        this.tone(294, 0.1, 'sine', 0.14)
        this.tone(440, 0.14, 'sine', 0.14, 0.1)
        break
    }
  }

  // ── Procedural menu music: a slow desert-scale arpeggio loop ──

  private musicTimer: number | null = null
  private musicStep = 0

  /** Five-note phrase over a droning root; Hz per step. */
  private static readonly MUSIC_PHRASE = [220, 261.6, 233.1, 174.6, 196] as const

  private scheduleMusicChunk(): void {
    if (!this.ctx || !this.master) return
    const t0 = this.ctx.currentTime + 0.1
    for (let i = 0; i < 4; i += 1) {
      const freq = AudioManager.MUSIC_PHRASE[this.musicStep % AudioManager.MUSIC_PHRASE.length] ?? 220
      const t = t0 + i * 0.55
      const osc = this.ctx.createOscillator()
      const g = this.ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, t)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.045, t + 0.08)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
      osc.connect(g).connect(this.master)
      osc.start(t)
      osc.stop(t + 0.55)
      this.musicStep += 1
    }
  }

  /** Starts (or restarts) the looped menu theme. No-op without an AudioContext. */
  startMusic(): void {
    if (!this.ctx || this.musicTimer !== null) return
    this.scheduleMusicChunk()
    this.musicTimer = window.setInterval(() => this.scheduleMusicChunk(), 2100)
  }

  stopMusic(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer)
      this.musicTimer = null
    }
  }

  /** Plays the sound mapped to a simulation event (no-op while the map is empty). */
  playEvent(_event: SimSoundEvent): void {}
}
