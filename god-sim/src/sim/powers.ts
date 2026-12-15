/**
 * Силы бога (spec art_Bq4aCv5s §3, правка владельца 15.12): у каждой
 * силы цена в вере, недостаток веры блокирует применение. Чистые
 * функции над числом веры — применение (мир, жители) делает вызывающий
 * код через settlement/EventDirector.
 */
import type { SimConfig } from './config'

export type GodPowerId = 'inspire' | 'rain' | 'sun' | 'lightning' | 'blessing'

export interface PowerSpec {
  readonly id: GodPowerId
  readonly label: string
  /** Faith cost from config.powers. */
  readonly cost: (c: SimConfig) => number
  /** Targeted powers apply at a tap point; global ones on the button. */
  readonly targeted: boolean
}

export const GOD_POWERS: readonly PowerSpec[] = [
  { id: 'inspire', label: '✨ Вдохновение', cost: (c) => c.powers.inspireCost, targeted: false },
  { id: 'rain', label: '🌧 Дождь', cost: (c) => c.powers.rainCost, targeted: false },
  { id: 'sun', label: '☀ Солнце', cost: (c) => c.powers.sunCost, targeted: false },
  { id: 'lightning', label: '⚡ Молния', cost: (c) => c.powers.lightningCost, targeted: true },
  { id: 'blessing', label: '🙏 Благословение', cost: (c) => c.powers.blessingCost, targeted: true },
]

export function powerCost(id: GodPowerId, config: SimConfig): number {
  return GOD_POWERS.find((p) => p.id === id)?.cost(config) ?? 0
}

export type CastResult = { ok: true } | { ok: false; reason: 'not-enough-faith' }

/** Недостаток веры блокирует применение — единственная проверка цены. */
export function canCastPower(faith: number, id: GodPowerId, config: SimConfig): CastResult {
  if (faith < powerCost(id, config)) return { ok: false, reason: 'not-enough-faith' }
  return { ok: true }
}
