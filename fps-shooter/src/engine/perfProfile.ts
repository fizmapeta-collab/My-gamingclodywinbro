/**
 * Copied from god-sim/src/engine (`perfProfile.ts`) into fps-shooter/
 * src/engine as part of the fps-shooter scaffold (spec art_08v4uNOl,
 * Этап-0). Unchanged apart from this header.
 * origin: fizmapeta-collab/My-gamingclodywinbro src/world/vfx.ts (main@38c4fed)
 *   → god-sim/src/engine/perfProfile.ts (main@8112ca5)
 */

/** Mobile perf: never render above this device pixel ratio. */
export function cappedDpr(dpr: number, max = 2): number {
  return Math.max(1, Math.min(dpr, max))
}

/** Render-quality knobs that differ between desktop and mobile GPUs. */
export interface PerfProfile {
  /** Max device pixel ratio for the renderer. */
  dprCap: number
  /** SSAO is the costliest pass on tiled mobile GPUs — off there. */
  ssao: boolean
  /** Fractional resolution scale for the bloom pass (1 = full res). */
  bloomScale: number
  /** PCFSoft costs ~4 taps per texel; plain PCF is cheaper on mobile. */
  softShadows: boolean
}

export const DESKTOP_PERF: PerfProfile = {
  dprCap: 2,
  ssao: true,
  bloomScale: 1,
  softShadows: true,
}

export const MOBILE_PERF: PerfProfile = {
  dprCap: 1.5,
  ssao: false,
  bloomScale: 0.5,
  softShadows: false,
}

/**
 * Picks the perf profile from runtime signals. Touch-first devices
 * (phones, incl. the Capacitor WebView) get the mobile profile.
 */
export function selectPerfProfile(
  coarsePointer: boolean,
  maxTouchPoints: number,
  userAgent: string,
): PerfProfile {
  const uaMobile = /android|iphone|ipad|ipod|mobile/i.test(userAgent)
  return coarsePointer || maxTouchPoints > 1 || uaMobile ? MOBILE_PERF : DESKTOP_PERF
}
