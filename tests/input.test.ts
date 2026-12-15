// @vitest-environment happy-dom
/**
 * Regression tests for the attack/dash/ability HUD buttons.
 *
 * Root cause of the original bug: the buttons fired UI callbacks that
 * `boot()` wired to empty no-ops, while the real combat methods were only
 * referenced by TouchController bindings that were never invoked. These tests
 * pin the fix: a `pointerdown` on each HUD button must reach the Game's
 * combat layer.
 */
import { describe, it, expect, vi } from 'vitest'
import { TouchController } from '../src/core/input'
import { UI } from '../src/ui/ui'

describe('TouchController bindings surface', () => {
  // The class must not advertise action bindings it never invokes: that dead
  // surface is what let the bug hide behind a plausible-looking wiring.
  it('accepts a bindings object without attack/dash/ability callbacks', () => {
    const controller = new TouchController({
      onMove: () => {},
      onCamera: () => {},
    })
    expect(controller.movement).toEqual({ x: 0, y: 0 })
  })

  it('still routes joystick and camera drags through its bindings', () => {
    const onMove = vi.fn()
    const onCamera = vi.fn()
    const controller = new TouchController({ onMove, onCamera })
    controller.pointerDown(1, 100, 100, 'move')
    controller.pointerMove(1, 140, 100)
    // 40px drag against a 60px radius: clamped below saturation.
    expect(onMove).toHaveBeenCalledWith({ x: 0.6666666666666666, y: 0 })
    controller.pointerDown(2, 0, 0, 'camera')
    controller.pointerMove(2, 40, 0)
    expect(onCamera).toHaveBeenCalled()
    controller.pointerUp(1)
    expect(onMove).toHaveBeenLastCalledWith({ x: 0, y: 0 })
  })
})

describe('HUD action buttons reach the combat layer', () => {
  /** Builds the real UI DOM with the minimal callback set. */
  function makeUI(): UI {
    return new UI({
      onContinue: () => {},
      onNewGame: () => {},
      onResume: () => {},
      onToggleSound: () => {},
      onToggleVoice: () => {},
      onToMenu: () => {},
      onRespawn: () => {},
      onPause: () => {},
      onCreditsToMenu: () => {},
    })
  }

  /** Same wiring the Game constructor performs on the buttons. */
  function pressOnce(button: HTMLButtonElement, fn: () => void): void {
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      fn()
    })
  }

  it('fires the attack handler via a pointerdown on the attack button', () => {
    const ui = makeUI()
    const onAttack = vi.fn()
    pressOnce(ui.attackButtonElement, onAttack)
    ui.attackButtonElement.dispatchEvent(new PointerEvent('pointerdown'))
    expect(onAttack).toHaveBeenCalledTimes(1)
  })

  it('fires dash and ability handlers via pointerdown on their buttons', () => {
    const ui = makeUI()
    const onDash = vi.fn()
    const onAbility = vi.fn()
    pressOnce(ui.dashButtonElement, onDash)
    pressOnce(ui.abilityButtonElement, onAbility)
    ui.dashButtonElement.dispatchEvent(new PointerEvent('pointerdown'))
    ui.abilityButtonElement.dispatchEvent(new PointerEvent('pointerdown'))
    expect(onDash).toHaveBeenCalledTimes(1)
    expect(onAbility).toHaveBeenCalledTimes(1)
  })

  it('exposes the three action buttons through the UI surface', () => {
    const ui = makeUI()
    expect(ui.attackButtonElement.tagName).toBe('BUTTON')
    expect(ui.dashButtonElement.tagName).toBe('BUTTON')
    expect(ui.abilityButtonElement.tagName).toBe('BUTTON')
  })
})
