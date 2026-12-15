import { describe, expect, it } from 'vitest'
import { PITCH_LIMIT, applyLook, clampPitch, createLookState, movementBasis } from '../src/game/fpsCamera'
import { FpsTouchController, zoneForPointer, consumeFrameInput, moveVelocity } from '../src/game/touchControls'

describe('FPS camera look math', () => {
  it('changes yaw and pitch by the per-frame delta', () => {
    const before = createLookState()
    const after = applyLook(before, 0.1, -0.05)
    expect(after.yaw).toBeCloseTo(0.1)
    expect(after.pitch).toBeCloseTo(-0.05)
  })

  it('accumulates deltas across frames', () => {
    let look = createLookState()
    look = applyLook(look, 0.1, 0)
    look = applyLook(look, 0.1, 0)
    expect(look.yaw).toBeCloseTo(0.2)
  })

  it('clamps pitch to ±89°', () => {
    expect(clampPitch(PITCH_LIMIT + 0.5)).toBeCloseTo(PITCH_LIMIT)
    expect(clampPitch(-PITCH_LIMIT - 0.5)).toBeCloseTo(-PITCH_LIMIT)
    expect(clampPitch(0.3)).toBeCloseTo(0.3)
  })

  it('a large upward drag clamps instead of flipping the camera', () => {
    const look = applyLook(createLookState(), 0, 999)
    expect(look.pitch).toBeCloseTo(PITCH_LIMIT)
  })

  it('yaw is never clamped', () => {
    const look = applyLook(createLookState(), 20 * Math.PI, 0)
    expect(look.yaw).toBeCloseTo(20 * Math.PI)
  })
})

describe('movementBasis', () => {
  it('faces −Z at yaw 0', () => {
    const basis = movementBasis(0)
    expect(basis.forward[0]).toBeCloseTo(0)
    expect(basis.forward[1]).toBeCloseTo(-1)
  })

  it('strafe is perpendicular to forward', () => {
    const yaw = 0.7
    const basis = movementBasis(yaw)
    const dot = basis.forward[0] * basis.right[0] + basis.forward[1] * basis.right[1]
    expect(dot).toBeCloseTo(0)
  })
})

describe('FpsTouchController aim delta', () => {
  it('reports a per-frame delta, not a cumulative offset', () => {
    let lookCalls = 0
    const touch = new FpsTouchController({ onLook: () => { lookCalls += 1 } })
    touch.pointerDown(1, 100, 100, 'aim')
    touch.pointerMove(1, 110, 90)
    expect(touch.consumeAimDelta()).toEqual({ x: 10, y: -10 })
    // Same finger continues to 115: the next delta is only the increment.
    touch.pointerMove(1, 115, 95)
    expect(touch.consumeAimDelta()).toEqual({ x: 5, y: 5 })
    // Consuming zeroes it — the stick returning to center stops the turn.
    expect(touch.consumeAimDelta()).toEqual({ x: 0, y: 0 })
    expect(lookCalls).toBe(2)
  })

  it('a returned stick produces no further rotation', () => {
    const touch = new FpsTouchController({ onLook: () => {} })
    touch.pointerDown(1, 50, 50, 'aim')
    touch.pointerMove(1, 60, 60)
    touch.pointerUp(1)
    expect(touch.consumeAimDelta()).toEqual({ x: 0, y: 0 })
  })
})

describe('zone isolation by pointerId', () => {
  it('routes a pointer by its down zone and never re-routes it', () => {
    const touch = new FpsTouchController({ onLook: () => {} })
    // Pointer 7 goes down in the aim zone, then slides into the left half.
    touch.pointerDown(7, 900, 300, 'aim')
    touch.pointerMove(7, 100, 300) // crossed to the move half (one −800 event)
    touch.pointerMove(7, 110, 300) // +10
    // The aim delta followed the aim pointer (−790 total); the move zone
    // saw nothing.
    expect(touch.consumeAimDelta().x).toBeCloseTo(-790)
    expect(touch.moveStick()).toEqual({ x: 0, y: 0 })
  })

  it('keeps an aim pointer and a move pointer independent', () => {
    const touch = new FpsTouchController({ onLook: () => {} })
    touch.pointerDown(1, 800, 300, 'aim')
    touch.pointerDown(2, 150, 500, 'move')
    touch.pointerMove(2, 900, 500) // move finger slides across the whole screen
    touch.pointerMove(1, 810, 300) // aim finger moves 10px
    expect(touch.consumeAimDelta().x).toBeCloseTo(10)
    // The move stick reads the move pointer's position, not the aim's.
    expect(touch.moveStick().x).toBe(900)
    touch.pointerUp(1)
    touch.pointerUp(2)
    expect(touch.activePointers).toBe(0)
  })

  it('an unknown pointerId is ignored', () => {
    const touch = new FpsTouchController({ onLook: () => {} })
    touch.pointerMove(99, 10, 10)
    expect(touch.consumeAimDelta()).toEqual({ x: 0, y: 0 })
  })
})

describe('zoneForPointer', () => {
  it('splits the screen in half', () => {
    expect(zoneForPointer(800, 399)).toBe('move')
    expect(zoneForPointer(800, 400)).toBe('aim')
  })
})

describe('consumeFrameInput', () => {
  it('applies the aim sensitivity to the look delta', () => {
    const look = createLookState()
    const frame = consumeFrameInput(look, { x: 100, y: -50 }, { x: 0, y: 0 })
    expect(frame.look.yaw).toBeCloseTo(-0.6)
    expect(frame.look.pitch).toBeCloseTo(0.3)
  })

  it('moveVelocity stays on the ground plane', () => {
    const look = createLookState()
    const v = moveVelocity(look, { x: 0, y: -1 })
    expect(v.dx).toBeCloseTo(0)
    expect(v.dz).toBeCloseTo(-6)
  })
})
