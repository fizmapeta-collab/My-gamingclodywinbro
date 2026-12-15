/**
 * Day/night cycle: a ~2 minute full loop driving sun direction, light
 * intensities and sky/fog colors. Pure math — the scene adapter maps it
 * onto THREE lights each frame.
 */

export const DAY_LENGTH_SECONDS = 120

/** Wraps seconds into [0, dayLength). Handles negative input. */
export function dayPhase(timeOfDay: number, dayLength = DAY_LENGTH_SECONDS): number {
  const p = (timeOfDay % dayLength) / dayLength
  return p < 0 ? p + 1 : p
}

export interface SkyLighting {
  /** sin of the sun elevation, 1 = noon, negative = night. */
  elevation: number
  sunIntensity: number
  /** sRGB hex triples for the scene adapter. */
  sunColor: number
  ambientColor: number
  ambientIntensity: number
  /** Hemisphere (sky/ground bounce) light intensity — never below the floor. */
  hemisphereIntensity: number
  /** Moonlight: a cool directional light that takes over after sundown. */
  moonIntensity: number
  moonColor: number
  skyColor: number
  fogColor: number
}

// Night readability (owner fix, 15.12): the old palette bottomed out at
// 0x0a0e2a sky / 0.35 ambient — the island and HUD silhouettes vanished.
// The night keeps a deep blue but stays readable: silhouettes against the
// sky, HUD text and the wolves all survive.
const NIGHT_SKY = 0x2c3a66
const DAY_SKY = 0x8fb8d8
const DAWN_SKY = 0xe8a06a
const NIGHT_SUN = 0x8f9fd8
const MOON_COLOR = 0xbfd0ff
const NOON_SUN = 0xfff4e0
const NIGHT_AMBIENT = 0x55638f
const DAY_AMBIENT = 0x88a0c0

/** Lerp two sRGB hex colors in linear RGB space (per channel). */
export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff
  const ag = (a >> 8) & 0xff
  const ab = a & 0xff
  const br = (b >> 16) & 0xff
  const bg = (b >> 8) & 0xff
  const bb = b & 0xff
  const r = Math.round(ar + (br - ar) * t)
  const g = Math.round(ag + (bg - ag) * t)
  const bl = Math.round(ab + (bb - ab) * t)
  return (r << 16) | (g << 8) | bl
}

function smooth(t: number): number {
  return Math.max(0, Math.min(1, t)) * (Math.max(0, Math.min(1, t)) * (3 - 2 * Math.max(0, Math.min(1, t))))
}

/**
 * Lighting for a normalized phase in [0, 1): 0 dawn, 0.25 noon, 0.5 dusk,
 * 0.75 midnight. Dawn/dusk get a warm tint. (The input is already wrapped —
 * converting seconds happens in dayPhase, not here.)
 */
export function lightingAt(phase: number): SkyLighting {
  const p = ((phase % 1) + 1) % 1
  const elevation = Math.sin(p * Math.PI * 2)
  const daylight = smooth(elevation)
  // Warm dawn/dusk band around the horizon crossings.
  const horizonGlow = Math.max(0, 1 - Math.abs(elevation) * 3) * (elevation > -0.4 ? 1 : 0)

  const sky = lerpColor(NIGHT_SKY, DAY_SKY, daylight)
  const skyWarm = lerpColor(sky, DAWN_SKY, horizonGlow * 0.7)
  const sunColor = lerpColor(NIGHT_SUN, NOON_SUN, daylight)

  return {
    elevation,
    sunIntensity: 0.12 + 1.25 * Math.max(0, elevation),
    sunColor,
    ambientColor: lerpColor(NIGHT_AMBIENT, DAY_AMBIENT, daylight),
    // Night floor raised 0.35 → 0.8: ambient alone keeps silhouettes readable.
    ambientIntensity: 0.8 + 0.25 * daylight,
    // Hemisphere bounce: 0.55 at night → 0.75 in daylight.
    hemisphereIntensity: 0.55 + 0.2 * daylight,
    // Moonlight takes over where the sun fades; ~0.5 keeps night scenes lit.
    moonIntensity: 0.5 * Math.max(0, -elevation) + 0.08,
    moonColor: MOON_COLOR,
    skyColor: skyWarm,
    fogColor: skyWarm,
  }
}
