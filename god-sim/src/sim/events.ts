/**
 * World events (spec art_Bq4aCv5s §3): волки ночью, гроза с поджогами,
 * засуха, странник. The director is deterministic — the injected rng and
 * the tick context carry all randomness; it emits occurrences and the
 * caller (main loop, tests) applies them to the settlement and scene.
 * God powers (rain, sun, lightning) act through the same surface so a
 * strike and a storm bolt behave identically.
 */
import type { SimConfig } from './config'
import type { Point } from './villager'

export type Weather = 'clear' | 'rain' | 'storm' | 'drought'

export interface WolfState {
  readonly id: number
  x: number
  z: number
  /** Villager being chased; null = prowling. */
  targetId: number | null
  /** Fleeing seconds remaining; > 0 means the wolf is scared. */
  scaredFor: number
}

export type EventKind =
  | 'wolvesArrived'
  | 'wolvesLeft'
  | 'wolfScared'
  | 'wolfKill'
  | 'stormStarted'
  | 'stormEnded'
  | 'treeIgnited'
  | 'fireBurnedOut'
  | 'rainEnded'
  | 'droughtStarted'
  | 'droughtEnded'
  | 'wandererArrived'

export interface EventOccurrence {
  kind: EventKind
  x?: number
  z?: number
  villagerId?: number
  wolfId?: number
}

export interface EventTickContext {
  isNight: boolean
  villagers: ReadonlyArray<{ id: number; x: number; z: number }>
  /** Hut positions — shelter during a wolf raid. */
  shelters: readonly Point[]
  trees: readonly Point[]
  averageMood: number
}

/** Within `radius` of a shelter a villager counts as hidden from wolves. */
export function isHidden(x: number, z: number, shelters: readonly Point[], radius: number): boolean {
  return shelters.some((s) => Math.hypot(s.x - x, s.z - z) <= radius)
}

interface Fire {
  x: number
  z: number
  timer: number
}

export class EventDirector {
  weather: Weather = 'clear'
  readonly wolves: WolfState[] = []
  readonly fires: Fire[] = []

  private calmTimer = 0
  private weatherTimer = 0
  private igniteTimer = 0
  private wolfTimer = 0
  private wandererTimer = 0
  private nextWolfId = 1

  constructor(
    private readonly config: SimConfig,
    private readonly rng: () => number = Math.random,
  ) {}

  /** Unscared wolves are an active threat; fleeing ones are already gone. */
  get wolvesActive(): boolean {
    return this.wolves.some((w) => w.scaredFor <= 0)
  }

  /** Farm yield multiplier right now: rain feeds, drought wilts. */
  get farmYieldMultiplier(): number {
    if (this.weather === 'drought') return 0
    if (this.weather === 'rain') return this.config.powers.rainFarmBoost
    return 1
  }

  tick(dt: number, ctx: EventTickContext): EventOccurrence[] {
    const out: EventOccurrence[] = []
    out.push(...this.tickWeather(dt))
    out.push(...this.tickFires(dt))
    out.push(...this.tickWolves(dt, ctx))
    out.push(...this.tickWanderer(dt, ctx))
    return out
  }

  // ---- God powers ----

  /** Дождь: sets the weather, douses every burning tree. */
  summonRain(durationSeconds: number): EventOccurrence[] {
    this.weather = 'rain'
    this.weatherTimer = durationSeconds
    const out: EventOccurrence[] = []
    for (const fire of this.fires) out.push({ kind: 'fireBurnedOut', x: fire.x, z: fire.z, wolfId: undefined })
    this.fires.length = 0
    return out
  }

  /** Солнце: clears the sky — rain, storm and drought all end. */
  summonSun(): EventOccurrence[] {
    const ended = this.weather
    this.weather = 'clear'
    this.weatherTimer = 0
    const out: EventOccurrence[] = []
    if (ended === 'storm') out.push({ kind: 'stormEnded' })
    if (ended === 'drought') out.push({ kind: 'droughtEnded' })
    if (ended === 'rain') out.push({ kind: 'rainEnded' })
    return out
  }

