import { describe, it, expect } from 'vitest'
import { isChapterAvailable, loadChapter, cutsceneAfterChapter, TOTAL_CHAPTERS } from '../src/world/chapterLoader'
import { Chapter1 } from '../src/world/chapter1'
import { Chapter2 } from '../src/world/chapter2'
import { Chapter3 } from '../src/world/chapter3'
import { TURNING_POINT_SCRIPT } from '../src/cutscene/cutscene'
import * as THREE from 'three'
import type { ChapterHooks } from '../src/world/chapter'

const noopHooks: ChapterHooks = {
  onPlayerHit: () => {},
  onProgress: () => {},
  onBossAppeared: () => {},
  onBossHp: () => {},
  onBossDefeated: () => {},
  onShardCollected: () => {},
}

function makeCamera(): THREE.PerspectiveCamera {
  // A real camera: chapters position and aim it in their constructors.
  return new THREE.PerspectiveCamera(60, 1, 0.1, 100)
}

describe('chapterLoader', () => {
  it('marks chapters 1..3 available and 4..5 unavailable in this build', () => {
    expect(isChapterAvailable(1)).toBe(true)
    expect(isChapterAvailable(2)).toBe(true)
    expect(isChapterAvailable(3)).toBe(true)
    expect(isChapterAvailable(4)).toBe(false)
    expect(isChapterAvailable(5)).toBe(false)
  })

  it('exposes three chapters total in this build', () => {
    expect(TOTAL_CHAPTERS).toBe(3)
  })

  it('loads chapter 1 as a Chapter1 instance', () => {
    const ch = loadChapter(1, noopHooks, makeCamera())
    expect(ch).toBeInstanceOf(Chapter1)
    expect(ch.scene).toBeDefined()
    expect(ch.player).toBeDefined()
  })

  it('loads chapter 2 as a Chapter2 instance', () => {
    const ch = loadChapter(2, noopHooks, makeCamera())
    expect(ch).toBeInstanceOf(Chapter2)
    expect(ch.scene).toBeDefined()
    expect(ch.player).toBeDefined()
  })

  it('loads chapter 3 as a Chapter3 instance', () => {
    const ch = loadChapter(3, noopHooks, makeCamera())
    expect(ch).toBeInstanceOf(Chapter3)
    expect(ch.scene).toBeDefined()
    expect(ch.player).toBeDefined()
  })

  it('throws on an unknown chapter', () => {
    expect(() => loadChapter(99, noopHooks, makeCamera())).toThrow('Unknown chapter: 99')
  })

  it('places the turning-point cutscene after chapter 3 and only there', () => {
    expect(cutsceneAfterChapter(3)).toBe(TURNING_POINT_SCRIPT)
    expect(cutsceneAfterChapter(1)).toBeNull()
    expect(cutsceneAfterChapter(2)).toBeNull()
  })
})
