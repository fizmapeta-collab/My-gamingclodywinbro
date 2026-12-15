/**
 * Verifying tests for spec art_Bq4aCv5s «Развитие каждого жителя»
 * (правка владельца 15.12): рост ребёнка по дням, набор уровня от
 * реально выполненной работы, бонус скорости/носилок, карточка по
 * тапу, старость в поздних эпохах. Deterministic: injected rng,
 * fixed dt ticks.
 */
import { describe, expect, it } from 'vitest'
import { SIM_CONFIG } from '../src/sim/config'
import { DAY_LENGTH_SECONDS, lifeStage, modelScale } from '../src/sim/growth'
import { Settlement } from '../src/sim/settlement'
import {
  bestBranch,
  carryBonus,
  levelFor,
  villagerLevel,
  workSpeedMultiplier,
} from '../src/sim/skills'
import { createVillager, stepVillager, type WorldView } from '../src/sim/villager'

const DT = 0.25
const zeroRng = (): number => 0

function makeSettlement(): Settlement {
  const s = new Settlement({
    stockpile: { x: 0, z: 0 },
    spots: { wood: { x: 10, z: 0 }, stone: { x: -10, z: 0 }, food: { x: 0, z: 10 } },
    rng: zeroRng,
  })
  return s
}

function tickFor(seconds: number, fn: (dt: number) => void): void {
  for (let t = 0; t < seconds; t += DT) fn(DT)
}

describe('рост ребёнка по дням', () => {
  it('a newborn is a child at reduced scale and grows to a working adult', () => {
    const s = makeSettlement()
    s.placeFirstVillagers(0, 0)
    s.huts.push({ x: 2, z: 2 })
    s.resources.food = 100
    // Прогрев до рождения: интервал рождений + запас.
    tickFor(SIM_CONFIG.birth.intervalSeconds + 1, (dt) => s.tick(dt))
    const born = s.villagers.find((v) => v.id > 2)
    expect(born).toBeDefined()
    if (!born) return
    expect(born.age).toBeLessThan(DAY_LENGTH_SECONDS)
    expect(lifeStage(born.age, s.epoch, SIM_CONFIG)).toBe('child')
    // Ребёнок меньше взрослого: масштаб растёт от childStartScale.
    expect(modelScale(born.age, SIM_CONFIG)).toBeLessThan(1)
    expect(modelScale(0, SIM_CONFIG)).toBe(SIM_CONFIG.growth.childStartScale)

    // Через childDays игровых дней — взрослый работник с полным ростом.
    const adultAge = SIM_CONFIG.growth.childDays * DAY_LENGTH_SECONDS
    tickFor(adultAge - born.age + 1, (dt) => s.tick(dt))
    expect(lifeStage(born.age, s.epoch, SIM_CONFIG)).toBe('adult')
    expect(modelScale(born.age, SIM_CONFIG)).toBe(1)
    // Взрослый получает работу (не простой вечно): задача назначается.
    expect(born.task).not.toBe(null)
  })

  it('a child never takes a work task while growing up', () => {
    const s = makeSettlement()
    s.placeFirstVillagers(0, 0)
    const child = s.spawnVillager(0, 0, 0)
    s.resources.food = 100
    // Полдетства: никаких gather/farm/construct/pray задач.
    tickFor(SIM_CONFIG.growth.childDays * DAY_LENGTH_SECONDS / 2, (dt) => s.tick(dt))
    expect(child.task?.kind).not.toBe('gather')
    expect(child.task?.kind).not.toBe('farm')
    expect(child.task?.kind).not.toBe('construct')
    expect(child.task?.kind).not.toBe('pray')
  })
})

describe('набор уровня от работы', () => {
  it('a gatherer earns xp per delivered load and levels up through the thresholds', () => {
    const s = makeSettlement()
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    // Хижина закрывает автостройку (жильё 3 ≥ 2), еда ниже резерва —
    // поселенцы собирают еду: опыт копится только от реальной работы.
    s.huts.push({ x: 2, z: 2 })
    s.resources.food = 0

    // Цикл сбора ≈ 15с (путь + сбор + молитва); 8 доставок дают умельца.
    tickFor(SIM_CONFIG.skills.skilledXp / SIM_CONFIG.work.carryAmount * 40 + 40, (dt) => s.tick(dt))
    const xp = v.xp?.gatherer ?? 0
    expect(xp).toBeGreaterThan(0)
    expect(levelFor(xp, SIM_CONFIG)).not.toBe('novice')
    expect(villagerLevel(v, SIM_CONFIG)).not.toBe('novice')
  })

  it('the role is the branch with the most xp', () => {
    expect(bestBranch({ gatherer: 10, builder: 5, farmer: 0, priest: 0 })).toBe('gatherer')
    expect(bestBranch({ gatherer: 0, builder: 0, farmer: 7, priest: 3 })).toBe('farmer')
    // Без опыта — собиратель по умолчанию.
    expect(bestBranch(undefined)).toBe('gatherer')
  })

  it('idle and walking earn no xp — only applied work effects do', () => {
    const v = createVillager(1, 'Айна', 0, 0, 0)
    v.age = SIM_CONFIG.growth.childDays * DAY_LENGTH_SECONDS
    const world: WorldView = {
      config: SIM_CONFIG,
      stockpile: { x: 0, z: 0 },
      stock: (): number => 0,
      gatherSpot: (): null => null,
      buildSite: (): null => null,
      idol: (): null => null,
      rng: zeroRng,
    }
    // Нечего делать: житель просто ходит у склада.
    for (let t = 0; t < 200; t += 1) stepVillager(v, world, DT)
    expect(v.xp?.gatherer ?? 0).toBe(0)
    expect(villagerLevel(v, SIM_CONFIG)).toBe('novice')
  })
})

