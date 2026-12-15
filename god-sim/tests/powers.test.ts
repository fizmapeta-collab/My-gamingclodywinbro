/**
 * Verifying tests for spec art_Bq4aCv5s §3, силы бога: у каждой силы
 * цена в вере, недостаток веры блокирует применение; вдохновение
 * поднимает настроение; молния бьёт в точку; благословение спасает.
 */
import { describe, expect, it } from 'vitest'
import { SIM_CONFIG } from '../src/sim/config'
import { Settlement } from '../src/sim/settlement'
import { canCastPower, GOD_POWERS, powerCost } from '../src/sim/powers'

const zeroRng = (): number => 0

function makeSettlement(faith = 0): Settlement {
  const s = new Settlement({
    stockpile: { x: 0, z: 0 },
    spots: { wood: { x: 10, z: 0 }, stone: { x: -10, z: 0 }, food: { x: 0, z: 10 } },
    rng: zeroRng,
  })
  s.faith = faith
  return s
}

describe('цена в вере', () => {
  it('every god power has a positive faith cost', () => {
    for (const power of GOD_POWERS) {
      expect(powerCost(power.id, SIM_CONFIG)).toBeGreaterThan(0)
    }
  })

  it('insufficient faith blocks the application', () => {
    const faith = SIM_CONFIG.powers.lightningCost - 1
    expect(canCastPower(faith, 'lightning', SIM_CONFIG)).toEqual({ ok: false, reason: 'not-enough-faith' })
    // And the pool itself refuses to go negative.
    const s = makeSettlement(faith)
    expect(s.spendFaith(SIM_CONFIG.powers.lightningCost)).toBe(false)
    expect(s.faith).toBe(faith)
  })

  it('enough faith lets the power through and spends the pool', () => {
    const faith = SIM_CONFIG.powers.lightningCost + 5
    expect(canCastPower(faith, 'lightning', SIM_CONFIG)).toEqual({ ok: true })
    const s = makeSettlement(faith)
    expect(s.spendFaith(SIM_CONFIG.powers.lightningCost)).toBe(true)
    expect(s.faith).toBe(5)
  })
})

describe('вдохновение', () => {
  it('lifts every villager’s mood up to the cap', () => {
    const s = makeSettlement(SIM_CONFIG.powers.inspireCost)
    s.placeFirstVillagers(0, 0)
    const [a, b] = s.villagers
    if (!a || !b) throw new Error('villagers missing')
    a.mood = 10
    b.mood = 95
    s.inspire()
    expect(a.mood).toBe(10 + SIM_CONFIG.powers.inspireMoodBoost)
    expect(b.mood).toBe(100)
  })
})

describe('благословение', () => {
  it('saves a dying villager inside the blessing radius and window', () => {
    const s = makeSettlement(SIM_CONFIG.powers.blessingCost)
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    // Weakened: the dying window is open, the reaper is close.
    v.dyingTimer = SIM_CONFIG.death.blessingWindowSeconds
    v.deathCause = 'starvation'
    v.hunger = 0

    const result = s.blessAt(v.x + 0.5, v.z)
    expect(result.saved).toBe(true)
    expect(v.dyingTimer).toBeNull()
    expect(v.hunger).toBeGreaterThanOrEqual(SIM_CONFIG.death.blessingHungerRestore)
    expect(s.villagers.length).toBe(2)
    expect(s.graves.length).toBe(0)
  })

  it('does nothing to a villager outside the radius', () => {
    const s = makeSettlement(SIM_CONFIG.powers.blessingCost)
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    v.dyingTimer = 5
    const result = s.blessAt(v.x + 50, v.z)
    expect(result.saved).toBe(false)
    expect(v.dyingTimer).toBe(5)
  })
})
