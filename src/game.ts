import * as THREE from 'three'
import { AudioManager } from './core/audio'
import { TouchController } from './core/input'
import { SaveManager } from './core/save'
import { GameState } from './core/gameState'
import { VoiceOver, loadVoicePref, saveVoicePref } from './core/voice'
import { loadChapter, cutsceneAfterChapter, FINAL_CHAPTER } from './world/chapterLoader'
import type { Chapter, ChapterHooks } from './world/chapter'
import {
  CutscenePlayer,
  FINAL_SCRIPT,
  INTRO_SCRIPT,
  TURNING_POINT_SCRIPT,
} from './cutscene/cutscene'
import type { CutsceneScript } from './cutscene/cutscene'
import { UI } from './ui/ui'
import { createSceneComposer, type SceneComposer } from './world/postprocessing'
import { CombatVfx, cappedDpr, selectPerfProfile, type PerfProfile } from './world/vfx'
import { setSharedAssetLibrary, type AssetLibrary } from './world/assetLibrary'

/**
 * Game: owns the render loop, wires core state, world, input and UI together.
 * Pause is a true stop-frame: the sim tick is skipped entirely while paused.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer
  private readonly camera: THREE.PerspectiveCamera
  private readonly clock = new THREE.Clock()
  private chapter: Chapter | null = null
  private chapterNumber = 0
  private composer: SceneComposer | null = null
  private yaw = 0
  private pitch = 0.35
  private cutscene: CutscenePlayer | null = null
  /** Public so boot can wire DOM pointer events to it. */
  readonly touch: TouchController
  private readonly moveDir = { x: 0, y: 0 }
  private readonly audio = new AudioManager()
  private readonly vfx: CombatVfx
  private readonly voice = new VoiceOver()
  private readonly perf: PerfProfile
  private rafId = 0
  private disposed = false

  constructor(
    private readonly state: GameState,
    private readonly ui: UI,
    container: HTMLElement,
  ) {
    // Perf profile: touch-first devices (phones, incl. the Capacitor
    // WebView) get capped DPR, no SSAO, half-res bloom and plain PCF shadows.
    this.perf = selectPerfProfile(
      typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
      typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
      typeof navigator !== 'undefined' ? navigator.userAgent : '',
    )
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(cappedDpr(window.devicePixelRatio, this.perf.dprCap))
    this.renderer.setSize(window.innerWidth, window.innerHeight)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = this.perf.softShadows
      ? THREE.PCFSoftShadowMap
      : THREE.PCFShadowMap
    container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200)

    this.vfx = new CombatVfx(this.camera, ui)

    this.touch = new TouchController({
      onMove: (dir) => { this.moveDir.x = dir.x; this.moveDir.y = dir.y },
      onCamera: (yawDelta, pitchDelta) => {
        this.yaw += yawDelta
        this.pitch = Math.max(0.05, Math.min(1.2, this.pitch + pitchDelta))
      },
    })

    // Action buttons dispatch straight to the combat methods. The game
    // outlives boot()'s local scope, so expose them via the public accessors
    // (attackButton etc.) rather than routing through the UICallbacks layer.
    const press = (fn: () => void) => (e: PointerEvent): void => {
      e.preventDefault()
      fn()
    }
    ui.attackButtonElement.addEventListener('pointerdown', press(() => this.doAttack()))
    ui.dashButtonElement.addEventListener('pointerdown', press(() => this.doDash()))
    ui.abilityButtonElement.addEventListener('pointerdown', press(() => this.doAbility()))

    window.addEventListener('resize', this.onResize)
    window.addEventListener('orientationchange', this.onResize)
    this.loop()
  }

  private onResize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    this.renderer.setSize(w, h)
    this.composer?.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.ui.setOrientation(h > w)
  }

  private buildChapter(): void {
    const n = this.state.run.chapter
    if (this.chapter && this.chapterNumber === n) return
    this.chapter = loadChapter(n, this.makeHooks(), this.camera)
    this.chapterNumber = n
    this.chapter.scene.add(this.vfx.group)
    this.vfx.reset()
    this.composer?.dispose()
    this.composer = createSceneComposer(this.renderer, this.chapter.scene, this.camera, this.perf)
  }

  private makeHooks(): ChapterHooks {
    return {
      vfx: this.vfx,
      onPlayerHit: (damage) => {
        this.state.applyDamage(damage)
        this.audio.play('hurt')
        this.ui.setHealth(this.state.run.health, this.state.run.maxHealth)
        this.vfx.shake(0.25, 0.2)
      },
      onProgress: (label, current, total) => this.ui.setProgress(label, current, total),
      onBossAppeared: (name) => this.ui.setBossName(name),
      onBossHp: (hp, max) => this.ui.setBossHp(hp, max),
      onBossDefeated: () => {
        this.ui.hideBossBar()
        this.state.collectShard()
        this.state.persist()
        this.audio.play('shard')
        this.playPostChapterCutscene()
      },
      onShardCollected: () => {},
    }
  }

  /**
   * After a chapter's boss: the scripted scene if there is one, then the run
   * advances to the next chapter. The final chapter's scene leads into the
   * credits instead.
   */
  private playPostChapterCutscene(): void {
    const script = cutsceneAfterChapter(this.chapterNumber)
    if (script && this.chapterNumber === FINAL_CHAPTER) {
      this.startCutscene(script, () => this.state.winGame())
      return
    }
    if (!script) {
      this.state.advanceChapter()
      this.state.winChapter()
      return
    }
    this.startCutscene(script, () => {
      this.state.advanceChapter()
      this.state.winChapter()
    })
  }

  /** Starts playback; `onDone` decides what follows the last subtitle. */
  private startCutscene(script: CutsceneScript, onDone: () => void): void {
    this.cutscene = new CutscenePlayer({
      onStep: (step) => {
        this.ui.showCutsceneStep(step.speaker, step.text)
        this.voice.speak(step.speaker, step.text)
      },
      onDone: () => {
        this.ui.hideCutsceneBar()
        this.voice.cancel()
        this.cutscene = null
        onDone()
      },
    })
    this.cutscene.play(script)
  }

  /** Menu toggle: switches the voice-over and persists the preference. */
  setVoiceEnabled(on: boolean): void {
    this.voice.enabled = on
    if (!on) this.voice.cancel()
    saveVoicePref(on)
  }

  /** Silence the current line (pause, interruption). */
  cancelVoice(): void {
    this.voice.cancel()
  }

  /** Sword swing: sound and chapter-level damage to the nearest enemy. */
  doAttack(): void {
    if (this.state.phase !== 'playing' || !this.chapter) return
    this.audio.play('attack')
    this.chapter.attack()
  }

  /** Dash: a quick lunge in the facing direction. */
  doDash(): void {
    if (this.state.phase !== 'playing' || !this.chapter) return
    if (!this.chapter.player.canDash()) return
    this.chapter.player.startDash()
    this.chapter.player.playDash()
    this.audio.play('dash')
    this.vfx.dashVortex(this.chapter.player.root.position)
    // Dash: a quick lunge in the facing direction.
    const lunge = 3
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    this.chapter.player.root.position.addScaledVector(forward, lunge)
  }

  /** Magic burst: glow plus the chapter's area attack. */
  doAbility(): void {
    if (this.state.phase !== 'playing' || !this.chapter) return
    this.audio.play('boss')
    this.chapter.player.abilityGlow()
    this.chapter.ability()
  }

  private loop = (): void => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)
    const dt = Math.min(this.clock.getDelta(), 0.1)

    if (this.cutscene) {
      this.cutscene.tick(dt)
    } else if (this.state.phase === 'playing' && this.chapter) {
      // Hit-stop freezes the sim; camera shake runs on real time.
      this.vfx.cameraFx.tick(dt)
      const scaled = dt * this.vfx.cameraFx.timeScale
      this.chapter.tick(scaled, this.moveDir, this.yaw)
      this.vfx.tick(scaled)
      this.updateCamera()
    }

    if (this.chapter) {
      if (this.composer) this.composer.render()
      else this.renderer.render(this.chapter.scene, this.camera)
    }
  }

  /** Tap on the subtitle bar: skip the whole scene (mobile-friendly). */
  advanceCutscene(): void {
    this.cutscene?.skip()
  }

  /** QA affordance: plays a named cutscene over the current scene. */
  playCutscene(id: string): void {
    if (id === 'turning-point') {
      this.startCutscene(TURNING_POINT_SCRIPT, () => this.state.winChapter())
    } else if (id === 'intro') {
      this.startCutscene(INTRO_SCRIPT, () => {})
    } else if (id === 'final') {
      // Same post-boss path as the real finale: the scene ends in the credits.
      this.startCutscene(FINAL_SCRIPT, () => this.state.winGame())
    }
  }

  /**
   * A brand-new run opens with the intro cutscene (per the spec), then the
   * first chapter. QA deep links (?chapter=N) start chapters directly.
   */
  beginNewRun(): void {
    this.startCutscene(INTRO_SCRIPT, () => {
      if (this.state.phase === 'playing') this.startChapter()
    })
    // The chapter must exist under the cutscene so its scene renders behind
    // the subtitles.
    this.buildChapter()
  }

  private updateCamera(): void {
    if (!this.chapter) return
    const target = this.chapter.player.root.position
    const dist = 9
    const camPos = new THREE.Vector3(
      target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * dist,
      target.y + Math.sin(this.pitch) * dist + 2,
      target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * dist,
    )
    this.camera.position.lerp(camPos, 0.15)
    this.camera.position.x += this.vfx.cameraFx.offsetX
    this.camera.position.y += this.vfx.cameraFx.offsetY
    this.camera.lookAt(target.x, target.y + 1.5, target.z)
  }

  startChapter(): void {
    this.buildChapter()
    this.chapter?.startWaves()
    this.ui.setHealth(this.state.run.health, this.state.run.maxHealth)
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    this.audio.stopMusic()
    this.composer?.dispose()
    window.removeEventListener('resize', this.onResize)
    window.removeEventListener('orientationchange', this.onResize)
    this.renderer.dispose()
  }
}

