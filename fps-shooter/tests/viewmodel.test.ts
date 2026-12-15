import { describe, expect, it } from 'vitest'
import { createViewModel } from '../src/game/viewmodels'
import { DEFAULT_SKIN, skinById } from '../src/game/shop'
import { WEAPON_ORDER } from '../src/game/weapons'
import { createRampTexture } from '../src/engine/celShading'

describe('viewmodels', () => {
  it('builds a painted animated model per weapon', () => {
    const ramp = createRampTexture()
    for (const weapon of WEAPON_ORDER) {
      const skin = skinById(DEFAULT_SKIN[weapon]) as NonNullable<ReturnType<typeof skinById>>
      const vm = createViewModel(weapon, ramp, skin)
      expect(vm.group.name).toBe(`viewmodel-${weapon}`)
      // The skin paints body + accent — the equip-changes-the-model palette.
      expect(vm.paint.body).toBe(skin.body)
      expect(vm.paint.accent).toBe(skin.accent)
      vm.dispose()
    }
  })

  it('rebuilds in the equipped skin — the equip-changes-the-model observable', () => {
    const ramp = createRampTexture()
    const common = skinById('rifle-common') as NonNullable<ReturnType<typeof skinById>>
    const legendary = skinById('rifle-legendary') as NonNullable<ReturnType<typeof skinById>>
    const vm = createViewModel('rifle', ramp, common)
    expect(vm.paint.body).not.toBe(legendary.body)
    // Rebuild from scratch lands on the new paint (equip → new model).
    expect(createViewModel('rifle', ramp, legendary).paint.body).toBe(legendary.body)
  })
})
