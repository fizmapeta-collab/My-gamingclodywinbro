/**
 * Skin shop (spec art_08v4uNOl, Этап-3): a skin showcase per weapon with
 * four rarities, rarity-priced purchases for battle currency, loadout
 * equipping and case rewards. Pure logic over plain fields; the catalog
 * and prices are data the shop UI and the viewmodel both read.
 */

import type { WeaponId } from './weapons'

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary'

export const RARITY_ORDER: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary']

export const RARITY_LABELS: Record<Rarity, string> = {
  common: 'Обычный',
  rare: 'Редкий',
  epic: 'Эпический',
  legendary: 'Легендарный',
}

/** Battle-currency price per rarity. */
export const RARITY_PRICES: Record<Rarity, number> = {
  common: 100,
  rare: 250,
  epic: 600,
  legendary: 1200,
}

/** UI + viewmodel accent colors per rarity. */
export const RARITY_COLORS: Record<Rarity, number> = {
  common: 0x9aa5b1,
  rare: 0x3f7fd4,
  epic: 0x8a4fd4,
  legendary: 0xe0a020,
}

export interface SkinDef {
  id: string
  weapon: WeaponId
  label: string
  rarity: Rarity
  /** Viewmodel palette: body + accent paint. */
  body: number
  accent: number
}

function skinsFor(weapon: WeaponId, entries: [string, Rarity, number, number][]): SkinDef[] {
  return entries.map(([label, rarity, body, accent]) => ({
    id: `${weapon}-${rarity}`,
    weapon,
    label,
    rarity,
    body,
    accent,
  }))
}

/**
 * The full catalog: four rarities per weapon. The common skin of each
 * weapon ships owned and equipped — the default look.
 */
export const SKINS: readonly SkinDef[] = [
  ...skinsFor('rifle', [
    ['Штатный', 'common', 0x6d5a3f, 0x3a3328],
    ['Пустынный змей', 'rare', 0xc2a05a, 0x8a6f3a],
    ['Городской страж', 'epic', 0x4a5f7d, 0x22303f],
    ['Золотой барс', 'legendary', 0xe0b438, 0x7a5c10],
  ]),
  ...skinsFor('pistol', [
    ['Штатный', 'common', 0x5a5a5a, 0x333333],
    ['И нефритовый', 'rare', 0x7fc2a0, 0x2f6f52],
    ['Багровый клинок', 'epic', 0xa03248, 0x4f1420],
    ['Плазменный', 'legendary', 0x28d8e0, 0x0f6f7d],
  ]),
  ...skinsFor('sniper', [
    ['Штатная', 'common', 0x4f5a44, 0x2a3026],
    ['Тайга', 'rare', 0x3f6f4f, 0x1f3a2a],
    ['Полночь', 'epic', 0x2a2f4f, 0x12163a],
    ['Драконье дыхание', 'legendary', 0xd4502a, 0x6f1f0f],
  ]),
  ...skinsFor('knife', [
    ['Штатный', 'common', 0x8a8a8a, 0x4a4a4a],
    ['Морская сталь', 'rare', 0x5a8fb0, 0x2a4f6f],
    ['Обсидиан', 'epic', 0x30303a, 0x121218],
    ['Радужный', 'legendary', 0xd448a0, 0x48d4c0],
  ]),
]

export const DEFAULT_SKIN: Record<WeaponId, string> = {
  rifle: 'rifle-common',
  pistol: 'pistol-common',
  sniper: 'sniper-common',
  knife: 'knife-common',
}

/** Currency refunded when a case lands on an owned skin. */
export const CASE_DUPLICATE_REFUND = 200

const SKINS_BY_ID: ReadonlyMap<string, SkinDef> = new Map(SKINS.map((s) => [s.id, s]))

export function skinById(id: string): SkinDef | undefined {
  return SKINS_BY_ID.get(id)
}

/** Weighted case roll: rarity weights, then any skin of that rarity. Pure in rng. */
export const CASE_RARITY_WEIGHTS: Record<Rarity, number> = {
  common: 50,
  rare: 30,
  epic: 15,
  legendary: 5,
}

