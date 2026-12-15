/**
 * Heightmap island terrain. Grid storage, deterministic island generation
 * and the god-brush math are pure typed-array logic, unit-testable without
 * THREE (see tests/brush.test.ts).
 */

export const GRID_SIZE = 128
/** World units the grid spans (X and Z). */
export const WORLD_SIZE = 64
export const SEA_LEVEL = 0
export const MIN_HEIGHT = -4
export const MAX_HEIGHT = 14

export interface TerrainState {
  readonly size: number
  /** Row-major heights, index = gz * size + gx. */
  readonly heights: Float32Array
}

export function createTerrainState(size: number = GRID_SIZE): TerrainState {
  return { size, heights: new Float32Array(size * size) }
}

export function clampHeight(h: number): number {
  return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, h))
}

/** Grid coordinate → world X/Z (grid centered on the world origin). */
export function gridToWorld(g: number, size: number): number {
  return (g / (size - 1) - 0.5) * WORLD_SIZE
}

/** World X/Z → continuous grid coordinate. */
export function worldToGrid(w: number, size: number): number {
  return (w / WORLD_SIZE + 0.5) * (size - 1)
}

export function heightAt(t: TerrainState, gx: number, gz: number): number {
  const cx = Math.max(0, Math.min(t.size - 1, Math.round(gx)))
  const cz = Math.max(0, Math.min(t.size - 1, Math.round(gz)))
  const h = t.heights[cz * t.size + cx]
  return h === undefined ? SEA_LEVEL : h
}

/** Bilinear terrain height at world coordinates (objects stand on this). */
export function heightAtWorld(t: TerrainState, x: number, z: number): number {
  const gx = worldToGrid(x, t.size)
  const gz = worldToGrid(z, t.size)
  const ix = Math.floor(gx)
  const iz = Math.floor(gz)
  const fx = gx - ix
  const fz = gz - iz
  const h00 = heightAt(t, ix, iz)
  const h10 = heightAt(t, ix + 1, iz)
  const h01 = heightAt(t, ix, iz + 1)
  const h11 = heightAt(t, ix + 1, iz + 1)
  return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz
}

// --- Deterministic island generation (seeded value noise) ---

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967295
}

function smoothNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const sx = fx * fx * (3 - 2 * fx)
  const sz = fz * fz * (3 - 2 * fz)
  const a = hash2(ix, iz, seed)
  const b = hash2(ix + 1, iz, seed)
  const c = hash2(ix, iz + 1, seed)
  const d = hash2(ix + 1, iz + 1, seed)
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz
}

function fbm(x: number, z: number, seed: number): number {
  let sum = 0
  let amp = 1
  let freq = 1
  let norm = 0
  for (let o = 0; o < 3; o += 1) {
    sum += smoothNoise(x * freq, z * freq, seed + o * 101) * amp
    norm += amp
    amp *= 0.5
    freq *= 2
  }
  return sum / norm
}

/** Fills the grid with a deterministic island: radial falloff × noise. */
export function generateIsland(t: TerrainState, seed = 1): void {
  for (let gz = 0; gz < t.size; gz += 1) {
    for (let gx = 0; gx < t.size; gx += 1) {
      const u = gx / (t.size - 1)
      const v = gz / (t.size - 1)
      const dx = (u - 0.5) * 2
      const dz = (v - 0.5) * 2
      const d = Math.sqrt(dx * dx + dz * dz)
      const falloff = Math.max(0, 1 - d * d)
      const n = fbm(u * 4, v * 4, seed)
      t.heights[gz * t.size + gx] = clampHeight(falloff * 7 * (0.6 + 0.8 * n) - 1.4)
    }
  }
}

// --- God brushes ---

/**
 * Raises (amount > 0) or lowers (amount < 0) heights around a grid point
 * with a cosine falloff: full effect at the center, zero at the radius
 * edge, nothing outside. Mutates the grid in place; returns how many
 * cells actually changed.
 */
export function applyHeightBrush(
  t: TerrainState,
  gx: number,
  gz: number,
  radius: number,
  amount: number,
): number {
  if (radius <= 0 || amount === 0) return 0
  let changed = 0
  const minX = Math.max(0, Math.floor(gx - radius))
  const maxX = Math.min(t.size - 1, Math.ceil(gx + radius))
  const minZ = Math.max(0, Math.floor(gz - radius))
  const maxZ = Math.min(t.size - 1, Math.ceil(gz + radius))
  for (let cz = minZ; cz <= maxZ; cz += 1) {
    for (let cx = minX; cx <= maxX; cx += 1) {
      const dist = Math.hypot(cx - gx, cz - gz)
      if (dist > radius) continue
      const w = 0.5 + 0.5 * Math.cos((dist / radius) * Math.PI)
      const i = cz * t.size + cx
      const h = t.heights[i]
      if (h === undefined) continue
      const next = clampHeight(h + amount * w)
      if (next !== h) {
        t.heights[i] = next
        changed += 1
      }
    }
  }
  return changed
}

/**
 * Water brush: digs a pond by pulling heights toward (sea level - depth)
 * with the same cosine falloff. Returns the number of cells changed.
 */
export function applyWaterBrush(
  t: TerrainState,
  gx: number,
  gz: number,
  radius: number,
  depth = 1.2,
): number {
  if (radius <= 0) return 0
  let changed = 0
  const target = SEA_LEVEL - depth
  const minX = Math.max(0, Math.floor(gx - radius))
  const maxX = Math.min(t.size - 1, Math.ceil(gx + radius))
  const minZ = Math.max(0, Math.floor(gz - radius))
  const maxZ = Math.min(t.size - 1, Math.ceil(gz + radius))
  for (let cz = minZ; cz <= maxZ; cz += 1) {
    for (let cx = minX; cx <= maxX; cx += 1) {
      const dist = Math.hypot(cx - gx, cz - gz)
      if (dist > radius) continue
      const w = 0.5 + 0.5 * Math.cos((dist / radius) * Math.PI)
      const i = cz * t.size + cx
      const h = t.heights[i]
      if (h === undefined) continue
      // Full pull at the center, fading to no pull at the edge.
      const next = clampHeight(h + (target - h) * Math.min(1, w * 1.2))
      if (next !== h) {
        t.heights[i] = next
        changed += 1
      }
    }
  }
  return changed
}
