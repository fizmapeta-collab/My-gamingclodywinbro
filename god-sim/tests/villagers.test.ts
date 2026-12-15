/**
 * Verifying tests for spec art_Bq4aCv5s §2 (жители и симуляция):
 * work cycle completes in N ticks, a hungry villager interrupts work,
 * births on the food+housing threshold, faith from prayer, sleep.
 * Deterministic: injected rng, fixed dt ticks.
 */
import { describe, expect, it } from 'vitest'
import { SIM_CONFIG } from '../src/sim/config'
import { DAY_LENGTH_SECONDS } from '../src/sim/growth'
import { Settlement } from '../src/sim/settlement'
import { createVillager, stepVillager, villagerAction, type WorldView } from '../src/sim/villager'

const DT = 0.25

const zeroRng = (): number => 0

function makeSettlement(overrides?: Partial<{ food: number; wood: number }>): Settlement {
  const s = new Settlement({
    stockpile: { x: 0, z: 0 },
    spots: {
      wood: { x: 10, z: 0 },
      stone: { x: -10, z: 0 },
      food: { x: 0, z: 10 },
    },
    rng: zeroRng,
  })
  s.resources.food = overrides?.food ?? 0
  s.resources.wood = overrides?.wood ?? 0
  return s
}

/** Ticks the settlement n times and returns the villagers touched. */
function run(s: Settlement, n: number): void {
  for (let i = 0; i < n; i += 1) s.tick(DT)
}

describe('work cycle (простой → идти → работать → нести → …)', () => {
  it('a gatherer completes a full gather→carry→deliver cycle within N ticks', () => {
    // Pure WorldView: no auto hut site, the villager gathers food and
    // must deliver it to the stockpile within N ticks (spec §2 test).
    const effects: ReturnType<typeof stepVillager> = []
    const world: WorldView = {
      config: SIM_CONFIG,
      stockpile: { x: 0, z: 0 },
      stock: (kind) => (kind === 'food' ? deliveredFood : 0),
      gatherSpot: (kind) => (kind === 'food' ? { x: 10, z: 0 } : null),
      buildSite: () => null,
      idol: () => null,
      rng: zeroRng,
    }
    let deliveredFood = 0
    const v = createVillager(1, 'Айна', 0, 0, 0)
    // Взрослый работник: поселенцы и странники приходят взрослыми,
    // дети работу не получают (развитие жителей, правка 15.12).
    v.age = SIM_CONFIG.growth.childDays * DAY_LENGTH_SECONDS
    for (let i = 0; i < 100; i += 1) {
      effects.push(...stepVillager(v, world, DT))
      if (effects.some((e) => e.type === 'deliver')) break
    }
    const delivered = effects.find((e) => e.type === 'deliver')
    expect(delivered).toBeDefined()
    if (delivered?.type === 'deliver') {
      deliveredFood = delivered.amount
      expect(delivered.resource).toBe('food')
      expect(delivered.amount).toBe(SIM_CONFIG.work.carryAmount)
    }
    // The whole cycle finished within the tick budget (walk→work→carry).
    expect(effects.length).toBeGreaterThan(0)
  })

  it('a hut site is hauled, built and completes within N ticks', () => {
    const s = makeSettlement({ wood: SIM_CONFIG.limits.hutWoodCost })
    s.placeFirstVillagers(0, 0)
    s.placeHutSite(3, 3)
    // Wood is on site after hauling; each delivery = carryAmount.
    run(s, 600)
    expect(s.huts.length).toBeGreaterThanOrEqual(1)
    // Any surviving blueprint is a fresh next-hut plan, not a stuck one.
    if (s.buildSite) expect(s.buildSite.woodDelivered).toBeLessThan(s.buildSite.woodNeeded)
  })
})

