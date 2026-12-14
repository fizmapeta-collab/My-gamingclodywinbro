import { createInitialSave, type GamePhase, type SaveData } from './types'
import type { SaveManager } from './save'

/** Listeners notified on every phase transition. */
export type PhaseListener = (phase: GamePhase, previous: GamePhase) => void

/**
 * Owns the authoritative game state: phase, current run data, and the
 * autosave policy (start of chapter, after boss).
 */
export class GameState {
  phase: GamePhase = 'menu'
  run: SaveData = createInitialSave()
  private readonly listeners = new Set<PhaseListener>()

  constructor(private readonly saveManager: SaveManager) {}

  onPhaseChange(listener: PhaseListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private setPhase(phase: GamePhase): void {
    if (this.phase === phase) return
    const previous = this.phase
    this.phase = phase
    this.listeners.forEach((l) => l(phase, previous))
  }

  hasSave(): boolean {
    return this.saveManager.load() !== null
  }

  /** Starts a fresh run, discarding any existing save. */
  newGame(): void {
    this.run = createInitialSave()
    this.saveManager.clear()
    this.persist()
    this.setPhase('playing')
  }

  /** Resumes from the stored autosave; falls back to a new run when absent. */
  continueGame(): boolean {
    const loaded = this.saveManager.load()
    if (!loaded) return false
    this.run = loaded
    this.setPhase('playing')
    return true
  }

  pause(): void {
    if (this.phase === 'playing') this.setPhase('paused')
  }

  resume(): void {
    if (this.phase === 'paused') this.setPhase('playing')
  }

  die(): void {
    if (this.phase === 'playing') this.setPhase('dead')
  }

  /** Death returns to the checkpoint: health restored, enemies reset by the world. */
  respawnAtCheckpoint(): void {
    this.run = { ...this.run, health: this.run.maxHealth }
    this.setPhase('playing')
  }

  winChapter(): void {
    this.persist()
    this.setPhase('victory')
  }

  /** The final boss has fallen: the credits follow the final cutscene. */
  winGame(): void {
    this.persist()
    this.setPhase('credits')
  }

  /** Moves the run to the next chapter and autosaves at its start. */
  advanceChapter(): void {
    this.run = { ...this.run, chapter: this.run.chapter + 1 }
    this.persist()
  }

  /** QA affordance: jumps the current run to a chapter (URL ?chapter=N). */
  setChapter(n: number): void {
    if (n >= 1) this.run = { ...this.run, chapter: n }
  }

  toMenu(): void {
    this.persist()
    this.setPhase('menu')
  }

  applyDamage(amount: number): void {
    if (this.phase !== 'playing' || amount <= 0) return
    this.run = { ...this.run, health: Math.max(0, this.run.health - amount) }
    if (this.run.health === 0) this.die()
  }

  heal(amount: number): void {
    if (amount <= 0) return
    this.run = { ...this.run, health: Math.min(this.run.maxHealth, this.run.health + amount) }
  }

  collectShard(): void {
    this.run = { ...this.run, collectedShards: this.run.collectedShards + 1 }
  }

  /** Autosave at chapter start and after bosses — the spec's save policy. */
  persist(): void {
    this.run = { ...this.run, savedAt: Date.now() }
    this.saveManager.save(this.run)
  }
}
