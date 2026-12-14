import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Asset integrity: every bundled GLB is a parseable glTF binary with the
 * expected content, and every source's license file is bundled alongside.
 */

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets')
const CHARACTERS = ['lira', 'enemy', 'boss']

/** Parses the JSON chunk of a GLB and sanity-checks the header. */
function parseGlb(path: string): { json: THREEGlTF; bytes: number } {
  const buffer = readFileSync(path)
  expect(buffer.subarray(0, 4).toString('ascii'), `${path} is not a GLB`).toBe('glTF')
  const jsonLength = buffer.readUInt32LE(12)
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8')) as THREEGlTF
  return { json, bytes: buffer.length }
}

interface THREEGlTF {
  animations?: Array<{ name: string }>
  meshes?: unknown[]
  nodes?: unknown[]
}

describe('bundled GLB assets', () => {
  it('every character model exists, parses and is rigged with animations', () => {
    for (const name of CHARACTERS) {
      const path = join(ASSETS, 'characters', `${name}.glb`)
      const { json, bytes } = parseGlb(path)
      expect(bytes, `${name}.glb is suspiciously small`).toBeGreaterThan(100_000)
      expect(json.animations?.length ?? 0, `${name}.glb has no animations`).toBeGreaterThan(0)
      expect(json.meshes?.length ?? 0).toBeGreaterThan(0)
    }
  })

  it('character models expose the locomotion clips the game plays', () => {
    const lira = parseGlb(join(ASSETS, 'characters', 'lira.glb')).json
    const names = new Set((lira.animations ?? []).map((a) => a.name))
    for (const clip of ['Idle', 'Walk', 'Run', 'SwordSlash']) {
      expect(names.has(clip), `lira missing clip ${clip}`).toBe(true)
    }

    const skeleton = parseGlb(join(ASSETS, 'characters', 'enemy.glb')).json
    const skeletonNames = new Set((skeleton.animations ?? []).map((a) => a.name))
    for (const clip of ['Idle', 'Walking_A', 'Running_A', '1H_Melee_Attack_Slice_Horizontal']) {
      expect(skeletonNames.has(clip), `enemy missing clip ${clip}`).toBe(true)
    }
  })

  it('every environment GLB exists and parses', () => {
    const dir = join(ASSETS, 'environment')
    const files = readdirSync(dir).filter((f) => f.endsWith('.glb'))
    expect(files.length).toBeGreaterThanOrEqual(20)
    for (const file of files) {
      const path = join(dir, file)
      expect(statSync(path).size).toBeGreaterThan(1000)
      parseGlb(path)
    }
  })
})

describe('bundled licenses', () => {
  it('ships the CC0 grant of the model repository', () => {
    const license = readFileSync(join(ASSETS, 'licenses', 'LICENSE-CC0-Public-Domain-Models.txt'), 'utf8')
    expect(license).toContain('CC0 1.0 Universal')
  })

  it('every source pack declares a CC0-family license', () => {
    const packs = readdirSync(join(ASSETS, 'licenses')).filter((f) => f.endsWith('.json'))
    expect(packs.length).toBeGreaterThanOrEqual(5)
    for (const pack of packs) {
      const meta = JSON.parse(readFileSync(join(ASSETS, 'licenses', pack), 'utf8')) as {
        license?: string
        creator?: string
      }
      expect(meta.license, `${pack} without license field`).toMatch(/CC0|QAL/)
      expect(meta.creator, `${pack} without creator`).toBeTruthy()
    }
  })
})
