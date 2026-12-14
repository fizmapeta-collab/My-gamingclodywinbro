import type { Chapter, ChapterHooks } from '../world/chapter'
import { Chapter2 } from '../world/chapter2'
import { Chapter3 } from '../world/chapter3'
import { Chapter1 } from '../world/chapter1'
import { TURNING_POINT_SCRIPT, type CutsceneScript } from '../cutscene/cutscene'

/** Chapters playable in this build, indexed by chapter number. */
type ChapterFactory = (hooks: ChapterHooks, camera: import('three').PerspectiveCamera) => Chapter

const CHAPTER_FACTORIES: Readonly<Record<number, ChapterFactory>> = {
  1: (hooks, camera) => new Chapter1(hooks, camera),
  2: (hooks, camera) => new Chapter2(hooks, camera),
  3: (hooks, camera) => new Chapter3(hooks, camera),
}

export const TOTAL_CHAPTERS = Object.keys(CHAPTER_FACTORIES).length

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
 * Chapter 3 ends with the turning-point scene (per the spec).
 */
export function cutsceneAfterChapter(n: number): CutsceneScript | null {
  if (n === 3) return TURNING_POINT_SCRIPT
  return null
}
