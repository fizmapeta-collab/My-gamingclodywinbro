/**
 * Copied unchanged from the first game («Осколки Неба»), `src/core/audio.ts`
 * @ main 38c4fed, into god-sim/src/engine as part of the god-sim scaffold
 * (spec art_Bq4aCv5s, §1). The SfxName set keeps the game-one names for now;
 * god-sim events map onto them in later parts.
 * origin: fizmapeta-collab/My-gamingclodywinbro src/core/audio.ts (main@38c4fed)
 */

/**
 * Procedural WebAudio: music and SFX synthesized at runtime, no audio files.
 * The AudioContext is created lazily on first user gesture (mobile browsers
 * suspend it until then).
 */

type SfxName = 'attack' | 'hit' | 'dash' | 'hurt' | 'boss' | 'shard' | 'ui'

export class AudioManager {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicTimer: number | null = null
  private musicStep = 0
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
      case 'dash':
        this.tone(440, 0.15, 'sine', 0.15)
        this.tone(660, 0.15, 'sine', 0.1, 0.05)
        break
      case 'hurt':
        this.tone(90, 0.25, 'sawtooth', 0.25)
        break
      case 'boss':
        this.tone(55, 0.6, 'sawtooth', 0.3)
        this.tone(58, 0.6, 'sawtooth', 0.3, 0.02)
        break
      case 'shard':
        this.tone(880, 0.2, 'sine', 0.2)
        this.tone(1320, 0.3, 'sine', 0.15, 0.1)
        break
      case 'ui':
        this.tone(520, 0.06, 'sine', 0.12)
        break
    }
  }

  /** Simple procedural loop: a slow minor arpeggio as ambient music. */
  startMusic(): void {
    if (!this.ctx || this.musicTimer !== null) return
    const scale = [220, 261.63, 293.66, 329.63, 392, 440]
    this.musicTimer = window.setInterval(() => {
      if (!this.enabled) return
      const note = scale[this.musicStep % scale.length]
      if (note !== undefined) {
        this.tone(note, 1.2, 'triangle', 0.06)
        if (this.musicStep % 4 === 0) this.tone(note / 2, 2, 'sine', 0.08)
      }
      this.musicStep += 1
    }, 900)
  }

  stopMusic(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer)
      this.musicTimer = null
    }
  }
}
