import type { Chapter, ChapterHooks } from '../world/chapter'
import { Chapter2 } from '../world/chapter2'
import { Chapter3 } from '../world/chapter3'
import { Chapter4 } from '../world/chapter4'
import { Chapter5 } from '../world/chapter5'
import { Chapter1 } from '../world/chapter1'
import { FINAL_SCRIPT, TURNING_POINT_SCRIPT, type CutsceneScript } from '../cutscene/cutscene'

/** Chapters playable in this build, indexed by chapter number. */
type ChapterFactory = (hooks: ChapterHooks, camera: import('three').PerspectiveCamera) => Chapter

const CHAPTER_FACTORIES: Readonly<Record<number, ChapterFactory>> = {
  1: (hooks, camera) => new Chapter1(hooks, camera),
  2: (hooks, camera) => new Chapter2(hooks, camera),
  3: (hooks, camera) => new Chapter3(hooks, camera),
  4: (hooks, camera) => new Chapter4(hooks, camera),
  5: (hooks, camera) => new Chapter5(hooks, camera),
}

export const TOTAL_CHAPTERS = Object.keys(CHAPTER_FACTORIES).length

/** The last chapter of the campaign; beating it rolls the credits. */
export const FINAL_CHAPTER = Math.max(...Object.keys(CHAPTER_FACTORIES).map(Number))

/** True when the chapter number has a playable implementation. */
export function isChapterAvailable(n: number): boolean {
  return n in CHAPTER_FACTORIES
}

/** Creates the chapter scene; throws on an unknown chapter. */
export function loadChapter(n: number, hooks: ChapterHooks, camera: import('three').PerspectiveCamera): Chapter {
  const factory = CHAPTER_FACTORIES[n]
  if (!factory) throw new Error(`Unknown chapter: ${n}`)
  return factory(hooks, camera)
}

/**
 * The cutscene that plays right after a chapter's boss falls, if any.
 * Chapter 3 ends with the turning-point scene; chapter 5 with the final
 * scene that leads into the credits.
 */
export function cutsceneAfterChapter(n: number): CutsceneScript | null {
  if (n === 3) return TURNING_POINT_SCRIPT
  if (n === FINAL_CHAPTER) return FINAL_SCRIPT
  return null
}
