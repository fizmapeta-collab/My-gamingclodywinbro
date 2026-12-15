/**
 * Verifying tests for spec art_Bq4aCv5s §3, смерти (правка владельца
 * 15.12): голод до нуля и держится → умирает, волк убивает не
 * спрятавшегося, старость — только в поздних эпохах, могилка и траур,
 * благословение спасает (см. powers.test.ts).
 */
import { describe, expect, it } from 'vitest'
import { SIM_CONFIG } from '../src/sim/config'
import { EventDirector, isHidden, type EventTickContext } from '../src/sim/events'
import { Settlement } from '../src/sim/settlement'
import { createVillager, stepVillager, villagerAction, type WorldView } from '../src/sim/villager'

const DT = 0.25
const zeroRng = (): number => 0

/** A world with an empty stockpile: nobody can eat their way out. */
function barrenWorld(): WorldView {
  return {
    config: SIM_CONFIG,
    stockpile: { x: 0, z: 0 },
    stock: (): number => 0,
    gatherSpot: (): null => null,
    buildSite: (): null => null,
    idol: (): null => null,
    rng: zeroRng,
  }
}

function tickFor(seconds: number, fn: (dt: number) => void): void {
  for (let t = 0; t < seconds; t += DT) fn(DT)
}

describe('голод до нуля и держится', () => {
  it('a starving villager passes through the dying state and dies by the rule', () => {
    const v = createVillager(1, 'Голодный', 0, 0, 0)
    const world = barrenWorld()
    v.hunger = 0

    // Weakens for starveDeathSeconds, then the blessing window opens.
    tickFor(SIM_CONFIG.death.starveDeathSeconds, (dt) => {
      stepVillager(v, world, dt)
    })
    expect(v.dyingTimer).not.toBeNull()
    expect(v.deathCause).toBe('starvation')
    expect(villagerAction(v)).toBe('dying')

    // Inside the window: still on the roster, still dying.
    tickFor(SIM_CONFIG.death.blessingWindowSeconds - DT, (dt) => {
      stepVillager(v, world, dt)
    })
    expect(v.dyingTimer).not.toBeNull()

    // The window closes: the death effect fires.
    const effects = stepVillager(v, world, DT)
    expect(effects.some((e) => e.type === 'die' && e.cause === 'starvation')).toBe(true)
  })

  it('a villager who gets food in time does not die', () => {
    const s = new Settlement({
      stockpile: { x: 0, z: 0 },
      spots: { wood: { x: 10, z: 0 }, stone: { x: -10, z: 0 }, food: { x: 0, z: 10 } },
      rng: zeroRng,
    })
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    // Nearly dead of hunger, but the stockpile has meals.
    v.hunger = 1
    s.resources.food = 20
    // Long past the starvation rule.
    tickFor(SIM_CONFIG.death.starveDeathSeconds * 2, (dt) => {
      s.tick(dt)
      v.hunger = Math.min(v.hunger, 1)
    })
    expect(s.villagers.length).toBe(2)
    expect(s.graves.length).toBe(0)
  })
})

describe('волк убивает не спрятавшегося', () => {
  const villagerAt = (id: number, x: number, z: number): { id: number; x: number; z: number } => ({ id, x, z })

  function wolfContext(villagers: EventTickContext['villagers'], shelters: EventTickContext['shelters']): EventTickContext {
    return { isNight: true, villagers, shelters, trees: [], averageMood: 50 }
  }

  it('a wolf catches and kills a villager in the open', () => {
    const director = new EventDirector(SIM_CONFIG, zeroRng)
    // Wolf right on top of the prey: contact inside the kill radius.
    director.wolves.push({ id: 1, x: 5, z: 5, targetId: null, scaredFor: 0 })
    const occurrences = director.tick(DT, wolfContext([villagerAt(7, 5.2, 5.2)], []))
    expect(occurrences.some((o) => o.kind === 'wolfKill' && o.villagerId === 7)).toBe(true)
  })

  it('a villager inside a hut radius is hidden and survives', () => {
    const director = new EventDirector(SIM_CONFIG, zeroRng)
    director.wolves.push({ id: 1, x: 5, z: 5, targetId: null, scaredFor: 0 })
    const hut = { x: 5.2, z: 5.2 }
    // The prey stands inside the shelter radius; wolves prowl, nobody dies.
    const occurrences = director.tick(DT, wolfContext([villagerAt(7, 6, 6)], [hut]))
    expect(occurrences.some((o) => o.kind === 'wolfKill')).toBe(false)
    expect(isHidden(6, 6, [hut], SIM_CONFIG.events.shelterRadius)).toBe(true)
  })

  it('lightning scares the wolf instead of the villager dying', () => {
    const director = new EventDirector(SIM_CONFIG, zeroRng)
    director.wolves.push({ id: 1, x: 5, z: 5, targetId: 7, scaredFor: 0 })
    const occurrences = director.lightningStrike(5.5, 5.5, [])
    expect(occurrences.some((o) => o.kind === 'wolfScared' && o.wolfId === 1)).toBe(true)
    expect(director.wolves[0]?.scaredFor).toBeGreaterThan(0)
    expect(director.wolvesActive).toBe(false)
  })
})

