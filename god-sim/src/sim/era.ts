/**
 * Era thresholds (spec art_Bq4aCv5s §3): Племя → Община → Цивилизация.
 * Era 2 needs 5 huts + the idol (the village prayer spot) + 50 food;
 * era 3 needs 2 farms + a workshop + 150 faith. The Great Temple ends
 * the story: finale scene, then free play.
 */
import type { SimConfig } from './config'

export interface EraProgress {
  epoch: number
  huts: number
  food: number
  faith: number
  farms: number
  workshops: number
  /** The idol exists once the village has a prayer spot. */
  hasIdol: boolean
  templeBuilt: boolean
}

/** Population cap for an era (1-based). Era 4+ stays at the era-3 cap. */
export function popCap(epoch: number, config: SimConfig): number {
  const caps = config.era.popCaps
  return caps[Math.min(epoch, caps.length) - 1] ?? caps[caps.length - 1] ?? config.limits.maxVillagers
}

/** Era 1 → 2: 5 хижин + идол + 50 еды. */
export function era2Ready(p: EraProgress, config: SimConfig): boolean {
  return p.huts >= config.era.era2Huts && p.food >= config.era.era2Food && p.hasIdol
}

/** Era 2 → 3: фермы ×2 + мастерская + 150 веры. */
export function era3Ready(p: EraProgress, config: SimConfig): boolean {
  return p.farms >= config.era.era3Farms && p.workshops >= config.era.era3Workshops && p.faith >= config.era.era3Faith
}

/** Which era transition is ready right now; null when none is. */
export function readyEraTransition(p: EraProgress, config: SimConfig): 2 | 3 | null {
  if (p.epoch === 1 && era2Ready(p, config)) return 2
  if (p.epoch === 2 && era3Ready(p, config)) return 3
  return null
}

/** Human-readable unmet requirements — the HUD progress hints. */
export function eraUnmet(p: EraProgress, config: SimConfig): string[] {
  const unmet: string[] = []
  if (p.epoch === 1) {
    if (p.huts < config.era.era2Huts) unmet.push(`хижины: ${p.huts}/${config.era.era2Huts}`)
    if (!p.hasIdol) unmet.push('идол: нет молитвенного места')
    if (p.food < config.era.era2Food) unmet.push(`еда: ${Math.floor(p.food)}/${config.era.era2Food}`)
  } else if (p.epoch === 2) {
    if (p.farms < config.era.era3Farms) unmet.push(`фермы: ${p.farms}/${config.era.era3Farms}`)
    if (p.workshops < config.era.era3Workshops) unmet.push(`мастерская: ${p.workshops}/${config.era.era3Workshops}`)
    if (p.faith < config.era.era3Faith) unmet.push(`вера: ${Math.floor(p.faith)}/${config.era.era3Faith}`)
  } else if (!p.templeBuilt) {
    unmet.push('Великий храм')
  }
  return unmet
}