export interface Inventory {
  /** Battle currency. */
  currency: number
  /** Owned skin ids. */
  owned: string[]
  /** Equipped skin id per weapon. */
  equipped: Partial<Record<WeaponId, string>>
  /** Unopened case rewards. */
  cases: number
}

export function createInventory(): Inventory {
  return {
    currency: 0,
    owned: Object.values(DEFAULT_SKIN),
    equipped: { ...DEFAULT_SKIN },
    cases: 0,
  }
}

export type ShopError = 'unknown-skin' | 'already-owned' | 'insufficient-funds'

export interface BuyResult {
  inventory: Inventory
  error: ShopError | null
}

/** Buying: deducts the rarity price and adds the skin. Pure. */
export function buySkin(inventory: Inventory, skinId: string): BuyResult {
  const skin = SKINS_BY_ID.get(skinId)
  if (!skin) return { inventory, error: 'unknown-skin' }
  if (inventory.owned.includes(skinId)) return { inventory, error: 'already-owned' }
  const price = RARITY_PRICES[skin.rarity]
  if (inventory.currency < price) return { inventory, error: 'insufficient-funds' }
  return {
    inventory: {
      ...inventory,
      currency: inventory.currency - price,
      owned: [...inventory.owned, skinId],
    },
    error: null,
  }
}

/** Equipping a weapon's skin; must be owned. Pure; null on foreign skin. */
export function equipSkin(inventory: Inventory, skinId: string): Inventory | null {
  const skin = SKINS_BY_ID.get(skinId)
  if (!skin || !inventory.owned.includes(skinId)) return null
  return { ...inventory, equipped: { ...inventory.equipped, [skin.weapon]: skinId } }
}

/** The equipped (or default) skin for a weapon — what the viewmodel paints. */
export function equippedSkinFor(inventory: Inventory, weapon: WeaponId): SkinDef {
  const id = inventory.equipped[weapon] ?? DEFAULT_SKIN[weapon]
  return SKINS_BY_ID.get(id) ?? (SKINS_BY_ID.get(DEFAULT_SKIN[weapon]) as SkinDef)
}

export interface CaseResult {
  inventory: Inventory
  /** The skin the case granted, or null for a duplicate → currency refund. */
  granted: SkinDef | null
  refund: number
}

/**
 * Opens one case: a rarity-weighted roll among that weapon's rarities.
 * A duplicate pays a fixed refund instead. Pure in `rng`.
 */
export function openCase(inventory: Inventory, rng: () => number): CaseResult {
  if (inventory.cases <= 0) return { inventory, granted: null, refund: 0 }

  const pool = SKINS.filter((s) => !inventory.owned.includes(s.id))
  if (pool.length === 0) {
    return {
      inventory: { ...inventory, cases: inventory.cases - 1, currency: inventory.currency + CASE_DUPLICATE_REFUND },
      granted: null,
      refund: CASE_DUPLICATE_REFUND,
    }
  }
  // Roll a rarity first; if the pool lacks it, fall back to any unowned.
  const totalWeight = RARITY_ORDER.reduce((sum, r) => sum + CASE_RARITY_WEIGHTS[r], 0)
  let roll = rng() * totalWeight
  let pickedRarity: Rarity = RARITY_ORDER[RARITY_ORDER.length - 1] ?? 'legendary'
  for (const rarity of RARITY_ORDER) {
    roll -= CASE_RARITY_WEIGHTS[rarity]
    if (roll <= 0) {
      pickedRarity = rarity
      break
    }
  }
  const candidates = pool.filter((s) => s.rarity === pickedRarity)
  const fromPool = candidates.length > 0 ? candidates : pool
  const granted = fromPool[Math.floor(rng() * fromPool.length)] as SkinDef
  return {
    inventory: {
      ...inventory,
      cases: inventory.cases - 1,
      owned: [...inventory.owned, granted.id],
    },
    granted,
    refund: 0,
  }
}

/** Skins of one weapon in rarity order — the showcase grid. */
export function skinsForWeapon(weapon: WeaponId): SkinDef[] {
  return SKINS.filter((s) => s.weapon === weapon)
}
