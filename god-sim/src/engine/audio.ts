/**
 * Copied from the first game («Осколки Неба», src/core/audio.ts, main
 * 38c4fed) and extended for god-sim part 4 (spec art_Bq4aCv5s §4): CC0
 * file loops for music (calm / explore / solemn) and day-night ambience,
 * file SFX on simulation events, procedural fallbacks where no CC0 file
 * exists (thunder crack, blessing chime). The context is created lazily
 * on the first user gesture (mobile autoplay policies).
 * origin: fizmapeta-collab/My-gamingclodywinbro src/core/audio.ts (main@38c4fed)
 */

/** Simulation events that carry sound (wired in main.ts from occurrences). */
export type SimSoundEvent =
  | 'wolves-arrived'
  | 'wolf-kill'
  | 'villager-died'
  | 'building-complete'
  | 'era-up'
  | 'blessing'
  | 'lightning'
  | 'faith-boost'
  | 'ui'

/**
 * Event → sound mapping. Pure: the test asserts the mapping, the runtime
 * plays it. Returns a registered audio file key, or a 'procedural:*' name
 * synthesized on the spot, or null (no sound).
 */
export function sfxForEvent(event: SimSoundEvent): string | null {
  switch (event) {
    case 'wolves-arrived':
      return 'sfx-wolf.mp3'
    case 'wolf-kill':
      return 'procedural:attack'
    case 'villager-died':
      return 'sfx-death.ogg'
    case 'building-complete':
      return 'sfx-chop.ogg'
    case 'era-up':
      return 'procedural:fanfare'
    case 'blessing':
      return 'procedural:chime'
    case 'lightning':
      return 'procedural:thunder'
    case 'faith-boost':
      return 'sfx-faith.ogg'
    case 'ui':
      return 'sfx-ui.ogg'
  }
}

/** Music selection: pure state → track (calm village / explore / solemn). */
export function musicForState(isNight: boolean, exploring: boolean, solemn: boolean): 'music-calm.mp3' | 'music-explore.mp3' | 'music-solemn.mp3' {
  if (solemn) return 'music-solemn.mp3'
  if (exploring) return 'music-explore.mp3'
  if (isNight) return 'music-calm.mp3'
  return 'music-calm.mp3'
}

type SfxName = 'attack' | 'hit' | 'dash' | 'hurt' | 'boss' | 'shard' | 'ui'

