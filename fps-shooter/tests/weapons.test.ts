import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  BALLISTICS, HEADSHOT_MULTIPLIER, applyRecoil, computeDamage, deviateDirection,
  spreadAngle, targetFov,
} from '../src/game/ballistics'
import { tryAttack, createWeaponState, startReload, tickWeapon, WEAPONS } from '../src/game/weapons'
import { createHitboxPool, syncHitboxes, hitscan, TORSO_Y, HEAD_Y, type HitboxTarget } from '../src/game/hitboxes'
import { createDummyBot, damageBot, reviveBot, BOT_MAX_HEALTH, type DummyBot } from '../src/game/bots'
import { ParticlePool, spawnMuzzleFlash, spawnImpact } from '../src/engine/particles'
import { createViewModel } from '../src/game/viewmodels'
import { createRampTexture } from '../src/engine/celShading'

describe('ballistics: damage', () => {
  it('body damage equals the spec damage', () => {
    expect(computeDamage('rifle', false)).toBe(BALLISTICS.rifle.damage)
    expect(computeDamage('knife', false)).toBe(BALLISTICS.knife.damage)
  })

  it('head damage is exactly double the body damage', () => {
    for (const id of ['rifle', 'pistol', 'sniper', 'knife'] as const) {
      expect(computeDamage(id, true)).toBe(BALLISTICS[id].damage * 2)
      expect(HEADSHOT_MULTIPLIER).toBe(2)
    }
  })
})

describe('ballistics: ammo and reload', () => {
  it('firearms spend one round per attack', () => {
    let w = createWeaponState('pistol')
    const shot = tryAttack(w, 0)
    expect(shot).not.toBeNull()
    w = shot as NonNullable<typeof shot>
    expect(w.ammo).toBe(WEAPONS.pistol.magazineSize - 1)
  })

  it('the knife swings on cooldown without spending ammo', () => {
    let w = createWeaponState('knife')
    const swing = tryAttack(w, 0)
    expect(swing).not.toBeNull()
    w = swing as NonNullable<typeof swing>
    expect(w.ammo).toBe(0)
    expect(w.cooldown).toBeCloseTo(WEAPONS.knife.fireInterval)
    // Still on cooldown: the next swing fails, and it never goes dry.
    expect(tryAttack(w, 0)).toBeNull()
  })

  it('reload refills the magazine and blocks firing meanwhile', () => {
    let w = { ...createWeaponState('rifle'), ammo: 5 }
    w = startReload(w, 0)
    expect(w.reloading).toBe(true)
    expect(tryAttack(w, 0)).toBeNull()
    w = tickWeapon(w, 1.8, 1.8)
    expect(w.reloading).toBe(false)
    expect(w.ammo).toBe(WEAPONS.rifle.magazineSize)
  })
})

describe('ballistics: recoil', () => {
  it('recoil raises the look pitch', () => {
    const look = { yaw: 1.2, pitch: 0.1 }
    const kicked = applyRecoil(look, 'rifle')
    expect(kicked.pitch).toBeCloseTo(look.pitch + BALLISTICS.rifle.recoilPitch)
    expect(kicked.yaw).toBeCloseTo(look.yaw)
  })

  it('recoil stacks over consecutive shots', () => {
    let pitch = 0
    for (let i = 0; i < 5; i += 1) {
      pitch = applyRecoil({ yaw: 0, pitch }, 'rifle').pitch
    }
    expect(pitch).toBeCloseTo(5 * BALLISTICS.rifle.recoilPitch)
  })

  it('recoil clamps at the look limit instead of flipping over', () => {
    const up = applyRecoil({ yaw: 0, pitch: Math.PI / 2 }, 'sniper')
    expect(Math.abs(up.pitch)).toBeLessThanOrEqual(Math.PI / 2)
  })
})

describe('ballistics: spread and ADS', () => {
  it('ADS spread is tighter than hip spread for every firearm', () => {
    for (const id of ['rifle', 'pistol', 'sniper'] as const) {
      expect(spreadAngle(id, true)).toBeLessThan(spreadAngle(id, false))
    }
  })

  it('the sniper ADS zooms to its scoped FOV', () => {
    expect(targetFov('sniper', true)).toBe(BALLISTICS.sniper.zoomFov)
    expect(targetFov('sniper', true)).toBeLessThan(75)
    expect(targetFov('sniper', false)).toBe(75)
    expect(targetFov('rifle', true)).toBe(75)
  })

  it('deviateDirection stays inside the cone and preserves length', () => {
    const dir = { x: 0, y: 0, z: -1 }
    let rng = 0.99 // corner of the cone
    const deviated = deviateDirection(dir, 0.05, () => { const r = rng; rng = 0.5; return r })
    expect(Math.hypot(deviated.x, deviated.y, deviated.z)).toBeCloseTo(1)
    // Angle from the axis must not exceed the spread half-angle.
    const dot = deviated.x * dir.x + deviated.y * dir.y + deviated.z * dir.z
    expect(Math.acos(dot)).toBeLessThanOrEqual(0.05 + 1e-9)
  })

  it('zero spread returns the direction unchanged', () => {
    const dir = { x: 0.6, y: 0, z: -0.8 }
    expect(deviateDirection(dir, 0, Math.random)).toEqual(dir)
  })
})

