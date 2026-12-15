import { describe, expect, it } from 'vitest'
import { ARENA_SIZE, COVER_BOXES, resolveCollision } from '../src/game/arena'
import { createWeaponState, startReload, tickWeapon, tryFire, nextWeapon, WEAPONS, WEAPON_ORDER } from '../src/game/weapons'
import { createPlayerState, tickPlayer, jump } from '../src/game/player'
import { FpsSaveManager, parseSave, SAVE_KEY, SAVE_VERSION } from '../src/game/save'
import { AUDIO_FILES, MODEL_FILES } from '../src/game/assetRegistry'
import { sfxForEvent, AudioManager } from '../src/engine/audio'

describe('arena', () => {
  it('cover layout is deterministic and inside bounds', () => {
    expect(COVER_BOXES.length).toBeGreaterThan(0)
    for (const [x, z] of COVER_BOXES) {
      expect(Math.abs(x)).toBeLessThan(ARENA_SIZE / 2)
      expect(Math.abs(z)).toBeLessThan(ARENA_SIZE / 2)
    }
  })

  it('resolveCollision pushes the player out of a box', () => {
    // Walking straight into the box at (-6, -8) from the south.
    const out = resolveCollision(-6, -6.5, 0.4, [
      { minX: -7, maxX: -5, minZ: -9, maxZ: -7 },
    ])
    expect(out.z).toBeGreaterThanOrEqual(-7 + 0.4 - 1e-9)
  })

  it('resolveCollision keeps the player inside the arena bounds', () => {
    const out = resolveCollision(999, -999, 0.4, [])
    expect(Math.abs(out.x)).toBeLessThanOrEqual(ARENA_SIZE / 2)
    expect(Math.abs(out.z)).toBeLessThanOrEqual(ARENA_SIZE / 2)
  })
})

describe('weapons', () => {
  it('rifle starts with a full magazine', () => {
    const w = createWeaponState('rifle')
    expect(w.ammo).toBe(30)
    expect(w.reloading).toBe(false)
  })

  it('tryFire spends ammo and sets the cooldown', () => {
    let w = createWeaponState('rifle')
    const shot = tryFire(w, 0)
    expect(shot).not.toBeNull()
    w = shot as NonNullable<typeof shot>
    expect(w.ammo).toBe(29)
    expect(w.cooldown).toBeCloseTo(WEAPONS.rifle.fireInterval)
    // On cooldown: the next attempt fails.
    expect(tryFire(w, 0)).toBeNull()
  })

  it('auto-fire resumes when the cooldown elapses (held fire = auto)', () => {
    let w = createWeaponState('rifle')
    const interval = WEAPONS.rifle.fireInterval
    let now = 0
    for (let i = 0; i < 5; i += 1) {
      const shot = tryFire(w, now)
      expect(shot).not.toBeNull()
      w = shot as NonNullable<typeof shot>
      // Half-tick steps: the weapon comes off cooldown mid-frame, the
      // next attempt must succeed — that is the auto-fire contract.
      now += interval / 2
      w = tickWeapon(w, interval / 2, now)
      now += interval / 2
      w = tickWeapon(w, interval / 2, now)
    }
    expect(w.ammo).toBe(25)
  })

  it('reload refills the magazine after the window', () => {
    let w = { ...createWeaponState('pistol'), ammo: 3 }
    w = startReload(w, 10)
    expect(w.reloading).toBe(true)
    expect(tryFire(w, 10)).toBeNull()
    w = tickWeapon(w, 0.5, 10.5)
    expect(w.reloading).toBe(true)
    w = tickWeapon(w, 2, 12)
    expect(w.reloading).toBe(false)
    expect(w.ammo).toBe(WEAPONS.pistol.magazineSize)
  })

  it('cycling lands on the next weapon in order', () => {
    const w = nextWeapon(createWeaponState('rifle'), 0)
    expect(w.id).toBe(WEAPON_ORDER[1])
  })
})