describe('старость в поздних эпохах', () => {
  it('era 1 never dies of old age', () => {
    const s = new Settlement({ stockpile: { x: 0, z: 0 }, spots: { wood: null, stone: null, food: null }, rng: zeroRng })
    s.epoch = 1
    s.placeFirstVillagers(0, 0)
    // Well fed forever: the only reaper under test is age itself.
    tickFor(SIM_CONFIG.death.lifespanSeconds + SIM_CONFIG.death.oldAgeSpreadSeconds + 1, (dt) => {
      for (const v of s.villagers) v.hunger = 100
      s.tick(dt)
    })
    expect(s.villagers.length).toBe(2)
    expect(s.graves.length).toBe(0)
  })

  it('era 2 claims the aged, staggered inside the spread window', () => {
    const s = new Settlement({ stockpile: { x: 0, z: 0 }, spots: { wood: null, stone: null, food: null }, rng: zeroRng })
    s.epoch = 2
    s.placeFirstVillagers(0, 0)
    // zeroRng → lifespan + 0 spread: the first to go is at exactly the lifespan.
    tickFor(SIM_CONFIG.death.lifespanSeconds + SIM_CONFIG.death.blessingWindowSeconds + DT, (dt) => {
      for (const v of s.villagers) v.hunger = 100
      s.tick(dt)
    })
    expect(s.graves.length).toBeGreaterThanOrEqual(1)
    expect(s.graves.every((g) => g.cause === 'oldAge')).toBe(true)
  })
})

describe('могилка и траур', () => {
  it('a death leaves a grave, drops everyone’s mood and starts a day of mourning', () => {
    const s = new Settlement({ stockpile: { x: 0, z: 0 }, spots: { wood: null, stone: null, food: null }, rng: zeroRng })
    s.placeFirstVillagers(0, 0)
    const [a, b] = s.villagers
    if (!a || !b) throw new Error('villagers missing')
    b.mood = 80

    s.killByWolf(a.id)
    expect(s.villagers.length).toBe(1)
    expect(s.graves.length).toBe(1)
    expect(s.graves[0]?.cause).toBe('wolves')
    expect(b.mood).toBe(80 - SIM_CONFIG.death.griefMoodLoss)
    expect(s.mourningFor).toBe(SIM_CONFIG.death.mourningSeconds)
  })

  it('mourning keeps mood from recovering until the day passes', () => {
    const s = new Settlement({ stockpile: { x: 0, z: 0 }, spots: { wood: null, stone: null, food: null }, rng: zeroRng })
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    s.killByWolf(s.villagers[1]?.id ?? 99)
    if (s.villagers.length !== 1) throw new Error('expected one survivor')
    // The grief hit already landed (−30); measure from a low-but-alive mood.
    v.mood = 30
    v.hunger = 100
    v.energy = 100
    s.mourningFor = 10

    // Good needs, but mourning suppresses the recovery — mood stays down.
    tickFor(5, (dt) => {
      v.hunger = 100
      v.energy = 100
      s.tick(dt)
    })
    expect(v.mood).toBeLessThanOrEqual(30)
    expect(s.mourningFor).toBeGreaterThan(0)

    // Once the mourning day is over, good needs lift the mood again.
    s.mourningFor = 0
    tickFor(2, (dt) => {
      v.hunger = 100
      v.energy = 100
      s.tick(dt)
    })
    expect(v.mood).toBeGreaterThan(30)
  })
})
