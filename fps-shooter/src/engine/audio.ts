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

type SfxName = 'attack' | 'hit' | 'hurt' | 'reload' | 'weapon-switch' | 'ui'

/**
 * Procedural-only manager: buffers/music/ambience arrive with the audio
 * stage; Этап-0 keeps the gesture-unlock shell and synthesized SFX.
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
    }
  }

  /** Plays the sound mapped to a simulation event (no-op while the map is empty). */
  playEvent(_event: SimSoundEvent): void {}
}