  /**
   * Молния: ignites the nearest tree within the strike radius and scares
   * every wolf within the scare radius. Pure over director state.
   */
  lightningStrike(x: number, z: number, trees: readonly Point[]): EventOccurrence[] {
    const out: EventOccurrence[] = []
    const p = this.config.powers
    const e = this.config.events
    let nearest: Point | null = null
    let nearestD = p.lightningTreeRadius
    for (const t of trees) {
      const d = Math.hypot(t.x - x, t.z - z)
      if (d <= nearestD) {
        nearest = t
        nearestD = d
      }
    }
    if (nearest) {
      const already = this.fires.some((f) => f.x === nearest!.x && f.z === nearest!.z)
      if (!already) {
        this.fires.push({ x: nearest.x, z: nearest.z, timer: 0 })
        out.push({ kind: 'treeIgnited', x: nearest.x, z: nearest.z })
      }
    }
    for (const w of this.wolves) {
      if (Math.hypot(w.x - x, w.z - z) <= e.wolfScareRadius) {
        w.scaredFor = 5
        w.targetId = null
        out.push({ kind: 'wolfScared', wolfId: w.id })
      }
    }
    return out
  }

  // ---- Ticks ----

  private tickWeather(dt: number): EventOccurrence[] {
    const e = this.config.events
    const out: EventOccurrence[] = []
    if (this.weather === 'clear') {
      this.calmTimer += dt
      if (this.calmTimer >= e.stormIntervalSeconds) {
        this.calmTimer = 0
        if (this.rng() < 0.6) {
          this.weather = 'storm'
          this.weatherTimer = e.stormDurationSeconds
          this.igniteTimer = 0
          out.push({ kind: 'stormStarted' })
        } else {
          this.weather = 'drought'
          this.weatherTimer = e.droughtDurationSeconds
          out.push({ kind: 'droughtStarted' })
        }
      }
      return out
    }
    this.weatherTimer -= dt
    if (this.weather === 'storm') {
      this.igniteTimer += dt
      if (this.igniteTimer >= e.stormIgniteSeconds) {
        this.igniteTimer = 0
        const ignited = this.igniteRandomTree()
        if (ignited) out.push({ kind: 'treeIgnited', x: ignited.x, z: ignited.z })
      }
    }
    if (this.weatherTimer <= 0) {
      const kind: EventKind = this.weather === 'storm' ? 'stormEnded' : this.weather === 'drought' ? 'droughtEnded' : 'rainEnded'
      this.weather = 'clear'
      this.calmTimer = 0
      out.push({ kind })
    }
    return out
  }

  private igniteRandomTree(): Point | null {
    if (this.ignitePool.length === 0) return null
    const pick = Math.floor(this.rng() * this.ignitePool.length)
    const tree = this.ignitePool[pick]
    if (!tree) return null
    if (!this.fires.some((f) => f.x === tree.x && f.z === tree.z)) {
      this.fires.push({ x: tree.x, z: tree.z, timer: 0 })
      return tree
    }
    return null
  }

  /** Trees the storm may ignite; main.ts refreshes it each frame. */
  private ignitePool: Point[] = []

  /** The tick context's tree list, kept for igniteRandomTree. */
  setTreePool(trees: readonly Point[]): void {
    this.ignitePool = [...trees]
  }

  private tickFires(dt: number): EventOccurrence[] {
    const out: EventOccurrence[] = []
    const e = this.config.events
    for (let i = this.fires.length - 1; i >= 0; i -= 1) {
      const fire = this.fires[i]
      if (!fire) continue
      // Rain douses live fires too, not only on cast.
      if (this.weather === 'rain') {
        this.fires.splice(i, 1)
        out.push({ kind: 'fireBurnedOut', x: fire.x, z: fire.z })
        continue
      }
      fire.timer += dt
      if (fire.timer >= e.burnDownSeconds) {
        this.fires.splice(i, 1)
        out.push({ kind: 'fireBurnedOut', x: fire.x, z: fire.z })
      }
    }
    return out
  }