describe('бонус скорости и носилок', () => {
  it('a master gathers faster and carries more than a novice', () => {
    const mult = workSpeedMultiplier('master', SIM_CONFIG)
    expect(mult).toBeGreaterThan(1)
    expect(workSpeedMultiplier('novice', SIM_CONFIG)).toBe(1)
    expect(carryBonus('master', SIM_CONFIG)).toBeGreaterThan(0)
    expect(carryBonus('novice', SIM_CONFIG)).toBe(0)

    // Видимый эффект: мастер завершает сбор быстрее новичка.
    const gatherSeconds = (level: 'novice' | 'master'): number => {
      const v = createVillager(1, 'Тест', 0, 0, 0)
      v.age = SIM_CONFIG.growth.childDays * DAY_LENGTH_SECONDS
      if (level === 'master') {
        v.xp = { gatherer: SIM_CONFIG.skills.masterXp, builder: 0, farmer: 0, priest: 0 }
      }
      const world: WorldView = {
        config: SIM_CONFIG,
        stockpile: { x: 0, z: 0 },
        // Еда ниже резерва — поселенец идёт собирать (иначе простой).
        stock: (kind) => (kind === 'food' ? 0 : 100),
        gatherSpot: (kind) => (kind === 'food' ? { x: 0.1, z: 0 } : null),
        buildSite: (): null => null,
        idol: (): null => null,
        rng: zeroRng,
      }
      let elapsed = 0
      // Сбор до груза на спине: чистое время сбора без молитвы.
      while (!v.cargo && elapsed < 100) {
        stepVillager(v, world, DT)
        elapsed += DT
      }
      return elapsed
    }
    expect(gatherSeconds('master')).toBeLessThan(gatherSeconds('novice'))
  })

  it('a master delivers a bigger load per trip', () => {
    const v = createVillager(1, 'Тест', 0, 0, 0)
    v.age = SIM_CONFIG.growth.childDays * DAY_LENGTH_SECONDS
    v.xp = { gatherer: SIM_CONFIG.skills.masterXp, builder: 0, farmer: 0, priest: 0 }
    const world: WorldView = {
      config: SIM_CONFIG,
      stockpile: { x: 0, z: 0 },
      stock: (kind) => (kind === 'food' ? 0 : 100),
      gatherSpot: (kind) => (kind === 'food' ? { x: 0.1, z: 0 } : null),
      buildSite: (): null => null,
      idol: (): null => null,
      rng: zeroRng,
    }
    for (let t = 0; t < 400 && !v.cargo; t += 1) stepVillager(v, world, DT)
    expect(v.cargo?.amount).toBe(SIM_CONFIG.work.carryAmount + carryBonus('master', SIM_CONFIG))
  })
})

describe('карточка по тапу', () => {
  it('returns name, age in days, role, level and mood for the tapped villager', () => {
    const s = makeSettlement()
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    v.mood = 84
    const card = s.cardAt(v.x, v.z, 2)
    expect(card).not.toBeNull()
    if (!card) return
    expect(card.id).toBe(v.id)
    expect(card.name).toBe(v.name)
    expect(card.ageDays).toBe(Math.floor(v.age / DAY_LENGTH_SECONDS))
    expect(card.mood).toBe(84)
    expect(card.level).toBe('novice')
    expect(card.isVillageMaster).toBe(false)
  })

  it('misses when nobody stands within the tap radius', () => {
    const s = makeSettlement()
    s.placeFirstVillagers(0, 0)
    expect(s.cardAt(50, 50, 2)).toBeNull()
  })

  it('the village master — the highest total xp — gets the golden frame flag', () => {
    const s = makeSettlement()
    s.placeFirstVillagers(0, 0)
    const [a, b] = s.villagers
    if (!a || !b) throw new Error('villagers missing')
    a.xp = { gatherer: 50, builder: 0, farmer: 0, priest: 0 }
    b.xp = { gatherer: 10, builder: 0, farmer: 0, priest: 0 }
    const masterCard = s.cardAt(a.x, a.z, 2)
    expect(masterCard?.isVillageMaster).toBe(true)
    const otherCard = s.cardAt(b.x, b.z, 2)
    expect(otherCard?.isVillageMaster).toBe(false)
  })
})

describe('старость в поздних эпохах', () => {
  it('an elder in era 2+ shows the elder stage before dying of old age', () => {
    const s = makeSettlement()
    s.epoch = 2
    s.placeFirstVillagers(0, 0)
    const v = s.villagers[0]
    if (!v) throw new Error('villager missing')
    // Возраст за elderYears до смерти от старости — стадия старика.
    const elderAge = SIM_CONFIG.death.lifespanSeconds - SIM_CONFIG.growth.elderYears * DAY_LENGTH_SECONDS
    v.age = elderAge
    expect(lifeStage(v.age, s.epoch, SIM_CONFIG)).toBe('elder')
    // В эпоху 1 старости нет — тот же возраст остаётся взрослым.
    expect(lifeStage(v.age, 1, SIM_CONFIG)).toBe('adult')
  })

  it('elders still die through the stage-3 old-age death unchanged', () => {
    const s = makeSettlement()
    s.epoch = 2
    s.placeFirstVillagers(0, 0)
    for (const v of s.villagers) v.hunger = 100
    tickFor(SIM_CONFIG.death.lifespanSeconds + SIM_CONFIG.death.blessingWindowSeconds + 1, (dt) => {
      for (const v of s.villagers) v.hunger = 100
      s.tick(dt)
    })
    expect(s.graves.length).toBeGreaterThanOrEqual(1)
    expect(s.graves.every((g) => g.cause === 'oldAge')).toBe(true)
  })
})
