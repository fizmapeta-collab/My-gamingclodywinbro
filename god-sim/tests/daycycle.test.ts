import { describe, expect, it } from 'vitest'
import { DAY_LENGTH_SECONDS, dayPhase, lightingAt, lerpColor } from '../src/game/sky'

describe('day/night cycle', () => {
  it('wraps seconds into the ~2 minute day', () => {
    expect(dayPhase(0)).toBe(0)
    expect(dayPhase(60)).toBeCloseTo(0.5, 10)
    expect(dayPhase(125)).toBeCloseTo(5 / DAY_LENGTH_SECONDS, 10)
    expect(dayPhase(-30)).toBeCloseTo(0.75, 10)
  })

  it('is light at noon and dark at midnight', () => {
    const noon = lightingAt(0.25)
    const midnight = lightingAt(0.75)
    expect(noon.sunIntensity).toBeGreaterThan(1)
    expect(midnight.sunIntensity).toBeLessThan(0.2)
    // Regression: lightingAt takes a normalized phase — noon must be blue
    // daylight, not the warm near-dawn blend (the double-normalization bug).
    expect(noon.skyColor & 0xff).toBeGreaterThan(noon.skyColor >> 16)
  })

  // Owner fix (15.12): night was too dark — silhouettes and HUD vanished.
  // The floors below are the readability contract of the new palette.
  it('keeps the night readable: ambient, hemisphere and moon floors', () => {
    const midnight = lightingAt(0.75)
    expect(midnight.ambientIntensity).toBeGreaterThanOrEqual(0.7)
    expect(midnight.hemisphereIntensity).toBeGreaterThanOrEqual(0.5)
    expect(midnight.moonIntensity).toBeGreaterThanOrEqual(0.4)
    // The ambient color must stay light enough to read against: luma floor.
    const luma =
      ((midnight.ambientColor >> 16) & 0xff) * 0.299 +
      ((midnight.ambientColor >> 8) & 0xff) * 0.587 +
      (midnight.ambientColor & 0xff) * 0.114
    expect(luma).toBeGreaterThan(80)
    // The night sky keeps silhouettes visible: not near-black.
    expect(((midnight.skyColor >> 16) & 0xff) + ((midnight.skyColor >> 8) & 0xff)).toBeGreaterThan(70)
  })

  it('dawn is warmer than noon', () => {
    const dawn = lightingAt(0)
    const noon = lightingAt(0.25)
    expect((dawn.skyColor >> 16) & 0xff).toBeGreaterThan((noon.skyColor >> 16) & 0xff)
  })

  it('lerps colors per channel', () => {
    expect(lerpColor(0x000000, 0xffffff, 0.5)).toBe(0x808080)
    expect(lerpColor(0x000000, 0xffffff, 0)).toBe(0x000000)
    expect(lerpColor(0x000000, 0xffffff, 1)).toBe(0xffffff)
  })
})