/** Boot: wire state, UI, audio and the game together over loaded assets. */
export function boot(container: HTMLElement, library: AssetLibrary): Game {
  // Entities build characters from the shared library by default.
  setSharedAssetLibrary(library)

  const saveManager = new SaveManager()
  const state = new GameState(saveManager)
  const audio = new AudioManager()

  const ui = new UI({
    onContinue: () => {
      audio.unlock()
      audio.startMusic()
      if (state.continueGame()) game.startChapter()
    },
    onNewGame: () => {
      audio.unlock()
      audio.startMusic()
      state.newGame()
      game.startChapter()
    },
    onResume: () => state.resume(),
    onToggleSound: (enabled) => audio.setEnabled(enabled),
    onToggleVoice: (enabled) => game.setVoiceEnabled(enabled),
    onToMenu: () => state.toMenu(),
    onRespawn: () => state.respawnAtCheckpoint(),
    onPause: () => {
      state.pause()
      game.cancelVoice()
      ui.showPaused()
    },
    onCutsceneAdvance: () => game.advanceCutscene(),
    onCreditsToMenu: () => {
      ui.hideCredits()
      state.toMenu()
    },
  })

  const game = new Game(state, ui, container)

  // QA affordance: ?chapter=N starts a new run at chapter N; ?cutscene=<id>
  // plays that cutscene immediately (used by tests and screenshots).
  const params = new URLSearchParams(window.location.search)
  const qaChapter = Number.parseInt(params.get('chapter') ?? '', 10)
  const qaCutscene = params.get('cutscene')

  // UI follows the state machine: one listener drives all panel visibility.
  state.onPhaseChange((phase) => {
    switch (phase) {
      case 'menu':
        ui.showMenu()
        ui.setHasSave(state.hasSave())
        break
      case 'playing':
        ui.showPlaying()
        ui.setHealth(state.run.health, state.run.maxHealth)
        break
      case 'paused':
        ui.showPaused()
        break
      case 'dead':
        ui.showDead()
        break
      case 'victory':
        ui.showMenu()
        ui.setHasSave(state.hasSave())
        break
      case 'credits':
        ui.showCredits()
        break
    }
  })

  ui.setHasSave(state.hasSave())
  ui.showMenu()
  ui.setOrientation(window.innerHeight > window.innerWidth)
  // The voice preference is read once and applied to both the Game (voice
  // playback) and the UI (menu toggle state).
  const voiceEnabled = loadVoicePref()
  ui.setVoiceEnabled(voiceEnabled)
  game.setVoiceEnabled(voiceEnabled)

  // QA deep links: play the requested cutscene without manual progression.
  if (qaCutscene === 'turning-point') {
    state.newGame()
    game.startChapter()
    game.playCutscene('turning-point')
  } else if (qaCutscene === 'final') {
    state.newGame()
    state.setChapter(FINAL_CHAPTER)
    game.startChapter()
    game.playCutscene('final')
  } else if (qaCutscene === 'intro') {
    state.newGame()
    game.startChapter()
    game.playCutscene('intro')
  } else if (Number.isInteger(qaChapter) && qaChapter >= 1) {
    state.newGame()
    state.setChapter(qaChapter)
    game.startChapter()
  } else {
    // A fresh start without QA params plays the intro (skip below with
    // ?skipIntro=1 for headless checks).
    state.newGame()
    if (params.get('skipIntro') === '1') game.startChapter()
    else game.beginNewRun()
  }

  // Touch wiring: joystick zone on the left, camera zone on the right half
  // of the screen. Knob follows the drag while the move pointer is active.
  const knob = ui.knobElement
  const joystickEl = ui.joystickElement
  let movePointerId: number | null = null

  const setKnob = (dx: number, dy: number): void => {
    const len = Math.hypot(dx, dy)
    const max = 34
    const scale = len > max ? max / len : 1
    knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`
  }

  const zoneFor = (x: number): 'move' | 'camera' =>
    x < window.innerWidth / 2 ? 'move' : 'camera'

  window.addEventListener('pointerdown', (e) => {
    audio.unlock()
    if (state.phase !== 'playing') return
    const target = e.target as HTMLElement
    if (target.closest('button') || target.closest('.panel')) return
    const zone = target.closest('.joystick') ? 'move' : zoneFor(e.clientX)
    if (zone === 'move') movePointerId = e.pointerId
    game.touch.pointerDown(e.pointerId, e.clientX, e.clientY, zone)
  })
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId === movePointerId) {
      const rect = joystickEl.getBoundingClientRect()
      setKnob(e.clientX - (rect.left + rect.width / 2), e.clientY - (rect.top + rect.height / 2))
    }
    game.touch.pointerMove(e.pointerId, e.clientX, e.clientY)
  })
  const release = (e: PointerEvent): void => {
    if (e.pointerId === movePointerId) {
      movePointerId = null
      setKnob(0, 0)
    }
    game.touch.pointerUp(e.pointerId)
  }
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)

  return game
}