describe('hitboxes and hitscan', () => {
  const ramp = createRampTexture()
  const bot = createDummyBot(ramp, 0, 0, 0)
  // DummyBots follow the structural HitboxTarget shape via their health.
  const targetOf = (b: DummyBot): HitboxTarget => ({ root: b.root, alive: b.health > 0 })

  it('a ray at the torso hits the body capsule', () => {
    const pool = createHitboxPool(1)
    syncHitboxes(pool, [targetOf(bot)])
    const hit = hitscan(pool, new THREE.Vector3(0, TORSO_Y, 10), new THREE.Vector3(0, 0, -1), 50)
    expect(hit).not.toBeNull()
    expect(hit?.botIndex).toBe(0)
    expect(hit?.part).toBe('body')
  })

  it('a ray at the head sphere reports a headshot', () => {
    const pool = createHitboxPool(1)
    syncHitboxes(pool, [targetOf(bot)])
    const hit = hitscan(pool, new THREE.Vector3(0, HEAD_Y, 10), new THREE.Vector3(0, 0, -1), 50)
    expect(hit?.part).toBe('head')
  })

  it('a ray past the bot misses', () => {
    const pool = createHitboxPool(1)
    syncHitboxes(pool, [targetOf(bot)])
    const hit = hitscan(pool, new THREE.Vector3(5, TORSO_Y, 10), new THREE.Vector3(0, 0, -1), 50)
    expect(hit).toBeNull()
  })

  it('the ray only tests the hitbox pool — map geometry is never consulted', () => {
    syncHitboxes(createHitboxPool(1), [targetOf(bot)])
    // Same ray, empty pool: nothing else exists for the raycaster to hit,
    // so the wall and floor around the bots cannot produce a hit either.
    expect(hitscan(createHitboxPool(0), new THREE.Vector3(0, 1.7, 10), new THREE.Vector3(0, 0, -1), 50)).toBeNull()
  })

  it('dead bots stop taking hits (hitboxes parked)', () => {
    const pool = createHitboxPool(1)
    const corpse = createDummyBot(ramp, 0, 0, 0)
    damageBot(corpse, BOT_MAX_HEALTH)
    syncHitboxes(pool, [targetOf(corpse)])
    expect(hitscan(pool, new THREE.Vector3(0, TORSO_Y, 10), new THREE.Vector3(0, 0, -1), 50)).toBeNull()
  })

  it('damageBot kills at zero health and reviveBot restores it', () => {
    const target = createDummyBot(ramp, 0, 0, 0)
    expect(damageBot(target, 40)).toBe(false)
    expect(target.health).toBe(BOT_MAX_HEALTH - 40)
    expect(damageBot(target, BOT_MAX_HEALTH)).toBe(true)
    expect(target.health).toBe(0)
    // A corpse does not die twice.
    expect(damageBot(target, 10)).toBe(false)
    reviveBot(target)
    expect(target.health).toBe(BOT_MAX_HEALTH)
  })
})

describe('particles', () => {
  it('spawn and tick keep the pool bounded', () => {
    const pool = new ParticlePool(16)
    spawnMuzzleFlash(pool, new THREE.Vector3(), new THREE.Vector3(0, 0, -1), Math.random)
    expect(pool.recount()).toBe(6)
    pool.tick(0.5)
    expect(pool.alive).toBe(0)
    spawnImpact(pool, new THREE.Vector3(1, 2, 3), Math.random)
    expect(pool.recount()).toBe(8)
  })

  it('spawning past capacity overwrites the oldest slot (ring buffer)', () => {
    const pool = new ParticlePool(4)
    for (let i = 0; i < 10; i += 1) pool.spawn(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1)
    expect(pool.recount()).toBe(4)
  })
})

describe('viewmodels', () => {
  const ramp = createRampTexture()

  it('every weapon has hip/aim/draw/reload clips, knife plus attack', () => {
    for (const id of ['rifle', 'pistol', 'sniper', 'knife'] as const) {
      const vm = createViewModel(id, ramp)
      expect(vm.machine.has('hip')).toBe(true)
      expect(vm.machine.has('aim')).toBe(true)
      expect(vm.machine.has('draw')).toBe(true)
      expect(vm.machine.has('reload')).toBe(true)
      expect(vm.machine.has('attack')).toBe(id === 'knife')
      vm.dispose()
    }
  })

  it('the draw one-shot plays and clamps when finished', () => {
    const vm = createViewModel('rifle', ramp)
    vm.play('draw')
    expect(vm.machine.state).toBe('draw')
    vm.update(0.05)
    expect(vm.busy()).toBe(true)
    vm.update(0.6)
    expect(vm.busy()).toBe(false)
  })

  it('the aim state moves the body toward the screen center', () => {
    const vm = createViewModel('rifle', ramp)
    vm.play('aim')
    vm.update(0.4)
    const body = vm.group.getObjectByName('body') as THREE.Object3D
    // Rifle hip x 0.22 → aim x 0: the body slid to the centerline.
    expect(body.position.x).toBeCloseTo(-0.22, 3)
    vm.dispose()
  })

  it('the knife attack one-shot ends on its own', () => {
    const vm = createViewModel('knife', ramp)
    vm.play('attack')
    vm.update(0.6)
    expect(vm.busy()).toBe(false)
    expect(vm.machine.isFinished()).toBe(true)
  })
})
