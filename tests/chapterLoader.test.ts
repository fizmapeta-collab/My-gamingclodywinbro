import { describe, it, expect } from 'vitest'
import {
  isChapterAvailable,
  loadChapter,
  cutsceneAfterChapter,
  TOTAL_CHAPTERS,
  FINAL_CHAPTER,
} from '../src/world/chapterLoader'
import { Chapter1 } from '../src/world/chapter1'
import { Chapter2 } from '../src/world/chapter2'
import { Chapter3 } from '../src/world/chapter3'
import { Chapter4 } from '../src/world/chapter4'
import { Chapter5 } from '../src/world/chapter5'
import { FINAL_SCRIPT, TURNING_POINT_SCRIPT } from '../src/cutscene/cutscene'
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
  it('marks all five chapters available in this build', () => {
    for (let n = 1; n <= 5; n++) expect(isChapterAvailable(n)).toBe(true)
    expect(isChapterAvailable(6)).toBe(false)
  })

  it('exposes five chapters total in this build', () => {
    expect(TOTAL_CHAPTERS).toBe(5)
    expect(FINAL_CHAPTER).toBe(5)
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

  it('loads chapter 4 as a Chapter4 instance', () => {
    const ch = loadChapter(4, noopHooks, makeCamera())
    expect(ch).toBeInstanceOf(Chapter4)
    expect(ch.scene).toBeDefined()
    expect(ch.player).toBeDefined()
  })

  it('loads chapter 5 as a Chapter5 instance', () => {
    const ch = loadChapter(5, noopHooks, makeCamera())
    expect(ch).toBeInstanceOf(Chapter5)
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
    expect(cutsceneAfterChapter(4)).toBeNull()
  })

  it('places the final cutscene after chapter 5', () => {
    expect(cutsceneAfterChapter(5)).toBe(FINAL_SCRIPT)
  })
})