export class AudioManager {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicTimer: number | null = null
  private musicStep = 0
  private readonly buffers = new Map<string, AudioBuffer>()
  private musicSource: AudioBufferSourceNode | null = null
  private musicGain: GainNode | null = null
  private ambienceDay: { source: AudioBufferSourceNode; gain: GainNode } | null = null
  private ambienceNight: { source: AudioBufferSourceNode; gain: GainNode } | null = null
  private currentMusic: string | null = null
  private nightMode = false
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
    // Ambience starts with the context; crossfaded by setNight().
    this.startAmbience()
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (this.master) this.master.gain.value = on ? 0.5 : 0
  }

  /** Decoded asset buffers from the asset registry bundle. */
  setBuffers(buffers: Map<string, ArrayBuffer>): void {
    if (!this.ctx) return
    for (const [name, data] of buffers) {
      if (this.buffers.has(name)) continue
      void this.ctx.decodeAudioData(data.slice(0)).then(
        (audio) => this.buffers.set(name, audio),
        (err: unknown) => console.warn(`audio: не декодировался ${name}`, err),
      )
    }
  }

  /** Plays a registered file buffer; silent no-op without it. */
  private playFile(file: string, volume = 0.9, loop = false): void {
    if (!this.ctx || !this.master || !this.enabled) return
    const buffer = this.buffers.get(file)
    if (!buffer) return
    const source = this.ctx.createBufferSource()
    const gain = this.ctx.createGain()
    gain.gain.value = volume
    source.buffer = buffer
    source.loop = loop
    source.connect(gain).connect(this.master)
    source.start()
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

  /** White-noise burst shaped into a thunder crack. */
  private thunder(): void {
    if (!this.ctx || !this.master || !this.enabled) return
    const duration = 1.6
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * duration, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) {
      const decay = Math.pow(1 - i / data.length, 2.2)
      data[i] = (Math.random() * 2 - 1) * decay
    }
    const source = this.ctx.createBufferSource()
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 400
    const gain = this.ctx.createGain()
    gain.gain.value = 0.6
    source.buffer = buffer
    source.connect(filter).connect(gain).connect(this.master)
    source.start()
  }

  /** Bright ascending chime for blessings. */
  private chime(): void {
    this.tone(660, 0.3, 'sine', 0.18)
    this.tone(880, 0.4, 'sine', 0.16, 0.12)
    this.tone(1320, 0.6, 'sine', 0.14, 0.26)
  }

  /** Short solemn fanfare for era transitions. */
  private fanfare(): void {
    this.tone(392, 0.3, 'triangle', 0.2)
    this.tone(523, 0.3, 'triangle', 0.2, 0.18)
    this.tone(659, 0.6, 'triangle', 0.22, 0.36)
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

  /** Plays the sound mapped to a simulation event. */
  playEvent(event: SimSoundEvent): void {
    const sound = sfxForEvent(event)
    if (!sound) return
    if (sound.startsWith('procedural:')) {
      const name = sound.slice('procedural:'.length)
      if (name === 'thunder') this.thunder()
      else if (name === 'chime') this.chime()
      else if (name === 'fanfare') this.fanfare()
      else this.play(name as SfxName)
      return
    }
    this.playFile(sound)
  }

  /** Crossfades the music loop (same file → no restart). */
  setMusic(file: 'music-calm.mp3' | 'music-explore.mp3' | 'music-solemn.mp3'): void {
    if (!this.ctx || !this.master) return
    if (this.currentMusic === file && this.musicSource) return
    const buffer = this.buffers.get(file)
    if (!buffer) return
    const now = this.ctx.currentTime
    if (this.musicGain) {
      this.musicGain.gain.linearRampToValueAtTime(0.0001, now + 1.2)
      const old = this.musicSource
      window.setTimeout(() => old?.stop(), 1400)
    }
    const source = this.ctx.createBufferSource()
    const gain = this.ctx.createGain()
    source.buffer = buffer
    source.loop = true
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.35, now + 1.6)
    source.connect(gain).connect(this.master)
    source.start()
    this.musicSource = source
    this.musicGain = gain
    this.currentMusic = file
  }

  /** Day/night ambience crossfade (birds ↔ crickets/rain). */
  setNight(isNight: boolean): void {
    if (this.nightMode === isNight) return
    this.nightMode = isNight
    const day = this.ambienceDay
    const night = this.ambienceNight
    if (!this.ctx) return
    const now = this.ctx.currentTime
    if (day) day.gain.gain.linearRampToValueAtTime(isNight ? 0.03 : 0.3, now + 3)
    if (night) night.gain.gain.linearRampToValueAtTime(isNight ? 0.3 : 0.03, now + 3)
  }

  private startAmbience(): void {
    if (!this.ctx || !this.master) return
    const dayBuffer = this.buffers.get('ambience-day.mp3')
    const nightBuffer = this.buffers.get('ambience-night-rain.ogg')
    if (dayBuffer) this.ambienceDay = this.startLoop(dayBuffer, this.nightMode ? 0.03 : 0.3)
    if (nightBuffer) this.ambienceNight = this.startLoop(nightBuffer, this.nightMode ? 0.3 : 0.03)
  }

  private startLoop(buffer: AudioBuffer, volume: number): { source: AudioBufferSourceNode; gain: GainNode } {
    const ctx = this.ctx as AudioContext
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = buffer
    source.loop = true
    gain.gain.value = volume
    source.connect(gain).connect(this.master as GainNode)
    source.start()
    return { source, gain }
  }

  /** Simple procedural loop kept as fallback before buffers load. */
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
