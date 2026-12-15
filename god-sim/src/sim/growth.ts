/**
 * Взросление (правка владельца 15.12, спека art_Bq4aCv5s «Развитие
 * каждого жителя»): стадия жизни — чистая функция возраста, поэтому она
 * не может рассинхронизироваться с `Villager.age` и не требует
 * сохранения. Ребёнок растёт (масштаб модели), взрослый работает,
 * старик седеет и сгорбливается — а уходит по-старости через уже
 * работающую смерть этапа 3 (config.death).
 */
import type { SimConfig } from './config'

/** Один игровой день в секундах симуляции (день/ночь из sky.ts). */
export const DAY_LENGTH_SECONDS = 120

export type LifeStage = 'child' | 'adult' | 'elder'

/** Возраст в игровых днях — карточка жителя показывает его. */
export function ageInDays(ageSeconds: number): number {
  return Math.floor(ageSeconds / DAY_LENGTH_SECONDS)
}

/**
 * Стадия жизни. Старость наступает за `elderYears` игровых дней до
 * смерти от старости (`lifespanSeconds`); в эпохах до `oldAgeEra`
 * старения нет — жители остаются взрослыми до конца.
 */
export function lifeStage(ageSeconds: number, era: number, config: SimConfig): LifeStage {
  if (ageSeconds < config.growth.childDays * DAY_LENGTH_SECONDS) return 'child'
  if (era < config.death.oldAgeEra) return 'adult'
  const elderAge = config.death.lifespanSeconds - config.growth.elderYears * DAY_LENGTH_SECONDS
  return ageSeconds >= elderAge ? 'elder' : 'adult'
}

/**
 * Масштаб модели: ребёнок растёт от `childStartScale` до 1 линейно по
 * детству; взрослый и старик — полный рост (сгорбленность старика —
 * наклон рига в рендере, не масштаб).
 */
export function modelScale(ageSeconds: number, config: SimConfig): number {
  const childhood = config.growth.childDays * DAY_LENGTH_SECONDS
  if (ageSeconds >= childhood) return 1
  const t = Math.max(0, Math.min(1, ageSeconds / childhood))
  const start = config.growth.childStartScale
  return start + (1 - start) * t
}