describe('player', () => {
  it('jump leaves the ground and gravity brings it back', () => {
    let p = createPlayerState()
    p = jump(p)
    expect(p.vy).toBeGreaterThan(0)
    let y = p.y
    let vy = p.vy
    for (let i = 0; i < 200; i += 1) {
      const next = tickPlayer(p, { aimDelta: { x: 0, y: 0 }, moveStick: { x: 0, y: 0 }, dt: 1 / 60 }, [])
      y = next.y
      vy = next.vy
      if (y === 0) break
      p = next
    }
    expect(y).toBe(0)
    expect(vy).toBe(0)
  })
})

describe('save', () => {
  class MemoryStorage implements Storage {
    private readonly map = new Map<string, string>()
    readonly length = 0
    clear(): void { this.map.clear() }
    getItem(key: string): string | null { return this.map.get(key) ?? null }
    key(_index: number): string | null { return null }
    removeItem(key: string): void { this.map.delete(key) }
    setItem(key: string, value: string): void { this.map.set(key, value) }
  }

  it('uses the fps: key and versioned schema', () => {
    expect(SAVE_KEY).toBe('fps:save1')
    expect(SAVE_VERSION).toBe(1)
  })

  it('round-trips through the manager', () => {
    const manager = new FpsSaveManager(new MemoryStorage())
    expect(manager.save({ player: { x: 1, z: 2, yaw: 0.5, pitch: -0.1 }, weapon: 1, ammo: 11 })).toBe(true)
    const loaded = manager.load()
    expect(loaded?.player.x).toBe(1)
    expect(loaded?.weapon).toBe(1)
    expect(loaded?.ammo).toBe(11)
  })

  it('rejects corrupted JSON and wrong versions', () => {
    expect(parseSave('not json')).toBeNull()
    expect(parseSave('{"version":999}')).toBeNull()
  })

  it('reports no save without storage', () => {
    const manager = new FpsSaveManager(null)
    expect(manager.save({ player: { x: 0, z: 0, yaw: 0, pitch: 0 }, weapon: 0, ammo: 30 })).toBe(false)
    expect(manager.load()).toBeNull()
    expect(manager.hasSave()).toBe(false)
  })
})

describe('asset registry', () => {
  it('lists every GLB with the donor library included', () => {
    expect(MODEL_FILES).toContain('characters/anim-library.glb')
    expect(MODEL_FILES.filter((f) => f.startsWith('characters/')).length).toBeGreaterThan(1)
    expect(AUDIO_FILES).toEqual([])
  })

  it('every registered GLB exists on disk with GLB magic', async () => {
    const { readFileSync } = await import('node:fs')
    for (const file of MODEL_FILES) {
      const bytes = readFileSync(new URL(`../src/assets/${file}`, import.meta.url))
      // GLB magic: 'g' 'l' 'T' 'F'.
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('glTF')
    }
  })

  it('the donor library carries every clip the soldier rig plays', async () => {
    const { readFileSync } = await import('node:fs')
    const { SOLDIER_CLIP_MAP } = await import('../src/game/soldier')
    const bytes = readFileSync(new URL('../src/assets/characters/anim-library.glb', import.meta.url))
    const jsonLength = bytes.readUInt32LE(12)
    const json = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')) as {
      animations: { name: string }[]
    }
    const names = new Set(json.animations.map((a) => a.name))
    for (const clipName of Object.values(SOLDIER_CLIP_MAP)) {
      expect(names.has(clipName), `donor clip ${clipName} missing`).toBe(true)
    }
  })
})

describe('audio stub', () => {
  it('maps no events yet (empty map)', () => {
    // SimSoundEvent is `never` at Этап-0; the mapping returns null.
    const play = sfxForEvent(undefined as never)
    expect(play).toBeNull()
  })

  it('is silent before unlock', () => {
    const audio = new AudioManager()
    // Must not throw without an AudioContext (headless).
    audio.play('attack')
    audio.playEvent(undefined as never)
    expect(audio.enabled).toBe(true)
  })
})
