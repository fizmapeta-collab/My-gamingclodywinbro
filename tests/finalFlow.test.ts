import { describe, it, expect } from 'vitest'
import { GameState } from '../src/core/gameState'
import { SaveManager } from '../src/core/save'
import { createInitialSave } from '../src/core/types'
import { loadChapter, cutsceneAfterChapter, FINAL_CHAPTER } from '../src/world/chapterLoader'
import { CutscenePlayer, FINAL_SCRIPT, INTRO_SCRIPT } from '../src/cutscene/cutscene'
import { CelShadingKit, VoidHeart } from '../src/world/entities'
import { Chapter5 } from '../src/world/chapter5'
import type { ChapterHooks } from '../src/world/chapter'
import * as THREE from 'three'

/** In-memory storage so the state-machine tests never touch localStorage. */
class MemoryStorage implements Storage {
  readonly map = new Map<string, string>()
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

function makeState(): GameState {
  return new GameState(new SaveManager(new MemoryStorage()))
}

/**
 * Plays chapter 5 to the end headlessly: kills every wave and the boss via
 * the chapter's own combat API, with the boss-defeated hook wired through the
 * same cutscene → state path the game uses.
 */
function playChapter5ToCredits(state: GameState): void {
  const hooks: ChapterHooks = {
    onPlayerHit: () => {},
    onProgress: () => {},
    onBossAppeared: () => {},
    onBossHp: () => {},
    onBossDefeated: () => {
      // Exactly the game.ts post-boss path for the final chapter.
      const script = cutsceneAfterChapter(FINAL_CHAPTER)
      expect(script).toBe(FINAL_SCRIPT)
      const player = new CutscenePlayer({ onStep: () => {}, onDone: () => state.winGame() })
      player.play(script!)
      player.skip()
    },
    onShardCollected: () => {},
  }
  const ch = loadChapter(5, hooks, new THREE.PerspectiveCamera(60, 1, 0.1, 200)) as Chapter5
  ch.startWaves()

  // Grind the whole chapter: the player stands on the active ring, enemies
  // close in on their own, attack until the boss falls. Wave gaps and the
  // boss's descent burn off inside the tick below.
  for (let i = 0; i < 2000 && state.phase === 'playing'; i++) {
    ch.player.root.position.set(0, ch.currentRingY, 0)
    ch.tick(0.2, { x: 0, y: 0 }, 0)
    ch.attack()
    ch.tick(1.6, { x: 0, y: 0 }, 0)
  }
}

describe('Final state: boss defeat leads to the credits', () => {
  it('chapter 5 run ends in the credits phase after the Void falls', () => {
    const state = makeState()
    state.newGame()
    expect(state.phase).toBe('playing')
    state.setChapter(FINAL_CHAPTER)

    playChapter5ToCredits(state)

    expect(state.phase).toBe('credits')
  })

  it('the credits do not advance the chapter — the campaign is over', () => {
    const state = makeState()
    state.newGame()
    state.setChapter(FINAL_CHAPTER)
    state.winGame()
    expect(state.run.chapter).toBe(FINAL_CHAPTER)
    expect(state.phase).toBe('credits')
  })
})

describe('Final state: the credits lead back to the menu', () => {
  it('leaving the credits lands in the menu with a save present', () => {
    const state = makeState()
    state.newGame()
    state.winGame()
    state.toMenu()
    expect(state.phase).toBe('menu')
    expect(state.hasSave()).toBe(true)
  })
})

describe('The Void fights in two phases', () => {
  it('flares into phase 2 below half health, without dying', () => {
    const boss = new VoidHeart(new CelShadingKit())
    expect(boss.phase).toBe(1)
    expect(boss.speedScale).toBe(1)

    boss.takeDamage(boss.maxHp / 2 + 1)
    expect(boss.phase).toBe(2)
    expect(boss.hp).toBeGreaterThan(0)
    expect(boss.speedScale).toBe(1.6)
    expect(boss.attackInterval).toBe(0.7)
  })

  it('still dies in phase 2', () => {
    const boss = new VoidHeart(new CelShadingKit())
    expect(boss.takeDamage(boss.maxHp)).toBe(true)
  })
})

describe('Cutscene scripts for the full campaign', () => {
  it('opens every new game with the intro scene', () => {
    expect(INTRO_SCRIPT.id).toBe('intro')
    expect(INTRO_SCRIPT.steps.length).toBeGreaterThanOrEqual(3)
    // The awakening and the keeper's oath are both in the intro.
    const texts = INTRO_SCRIPT.steps.map((s) => s.text).join(' ')
    expect(texts).toContain('Эларион')
    expect(texts).toContain('Смотрители')
  })

  it('the final scene resolves Lira\'s decision before the credits', () => {
    expect(FINAL_SCRIPT.id).toBe('final')
    const last = FINAL_SCRIPT.steps[FINAL_SCRIPT.steps.length - 1]!
    expect(last.text).toContain('вспомнил')
    for (const step of FINAL_SCRIPT.steps) {
      expect(step.duration).toBeGreaterThan(0)
      expect(step.text.length).toBeGreaterThan(0)
    }
  })

  it('the intro plays over the live render and finishes into chapter start', () => {
    const state = makeState()
    state.newGame()
    let started = false
    const player = new CutscenePlayer({
      onStep: () => {},
      onDone: () => {
        if (state.phase === 'playing') started = true
      },
    })
    player.play(INTRO_SCRIPT)
    player.skip()
    expect(started).toBe(true)
  })

  it('initial save points at the first chapter', () => {
    expect(createInitialSave().chapter).toBe(1)
  })
})
