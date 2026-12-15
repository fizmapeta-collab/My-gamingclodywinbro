/**
 * Verifying tests for spec art_Bq4aCv5s §3, эпохи: 5 хижин + идол +
 * 50 еды → Община; фермы ×2 + мастерская + 150 веры → Цивилизация;
 * кап населения 8/20/50; Великий храм → финал и свободная игра.
 */
import { describe, expect, it } from 'vitest'
import { SIM_CONFIG } from '../src/sim/config'
import { era2Ready, era3Ready, eraUnmet, popCap, readyEraTransition, type EraProgress } from '../src/sim/era'
import { Settlement } from '../src/sim/settlement'

const zeroRng = (): number => 0

function progress(overrides?: Partial<EraProgress>): EraProgress {
  return {
    epoch: 1,
    huts: 0,
    food: 0,
    faith: 0,
    farms: 0,
    workshops: 0,
    hasIdol: false,
    templeBuilt: false,
    ...overrides,
  }
}

describe('переходы эпох', () => {
  it('era 2 needs 5 huts, the idol and 50 food', () => {
    const cfg = SIM_CONFIG
    expect(era2Ready(progress(), cfg)).toBe(false)
    // Idol missing even with everything else banked.
    expect(era2Ready(progress({ huts: 5, food: 50 }), cfg)).toBe(false)
    expect(era2Ready(progress({ huts: 5, food: 50, hasIdol: true }), cfg)).toBe(true)
    // Any shortfall holds the transition.
    expect(era2Ready(progress({ huts: 4, food: 50, hasIdol: true }), cfg)).toBe(false)
    expect(era2Ready(progress({ huts: 5, food: 49, hasIdol: true }), cfg)).toBe(false)
  })

  it('era 3 needs 2 farms, a workshop and 150 faith', () => {
    const cfg = SIM_CONFIG
    const base = { epoch: 2, hasIdol: true }
    expect(era3Ready(progress(base), cfg)).toBe(false)
    expect(era3Ready(progress({ ...base, farms: 2, workshops: 1 }), cfg)).toBe(false)
    expect(era3Ready(progress({ ...base, farms: 2, workshops: 1, faith: 150 }), cfg)).toBe(true)
    expect(era3Ready(progress({ ...base, farms: 1, workshops: 1, faith: 150 }), cfg)).toBe(false)
  })

  it('only the current era transition is offered', () => {
    const cfg = SIM_CONFIG
    expect(readyEraTransition(progress({ huts: 5, food: 50, hasIdol: true }), cfg)).toBe(2)
    expect(readyEraTransition(progress({ epoch: 2, farms: 2, workshops: 1, faith: 150 }), cfg)).toBe(3)
    expect(readyEraTransition(progress({ epoch: 3, templeBuilt: true }), cfg)).toBeNull()
  })

  it('the HUD hints name every unmet requirement', () => {
    const hints = eraUnmet(progress(), SIM_CONFIG)
    expect(hints.some((h) => h.includes('хижины'))).toBe(true)
    expect(hints.some((h) => h.includes('идол'))).toBe(true)
    expect(eraUnmet(progress({ epoch: 3 }), SIM_CONFIG)).toEqual(['Великий храм'])
  })
})

describe('кап населения', () => {
  it('is 8 / 20 / 50 by era', () => {
    expect(popCap(1, SIM_CONFIG)).toBe(8)
    expect(popCap(2, SIM_CONFIG)).toBe(20)
    expect(popCap(3, SIM_CONFIG)).toBe(50)
  })

  it('births stop at the era cap even with housing to spare', () => {
    const s = new Settlement({
      stockpile: { x: 0, z: 0 },
      spots: { wood: { x: 10, z: 0 }, stone: { x: -10, z: 0 }, food: { x: 0, z: 10 } },
      rng: zeroRng,
    })
    s.placeFirstVillagers(0, 0)
    // A parent palace of huts and endless food — the cap alone must hold.
    for (let i = 0; i < 5; i += 1) s.huts.push({ x: i * 3, z: 0 })
    s.resources.food = 1000
    for (let t = 0; t < 600; t += 0.25) s.tick(0.25)
    expect(s.villagers.length).toBe(8)
  })
})

describe('Великий храм', () => {
  it('finishes the story when a villager completes the build — finale flag, then free play', () => {
    const s = new Settlement({
      stockpile: { x: 0, z: 0 },
      spots: { wood: { x: 10, z: 0 }, stone: { x: 10, z: 0 }, food: { x: 0, z: 10 } },
      rng: zeroRng,
    })
    s.epoch = 3
    s.resources.stone = SIM_CONFIG.era.templeStoneCost
    const site = s.placeSite('temple', 2, 2)
    if (!site) throw new Error('site placement refused')
    expect(s.templeBuilt).toBe(false)
    // Камень платится сразу, дерево жители принесут на стройку.
    expect(s.resources.stone).toBe(0)
    expect(site.woodNeeded).toBe(SIM_CONFIG.era.templeWoodCost)

    s.placeFirstVillagers(0, 0)
    // All wood is on site: the villagers go straight to hammering.
    site.woodDelivered = site.woodNeeded
    s.resources.food = 1000
    // 18 s of build work per the config, plus walking — tick past it.
    for (let t = 0; t < SIM_CONFIG.work.buildSeconds * 2 + 20 && !s.templeBuilt; t += 0.25) {
      for (const v of s.villagers) {
        v.hunger = 100
        v.energy = 100
      }
      s.tick(0.25)
    }
    expect(s.templeBuilt).toBe(true)
    expect(readyEraTransition({ epoch: 3, huts: s.huts.length, food: 0, faith: 0, farms: 0, workshops: 0, hasIdol: true, templeBuilt: true }, SIM_CONFIG)).toBeNull()
    // Финальная сцена → свободная игра: the era gate never re-fires.
    expect(eraUnmet({ epoch: 3, huts: 0, food: 0, faith: 0, farms: 0, workshops: 0, hasIdol: true, templeBuilt: true }, SIM_CONFIG)).toEqual([])
  })
})
