import { describe, expect, it } from 'vitest'
import {
  CASE_DUPLICATE_REFUND,
  CASE_RARITY_WEIGHTS,
  DEFAULT_SKIN,
  RARITY_ORDER,
  RARITY_PRICES,
  SKINS,
  buySkin,
  createInventory,
  equipSkin,
  equippedSkinFor,
  openCase,
  skinById,
  skinsForWeapon,
} from '../src/game/shop'
import { WEAPON_ORDER } from '../src/game/weapons'

const SEQUENCE = (values: number[]): (() => number) => {
  let i = 0
  return (): number => values[(i += 1) - 1] ?? 0
}

describe('skin shop', () => {
  it('has four rarities per weapon with unique ids, defaults owned', () => {
    for (const weapon of WEAPON_ORDER) {
      const skins = skinsForWeapon(weapon)
      expect(skins.map((s) => s.rarity)).toEqual(RARITY_ORDER)
    }
    expect(new Set(SKINS.map((s) => s.id)).size).toBe(SKINS.length)
    const inv = createInventory()
    for (const id of Object.values(DEFAULT_SKIN)) {
      expect(inv.owned).toContain(id)
      expect(inv.equipped[skinById(id)?.weapon ?? 'rifle']).toBe(id)
    }
  })

  it('buying deducts the rarity price and adds the skin', () => {
    const inv = { ...createInventory(), currency: RARITY_PRICES.rare }
    const result = buySkin(inv, 'rifle-rare')
    expect(result.error).toBeNull()
    expect(result.inventory.currency).toBe(0)
    expect(result.inventory.owned).toContain('rifle-rare')
    // Original untouched (pure).
    expect(inv.owned).not.toContain('rifle-rare')
  })

  it('refuses duplicates, unknown skins and unaffordable prices', () => {
    const inv = { ...createInventory(), currency: RARITY_PRICES.common - 1 }
    expect(buySkin(inv, DEFAULT_SKIN.rifle).error).toBe('already-owned')
    expect(buySkin(inv, 'no-such-skin').error).toBe('unknown-skin')
    const poor = buySkin(inv, 'rifle-rare')
    expect(poor.error).toBe('insufficient-funds')
    expect(poor.inventory).toBe(inv)
  })

  it('equipping an owned skin changes the loadout; foreign skins refuse', () => {
    const inv = { ...createInventory(), owned: [...createInventory().owned, 'pistol-epic'] }
    const next = equipSkin(inv, 'pistol-epic')
    expect(next?.equipped.pistol).toBe('pistol-epic')
    expect(equippedSkinFor(next as typeof inv, 'pistol').id).toBe('pistol-epic')
    expect(equipSkin(inv, 'pistol-legendary')).toBeNull()
  })

  it('opens a case into an unowned skin with rarity weights', () => {
    const inv = { ...createInventory(), cases: 2, currency: 0 }
    // First roll: rng 0.01 lands in common (weight 50 / 100); every common is a
    // default and thus owned → the roll falls back to the unowned pool, index 0.
    const result = openCase(inv, SEQUENCE([0.01, 0.0]))
    expect(result.refund).toBe(0)
    expect(result.granted?.id).toBe('rifle-rare')
    expect(result.inventory.owned).toContain('rifle-rare')
    expect(result.inventory.cases).toBe(1)
  })

  it('grants the rarity the roll picked when one is unowned', () => {
    const inv = { ...createInventory(), owned: [...createInventory().owned, 'pistol-epic'], cases: 1 }
    // roll 0.9 → 90 - (50+30) = 10 → epic bucket (15 wide);
    // the remaining unowned epic is the rifle one, pool index 0.
    const result = openCase(inv, SEQUENCE([0.9, 0.0]))
    expect(result.granted?.rarity).toBe('epic')
    expect(result.granted?.id).toBe('rifle-epic')
  })

  it('refunds currency when every skin is already owned', () => {
    const inv = { ...createInventory(), owned: SKINS.map((s) => s.id), cases: 1 }
    const result = openCase(inv, Math.random)
    expect(result.granted).toBeNull()
    expect(result.inventory.currency).toBe(CASE_DUPLICATE_REFUND)
    expect(result.inventory.cases).toBe(0)
  })

  it('does nothing without a case', () => {
    const inv = createInventory()
    const result = openCase(inv, Math.random)
    expect(result.granted).toBeNull()
    expect(result.inventory).toBe(inv)
  })

  it('weights the rarity roll as documented', () => {
    expect(CASE_RARITY_WEIGHTS.legendary).toBeLessThan(CASE_RARITY_WEIGHTS.epic)
    expect(CASE_RARITY_WEIGHTS.epic).toBeLessThan(CASE_RARITY_WEIGHTS.rare)
    expect(CASE_RARITY_WEIGHTS.rare).toBeLessThan(CASE_RARITY_WEIGHTS.common)
  })
})
