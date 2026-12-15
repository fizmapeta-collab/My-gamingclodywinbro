/**
 * Asset registry (spec art_08v4uNOl, Этап-0), following the god-sim
 * pattern: a single listed source of truth the registry test reads.
 * Этап-0 ships no GLB/audio files yet — every list starts empty, the
 * loaders below grow with the lists.
 */

/** Every GLB the registry loads (test list — files must exist on disk). */
export const MODEL_FILES: readonly string[] = []

/** Every audio file the registry loads (test list — files must exist). */
export const AUDIO_FILES: readonly string[] = []

export interface AssetBundle {
  models: Map<string, unknown>
  audio: Map<string, ArrayBuffer>
}

/**
 * Loads every registered asset. Этап-0: no files are registered, so this
 * resolves immediately with empty maps — the empty-list test keeps that
 * contract from silently breaking when files appear.
 */
export async function loadAssets(_onProgress?: (done: number, total: number) => void): Promise<AssetBundle> {
  return { models: new Map(), audio: new Map() }
}
