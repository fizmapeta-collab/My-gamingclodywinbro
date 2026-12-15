/**
 * Уровни мастерства (правка владельца 15.12, спека art_Bq4aCv5s
 * «Развитие каждого жителя»): опыт копится только от реально
 * выполненной работы — эффектов, применённых поселением. Ветки:
 * собиратель / строитель / земледелец / жрец; уровни новичок →
 * умелец → мастер. Уровень даёт видимый бонус (работает быстрее,
 * носит больше) и значок над головой. Чистая логика: без THREE и DOM.
 */
import type { SimConfig } from './config'
import { ageInDays, lifeStage } from './growth'
import type { SimEffect, Villager } from './villager'

export type SkillBranch = 'gatherer' | 'builder' | 'farmer' | 'priest'

export type SkillLevel = 'novice' | 'skilled' | 'master'

/** Опыт жителя по веткам; ноль там, где он ещё не работал. */
export type SkillXp = Readonly<Record<SkillBranch, number>>

export const SKILL_BRANCHES: readonly SkillBranch[] = ['gatherer', 'builder', 'farmer', 'priest']

/** Название ветки — карточка жителя. */
export const BRANCH_LABELS: Readonly<Record<SkillBranch, string>> = {
  gatherer: 'собиратель',
  builder: 'строитель',
  farmer: 'земледелец',
  priest: 'жрец',
}

/** Название уровня — карточка жителя. */
export const LEVEL_LABELS: Readonly<Record<SkillLevel, string>> = {
  novice: 'новичок',
  skilled: 'умелец',
  master: 'мастер',
}

function emptyXp(): Record<SkillBranch, number> {
  return { gatherer: 0, builder: 0, farmer: 0, priest: 0 }
}

/** Уровень по накопленному опыту (пороги из config.skills). */
export function levelFor(xp: number, config: SimConfig): SkillLevel {
  if (xp >= config.skills.masterXp) return 'master'
  if (xp >= config.skills.skilledXp) return 'skilled'
  return 'novice'
}

/** Роль — ветка с наибольшим опытом; новичок без опыта — собиратель. */
export function bestBranch(xp: SkillXp | undefined): SkillBranch {
  let best: SkillBranch = 'gatherer'
  let bestXp = -1
  for (const branch of SKILL_BRANCHES) {
    const value = xp?.[branch] ?? 0
    if (value > bestXp) {
      best = branch
      bestXp = value
    }
  }
  return best
}

/** Множитель скорости работы (к gatherSeconds/buildSeconds). */
export function workSpeedMultiplier(level: SkillLevel, config: SimConfig): number {
  return config.skills.speedPerLevel[LEVEL_INDEX[level]]
}

/** Бонус носимости в единицах груза (к carryAmount). */
export function carryBonus(level: SkillLevel, config: SimConfig): number {
  return config.skills.carryPerLevel[LEVEL_INDEX[level]]
}

const LEVEL_INDEX: Readonly<Record<SkillLevel, 0 | 1 | 2>> = { novice: 0, skilled: 1, master: 2 }

/** Опыт, начисляемый одним применённым эффектом; null — не работа. */
export function xpForEffect(effect: SimEffect, config: SimConfig): { branch: SkillBranch; amount: number } | null {
  switch (effect.type) {
    // Доставка — завершённый цикл сбора: опыт по грузу.
    case 'deliver':
      return { branch: 'gatherer', amount: effect.amount }
    // Разгрузка на стройку — работа носильщика-строителя.
    case 'siteWood':
      return { branch: 'builder', amount: effect.amount }
    // Секунды стройки и работы на ферме — по времени труда.
    case 'build':
      return { branch: 'builder', amount: effect.seconds }
    case 'farmWork':
      return { branch: 'farmer', amount: effect.seconds }
    // Молитва у идола — служение жреца: вера → секунды молитвы.
    case 'faith': {
      const tariff = config.faith.faithPerSecond
      return { branch: 'priest', amount: tariff > 0 ? effect.amount / tariff : 0 }
    }
    default:
      return null
  }
}

/** Читаемое хранилище опыта на жителе (создаётся лениво поселением). */
export function ensureXp(villager: Villager): Record<SkillBranch, number> {
  if (!villager.xp) villager.xp = emptyXp()
  return villager.xp
}

/** Начисляет опыт от применённого эффекта (вызывает Settlement.apply). */
export function grantEffectXp(villager: Villager, effect: SimEffect, config: SimConfig): void {
  const gain = xpForEffect(effect, config)
  if (!gain || gain.amount <= 0) return
  ensureXp(villager)[gain.branch] += gain.amount
}

/** Суммарный опыт — «мастер поселения» выбирается по нему. */
export function totalXp(xp: SkillXp | undefined): number {
  if (!xp) return 0
  return SKILL_BRANCHES.reduce((sum, branch) => sum + (xp[branch] ?? 0), 0)
}

/** Уровень жителя по его лучшей ветке (без опыта — новичок). */
export function villagerLevel(villager: Villager, config: SimConfig): SkillLevel {
  const branch = bestBranch(villager.xp ?? emptyXp())
  return levelFor(villager.xp?.[branch] ?? 0, config)
}

// ── Карточка жителя ────────────────────────────────────────────────────────

export interface VillagerCardData {
  readonly id: number
  readonly name: string
  /** Возраст в игровых днях. */
  readonly ageDays: number
  readonly stage: 'child' | 'adult' | 'elder'
  readonly branch: SkillBranch
  readonly level: SkillLevel
  readonly mood: number
  /** Мастер поселения — золотая рамка карточки. */
  readonly isVillageMaster: boolean
}

/** Данные карточки: чистая функция над жителем и его соседями. */
export function villagerCard(
  villager: Villager,
  era: number,
  config: SimConfig,
  isVillageMaster: boolean,
): VillagerCardData {
  const branch = bestBranch(villager.xp)
  return {
    id: villager.id,
    name: villager.name,
    ageDays: ageInDays(villager.age),
    stage: lifeStage(villager.age, era, config),
    branch,
    level: levelFor(villager.xp?.[branch] ?? 0, config),
    mood: Math.round(villager.mood),
    isVillageMaster,
  }
}
