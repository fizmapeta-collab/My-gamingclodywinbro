import { describe, it, expect } from 'vitest'
import { Chapter4 } from '../src/world/chapter4'
import type { ChapterHooks } from '../src/world/chapter'
import * as THREE from 'three'

const noopHooks: ChapterHooks = {
  onPlayerHit: () => {},
  onProgress: () => {},
  onBossAppeared: () => {},
  onBossHp: () => {},
  onBossDefeated: () => {},
  onShardCollected: () => {},
}

function makeChapter(hooks: ChapterHooks = noopHooks): Chapter4 {
  return new Chapter4(hooks, new THREE.PerspectiveCamera(60, 1, 0.1, 100))
}

describe('Chapter 4 «Тишина»', () => {
  it('waves of the drowned end at the Abyss Voice mini-boss', () => {
    const ch = makeChapter()
    expect(ch.currentWave).toBe(0)
    ch.startWaves()
    expect(ch.currentWave).toBe(1)
    expect(ch.bossActive).toBe(false)
  })

  it('floor traps damage the player standing on them, then recharge', () => {
    const hits: number[] = []
    const ch = makeChapter({ ...noopHooks, onPlayerHit: (d) => hits.push(d) })
    // The first main-road trap sits at (0, ~0.9, -8).
    ch.player.root.position.set(0, 0.9, -8)
    ch.tick(0.05, { x: 0, y: 0 }, 0)
    expect(hits).toContain(15)
    // Standing still: the trap is recharging, no repeat within the window.
    const afterFirst = hits.length
    ch.tick(0.5, { x: 0, y: 0 }, 0)
    expect(hits.length).toBe(afterFirst)
  })

  it('the flood itself wears the player down', () => {
    const hits: number[] = []
    const ch = makeChapter({ ...noopHooks, onPlayerHit: (d) => hits.push(d) })
    // Below the water line, away from any platform or trap.
    ch.player.root.position.set(20, -3, 20)
    ch.tick(0.1, { x: 0, y: 0 }, 0)
    expect(hits.some((d) => d > 0 && d < 1)).toBe(true)
  })

  it('the hidden path is a trap-free detour behind the facade', () => {
    // Walk the whole hidden route: no trap damage, only platforming.
    const hits: number[] = []
    const ch = makeChapter({ ...noopHooks, onPlayerHit: (d) => hits.push(d) })
    const route: readonly (readonly [number, number])[] = [
      [-7, -6],
      [-10.5, -11],
      [-8, -16],
      [-11, -21],
      [-8, -27],
    ]
    for (const [x, z] of route) {
      ch.player.root.position.set(x, 3, z)
      ch.tick(0.05, { x: 0, y: 0 }, 0)
    }
    expect(hits).toEqual([])
  })
})
