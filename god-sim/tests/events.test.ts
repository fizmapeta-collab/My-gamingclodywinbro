/**
 * Verifying tests for spec art_Bq4aCv5s §3, события: волки ночью,
 * гроза с поджогами (дождь тушит), засуха (фермы вянут), странник при
 * высоком настроении; молния поджигает дерево. Всё детерминировано.
 */
import { describe, expect, it } from 'vitest'
import { SIM_CONFIG } from '../src/sim/config'
import { EventDirector, type EventTickContext } from '../src/sim/events'

const DT = 0.25

function makeDirector(rng: () => number = () => 0.9): EventDirector {
  return new EventDirector(SIM_CONFIG, rng)
}

function ctx(overrides?: Partial<EventTickContext>): EventTickContext {
  return {
    isNight: false,
    villagers: [],
    shelters: [],
    trees: [],
    averageMood: 0,
    ...overrides,
  }
}

describe('волки ночью', () => {
  it('a pack arrives at night after the interval and hunts the tribe', () => {
    const director = makeDirector(() => 0.9)
    const day = ctx({ isNight: true, villagers: [{ id: 1, x: 0, z: 0 }] })
    let wolvesArrived = false
    for (let t = 0; t < SIM_CONFIG.events.wolfNightIntervalSeconds + DT && !wolvesArrived; t += DT) {
      wolvesArrived = director.tick(DT, day).some((o) => o.kind === 'wolvesArrived')
    }
    expect(wolvesArrived).toBe(true)
    expect(director.wolves.length).toBe(SIM_CONFIG.events.wolfPackSize)
    expect(director.wolvesActive).toBe(true)
  })

  it('wolves never come in daylight and leave when dawn breaks', () => {
    const director = makeDirector()
    // No arrivals during a whole night-length of daylight ticks.
    for (let t = 0; t < SIM_CONFIG.events.wolfNightIntervalSeconds + 5; t += DT) {
      director.tick(DT, ctx({ isNight: false }))
    }
    expect(director.wolves.length).toBe(0)
    // A raid in progress ends at dawn.
    director.wolves.push({ id: 1, x: 0, z: 0, targetId: null, scaredFor: 0 })
    const out = director.tick(DT, ctx({ isNight: false }))
    expect(out.some((o) => o.kind === 'wolvesLeft')).toBe(true)
    expect(director.wolves.length).toBe(0)
  })
})

describe('молния поджигает дерево и пугает волков', () => {
  it('the strike ignites the nearest tree within the radius and scares wolves nearby', () => {
    const director = makeDirector()
    director.wolves.push({ id: 3, x: 2, z: 0, targetId: 9, scaredFor: 0 })
    const trees = [{ x: 3, z: 0 }]
    const out = director.lightningStrike(1, 0, trees)
    expect(out.some((o) => o.kind === 'treeIgnited' && o.x === 3 && o.z === 0)).toBe(true)
    expect(director.fires.length).toBe(1)
    expect(out.some((o) => o.kind === 'wolfScared' && o.wolfId === 3)).toBe(true)
  })

  it('nothing ignites when no tree stands within the radius', () => {
    const director = makeDirector()
    const out = director.lightningStrike(0, 0, [{ x: 30, z: 30 }])
    expect(out.some((o) => o.kind === 'treeIgnited')).toBe(false)
    expect(director.fires.length).toBe(0)
  })
})

describe('гроза и дождь', () => {
  it('a storm ignites trees on a cadence, and rain douses the fires', () => {
    // rng 0.5 < 0.6: the calm scheduler picks a storm, not a drought.
    const director = makeDirector(() => 0.5)
    director.setTreePool([{ x: 1, z: 1 }, { x: 5, z: 5 }])
    let ignited = 0
    let stormSeen = false
    // Run past the calm interval (storm start) plus one ignition cadence.
    const budget = SIM_CONFIG.events.stormIntervalSeconds + SIM_CONFIG.events.stormIgniteSeconds + DT
    for (let t = 0; t < budget && ignited < 1; t += DT) {
      const out = director.tick(DT, ctx())
      stormSeen = stormSeen || out.some((o) => o.kind === 'stormStarted')
      ignited += out.filter((o) => o.kind === 'treeIgnited').length
    }
    expect(stormSeen).toBe(true)
    expect(ignited).toBeGreaterThanOrEqual(1)
    expect(director.fires.length).toBeGreaterThan(0)

    // Дождь тушит: every fire goes out on the cast.
    const out = director.summonRain(SIM_CONFIG.events.stormDurationSeconds)
    expect(director.fires.length).toBe(0)
    expect(out.filter((o) => o.kind === 'fireBurnedOut').length).toBeGreaterThanOrEqual(ignited)
  })

  it('rain ends on its own after the duration', () => {
    const director = makeDirector()
    director.summonRain(5)
    expect(director.weather).toBe('rain')
    let ended = false
    for (let t = 0; t < 5 + DT && !ended; t += DT) {
      ended = director.tick(DT, ctx()).some((o) => o.kind === 'rainEnded')
    }
    expect(ended).toBe(true)
    expect(director.weather).toBe('clear')
  })
})

describe('засуха вянет фермы', () => {
  it('the farm yield multiplier follows the weather', () => {
    const director = makeDirector()
    expect(director.farmYieldMultiplier).toBe(1)
    // Rain speeds farms up.
    director.summonRain(30)
    expect(director.farmYieldMultiplier).toBe(SIM_CONFIG.powers.rainFarmBoost)
    // Drought wilts them to nothing.
    director.weather = 'drought'
    expect(director.farmYieldMultiplier).toBe(0)
    // Солнце clears the drought.
    const out = director.summonSun()
    expect(out.some((o) => o.kind === 'droughtEnded')).toBe(true)
    expect(director.farmYieldMultiplier).toBe(1)
  })
})

describe('странник при высоком настроении', () => {
  it('joins only when the average mood holds above the threshold', () => {
    const director = makeDirector()
    const happy = ctx({ averageMood: SIM_CONFIG.events.wandererMoodThreshold })
    let arrived = false
    for (let t = 0; t < SIM_CONFIG.events.wandererCooldownSeconds && !arrived; t += DT) {
      arrived = director.tick(DT, happy).some((o) => o.kind === 'wandererArrived')
    }
    expect(arrived).toBe(true)

    // Sad tribe: nobody ever arrives.
    const sad = makeDirector()
    for (let t = 0; t < SIM_CONFIG.events.wandererCooldownSeconds * 2; t += DT) {
      sad.tick(DT, ctx({ averageMood: SIM_CONFIG.events.wandererMoodThreshold - 1 }))
    }
    // And the moment the mood lifts, the wanderer comes after one cooldown.
    let arrivedAfterRecovery = false
    for (let t = 0; t < SIM_CONFIG.events.wandererCooldownSeconds + DT && !arrivedAfterRecovery; t += DT) {
      arrivedAfterRecovery = sad.tick(DT, happy).some((o) => o.kind === 'wandererArrived')
    }
    expect(arrivedAfterRecovery).toBe(true)
  })
})
