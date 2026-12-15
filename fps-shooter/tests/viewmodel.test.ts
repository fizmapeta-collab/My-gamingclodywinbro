import { describe, expect, it } from 'vitest'
import { bodyColorOf, buildViewmodel, applySkin } from '../src/game/viewmodel'
import { DEFAULT_SKIN, skinById } from '../src/game/shop'
import { WEAPON_ORDER } from '../src/game/weapons'

describe('viewmodel', () => {
  it('builds a painted model per weapon', () => {
    for (const weapon of WEAPON_ORDER) {
      const skin = skinById(DEFAULT_SKIN[weapon]) as NonNullable<ReturnType<typeof skinById>>
      const parts = buildViewmodel(weapon, skin)
      expect(parts.group.name).toBe(`viewmodel-${weapon}`)
      expect(parts.painted.get('body')).toBeDefined()
      // Every part got a paint decision (body/accent/grip).
      expect([...parts.painted.keys()].some((k) => k.startsWith('paint:'))).toBe(true)
      expect(bodyColorOf(parts)).toBe(skin.body)
    }
  })

  it('repaints to the equipped skin — the equip-changes-the-model observable', () => {
    const common = skinById('rifle-common') as NonNullable<ReturnType<typeof skinById>>
    const legendary = skinById('rifle-legendary') as NonNullable<ReturnType<typeof skinById>>
    const parts = buildViewmodel('rifle', common)
    expect(bodyColorOf(parts)).not.toBe(legendary.body)
    applySkin(parts, legendary)
    expect(bodyColorOf(parts)).toBe(legendary.body)
    // Rebuild from scratch lands on the same paint (equip → new model).
    expect(bodyColorOf(buildViewmodel('rifle', legendary))).toBe(legendary.body)
  })
})