describe('needs interrupt work', () => {
  it('a hungry villager drops the task and walks to eat', () => {
    const s = makeSettlement({ food: 20 })
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    run(s, 4)
    expect(villagerAction(v)).not.toBe('eat')

    v.hunger = SIM_CONFIG.needs.hungryThreshold - 1
    run(s, 1)
    expect(v.task?.kind).toBe('eat')
    // After walking there and eating, satiety is restored and food spent.
    run(s, 200)
    expect(v.hunger).toBeGreaterThan(SIM_CONFIG.needs.hungryThreshold)
    expect(s.resources.food).toBe(20 - SIM_CONFIG.needs.eatFoodCost)
  })

  it('an exhausted villager sleeps and wakes up rested', () => {
    const s = makeSettlement()
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    v.energy = SIM_CONFIG.needs.sleepyThreshold - 1
    run(s, 1)
    expect(v.task?.kind).toBe('sleep')
    // Track energy while asleep: it must cross the rested threshold
    // before the villager wakes. Record first, then break — the waking
    // tick clears the task in the same tick it restores energy.
    let maxEnergyWhileAsleep = 0
    for (let i = 0; i < 400; i += 1) {
      s.tick(DT)
      maxEnergyWhileAsleep = Math.max(maxEnergyWhileAsleep, v.energy)
      if (v.task?.kind !== 'sleep') break
    }
    expect(v.task?.kind).not.toBe('sleep')
    expect(maxEnergyWhileAsleep).toBeGreaterThanOrEqual(SIM_CONFIG.needs.restedThreshold)
  })
})

describe('births and faith', () => {
  it('a settled hut + food above the threshold adds a villager', () => {
    const s = makeSettlement({ food: 100 })
    s.placeFirstVillagers(0, 0)
    s.huts.push({ x: 2, z: 2 })
    run(s, 1)
    expect(s.villagers.length).toBe(2) // timer has not elapsed yet
    run(s, Math.ceil(SIM_CONFIG.birth.intervalSeconds / DT) + 2)
    expect(s.villagers.length).toBe(3)
    expect(s.resources.food).toBe(100 - SIM_CONFIG.birth.foodCost)
  })

  it('no birth while food is below the threshold', () => {
    const s = makeSettlement({ food: SIM_CONFIG.birth.foodThreshold - 1 })
    s.placeFirstVillagers(0, 0)
    s.huts.push({ x: 2, z: 2 })
    run(s, Math.ceil(SIM_CONFIG.birth.intervalSeconds / DT) + 20)
    expect(s.villagers.length).toBe(2)
  })

  it('prayer at the idol trickles faith at the config tariff', () => {
    const s = makeSettlement({ food: SIM_CONFIG.work.foodReserveTarget + 1 })
    s.placeFirstVillagers(0, 0)
    s.huts.push({ x: 2, z: 2 }) // the idol lives at the first hut
    run(s, 200)
    expect(s.faith).toBeGreaterThan(0)
    // Tariff sanity: the faith rate while praying never exceeds
    // villagers × tariff, and the villager does pray at some point.
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    let sawPrayer = false
    const before = s.faith
    for (let i = 0; i < 40; i += 1) {
      run(s, 4) // 1 sim second in 4 chunks
      if (villagerAction(v) === 'pray') sawPrayer = true
      if (sawPrayer) break
    }
    expect(sawPrayer).toBe(true)
    expect(s.faith - before).toBeLessThanOrEqual(
      SIM_CONFIG.faith.faithPerSecond * (s.villagers.length + 1) * 40,
    )
  })
})

describe('stepVillager unit level', () => {
  it('is deterministic under an injected rng', () => {
    const world = (food: number): WorldView => ({
      config: SIM_CONFIG,
      stockpile: { x: 0, z: 0 },
      stock: (kind) => (kind === 'food' ? food : 0),
      gatherSpot: (kind) => (kind === 'food' ? { x: 5, z: 5 } : null),
      buildSite: () => null,
      idol: () => null,
      rng: zeroRng,
    })
    const a = createVillager(1, 'Айна', 0, 0, 0)
    const b = createVillager(1, 'Айна', 0, 0, 0)
    for (let i = 0; i < 100; i += 1) {
      stepVillager(a, world(10), DT)
      stepVillager(b, world(10), DT)
    }
    expect(a.x).toBe(b.x)
    expect(a.z).toBe(b.z)
    expect(a.hunger).toBe(b.hunger)
  })
})
