/**
 * Верифицирующие тесты этапа 4 (spec art_Bq4aCv5s §4): реестр ассетов
 * грузит все файлы, у каждого пака есть манифест лицензии, генеративные
 * ассеты лежат с манифестом происхождения. Читает файлы с диска —
 * отсутствие или битый GLB валит CI.
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// От файла теста, не от cwd: CI запускает npm test из корня репозитория.
const ASSETS = fileURLToPath(new URL('../src/assets', import.meta.url))

/** GLB container: magic 'glTF' + version 2. */
function isGlb(path: string): boolean {
  const buf = readFileSync(path)
  expect(buf.length, `${path}: пустой файл`).toBeGreaterThan(12)
  expect(buf.subarray(0, 4).toString('ascii'), `${path}: не GLB-магия`).toBe('glTF')
  expect(buf.readUInt32LE(4), `${path}: не glTF-версия 2`).toBe(2)
  return true
}

describe('реестр ассетов god-sim (§4)', () => {
  it('каждый GLB из реестра существует на диске и валиден', async () => {
    const { MODEL_FILES, SPLAT_FILES } = await import('../src/game/assetRegistry')
    expect(MODEL_FILES.length).toBeGreaterThan(20)
    for (const key of MODEL_FILES) {
      const path = resolve(ASSETS, key)
      expect(existsSync(path), `нет файла: ${key}`).toBe(true)
      isGlb(path)
    }
    for (const file of SPLAT_FILES) {
      const path = resolve(ASSETS, 'generated', file)
      expect(existsSync(path), `нет сплат-текстуры: ${file}`).toBe(true)
    }
  })

  it('жители — только люди-модели, никакие скелеты не рендерятся', async () => {
    const { VILLAGER_MODEL_FILES, ANIM_LIBRARY_FILE } = await import('../src/game/assetRegistry')
    expect(VILLAGER_MODEL_FILES.every((f) => f.startsWith('characters/'))).toBe(true)
    expect(VILLAGER_MODEL_FILES.length).toBe(8)
    // Донор анимаций существует как файл, но в список моделей жителей не входит.
    expect(VILLAGER_MODEL_FILES).not.toContain(ANIM_LIBRARY_FILE)
    expect(existsSync(resolve(ASSETS, ANIM_LIBRARY_FILE))).toBe(true)
  })

  it('у каждой папки паков есть манифест лицензии CC0', () => {
    for (const folder of ['characters', 'props', 'nature', 'buildings', 'farm', 'audio', 'generated']) {
      const path = resolve(ASSETS, folder, 'LICENSE.md')
      expect(existsSync(path), `нет манифеста: ${folder}/LICENSE.md`).toBe(true)
      const text = readFileSync(path, 'utf-8')
      expect(text, `${folder}: манифест не называет лицензию`).toMatch(/CC0|Creative Commons Zero|происхождение|права/i)
    }
  })

  it('аудио-файлы реестра существуют и не пусты', async () => {
    const { AUDIO_FILE_LIST } = await import('../src/game/assetRegistry')
    expect(AUDIO_FILE_LIST.length).toBeGreaterThanOrEqual(12)
    for (const file of AUDIO_FILE_LIST) {
      const path = resolve(ASSETS, 'audio', file)
      expect(existsSync(path), `нет аудио: ${file}`).toBe(true)
      expect(readFileSync(path).length, `${file}: пустой`).toBeGreaterThan(1000)
    }
  })
})