  private tickWolves(dt: number, ctx: EventTickContext): EventOccurrence[] {
    const e = this.config.events
    const out: EventOccurrence[] = []

    if (!ctx.isNight) {
      if (this.wolves.length > 0) {
        this.wolves.length = 0
        out.push({ kind: 'wolvesLeft' })
      }
      this.wolfTimer = 0
      return out
    }

    // Raid start: a pack at the island edge.
    this.wolfTimer += dt
    if (this.wolfTimer >= e.wolfNightIntervalSeconds && this.wolves.length === 0) {
      this.wolfTimer = 0
      const angle = this.rng() * Math.PI * 2
      for (let i = 0; i < e.wolfPackSize; i += 1) {
        this.wolves.push({
          id: this.nextWolfId,
          x: Math.cos(angle) * 28 + i,
          z: Math.sin(angle) * 28,
          targetId: null,
          scaredFor: 0,
        })
        this.nextWolfId += 1
      }
      out.push({ kind: 'wolvesArrived' })
    }

    const prey = ctx.villagers.filter((v) => !isHidden(v.x, v.z, ctx.shelters, e.shelterRadius))
    for (let i = this.wolves.length - 1; i >= 0; i -= 1) {
      const w = this.wolves[i]
      if (!w) continue
      if (w.scaredFor > 0) {
        w.scaredFor -= dt
        // Flee away from the island heart.
        const d = Math.hypot(w.x, w.z) || 1
        w.x += (w.x / d) * e.wolfWalkSpeed * dt
        w.z += (w.z / d) * e.wolfWalkSpeed * dt
        if (w.scaredFor <= 0 || Math.hypot(w.x, w.z) > 40) {
          this.wolves.splice(i, 1)
          if (this.wolves.length === 0) out.push({ kind: 'wolvesLeft' })
        }
        continue
      }
      // Chase the nearest unhidden villager; kill on contact.
      let target: { id: number; x: number; z: number } | null = null
      let best = Infinity
      for (const v of prey) {
        const d = Math.hypot(v.x - w.x, v.z - w.z)
        if (d < best) {
          best = d
          target = v
        }
      }
      if (target) {
        w.targetId = target.id
        const dx = target.x - w.x
        const dz = target.z - w.z
        if (best > 0.01) {
          w.x += (dx / best) * e.wolfWalkSpeed * dt
          w.z += (dz / best) * e.wolfWalkSpeed * dt
        }
        if (best <= e.wolfKillRadius) {
          this.wolves.splice(i, 1)
          out.push({ kind: 'wolfKill', villagerId: target.id, x: w.x, z: w.z })
          if (this.wolves.length === 0) out.push({ kind: 'wolvesLeft' })
        }
      } else {
        // Everyone hidden: prowl toward the village heart.
        const d = Math.hypot(w.x, w.z) || 1
        w.x -= (w.x / d) * e.wolfWalkSpeed * 0.4 * dt
        w.z -= (w.z / d) * e.wolfWalkSpeed * 0.4 * dt
      }
    }
    return out
  }

  private tickWanderer(dt: number, ctx: EventTickContext): EventOccurrence[] {
    const e = this.config.events
    if (ctx.averageMood < e.wandererMoodThreshold) {
      this.wandererTimer = Math.min(this.wandererTimer, e.wandererCooldownSeconds)
      return []
    }
    this.wandererTimer += dt
    if (this.wandererTimer < e.wandererCooldownSeconds) return []
    this.wandererTimer = 0
    return [{ kind: 'wandererArrived' }]
  }
}
