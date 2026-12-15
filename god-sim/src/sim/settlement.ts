/**
 * Settlement orchestrator (spec art_Bq4aCv5s §2): owns the villagers, the
 * shared stockpile, build sites, housing and births, and applies the
 * effects the villager FSM emits. Pure — the scene adapter feeds it
 * gather spots and renders the villagers.
 */
import { SIM_CONFIG, type SimConfig } from './config'
import {
  createVillager,
  stepVillager,
  type BuildSite,
  type Point,
  type ResourceKind,
  type SimEffect,
  type Villager,
  type WorldView,
} from './villager'

export interface Hut {
  readonly x: number
  readonly z: number
}

export interface GatherSpots {
  wood: Point | null
  stone: Point | null
  food: Point | null
}

export interface SettlementOptions {
  config?: SimConfig
  /** Stockpile position (drop-off for everything, meals eaten here). */
  stockpile: Point
  spots: GatherSpots
  /** Deterministic in tests. */
  rng?: () => number
}

export interface SettlementSnapshot {
  population: number
  resources: { wood: number; stone: number; food: number }
  faith: number
  huts: readonly Hut[]
  site: BuildSite | null
}

let nextVillagerId = 1
let nextSiteId = 1

const FIRST_NAMES = ['Айна', 'Борис', 'Вера', 'Глеб', 'Дарья', 'Егор', 'Жанна', 'Зорян', 'Искра', 'Кедр']

export class Settlement {
  readonly villagers: Villager[] = []
  readonly huts: Hut[] = []
  /** Shared stockpile contents. */
  readonly resources = { wood: 0, stone: 0, food: 0 }
  faith = 0
  private site: BuildSite | null = null
  private birthTimer = 0
  private readonly spots: GatherSpots
  private readonly rng: () => number
  readonly config: SimConfig
  readonly stockpile: Point

  constructor(options: SettlementOptions) {
    this.config = options.config ?? SIM_CONFIG
    this.stockpile = options.stockpile
    this.spots = options.spots
    this.rng = options.rng ?? Math.random
  }

  /** Первые два жителя — их ставит игрок (spec §2). */
  placeFirstVillagers(x: number, z: number): Villager[] {
    const placed: Villager[] = []
    for (let i = 0; i < 2; i += 1) {
      const v = createVillager(nextVillagerId, FIRST_NAMES[(nextVillagerId - 1) % FIRST_NAMES.length] ?? 'Житель', x + i * 1.2, z, (nextVillagerId - 1) % 4)
      nextVillagerId += 1
      this.villagers.push(v)
      placed.push(v)
    }
    return placed
  }

  spawnVillager(x: number, z: number): Villager {
    const v = createVillager(nextVillagerId, FIRST_NAMES[(nextVillagerId - 1) % FIRST_NAMES.length] ?? 'Житель', x, z, (nextVillagerId - 1) % 4)
    nextVillagerId += 1
    this.villagers.push(v)
    return v
  }

  /** Player-facing blueprint placement; one site at a time. */
  placeHutSite(x: number, z: number): BuildSite {
    const site: BuildSite = {
      id: nextSiteId,
      kind: 'hut',
      x,
      z,
      woodDelivered: 0,
      woodNeeded: this.config.limits.hutWoodCost,
      progress: 0,
    }
    nextSiteId += 1
    this.site = site
    return site
  }

  get buildSite(): BuildSite | null {
    return this.site
  }

  get housingCapacity(): number {
    return this.huts.length * this.config.birth.hutCapacity
  }

  /**
   * Advances the whole settlement by dt seconds. Auto-places a hut
   * blueprint when the tribe outgrew its housing (so the «первые 10
   * минут» scenario runs without building UI), ticks every villager and
   * applies the effects.
   */
  tick(dt: number): void {
    this.autoPlaceHutSite()
    this.tickBirths(dt)

    const world = this.worldView()
    const applied: SimEffect[] = []
    for (const v of this.villagers) {
      applied.push(...stepVillager(v, world, dt))
    }
    for (const e of applied) this.apply(e)
  }

  /** Snapshot for HUD state and save serialization. */
  snapshot(): SettlementSnapshot {
    return {
      population: this.villagers.length,
      resources: { ...this.resources },
      faith: this.faith,
      huts: [...this.huts],
      site: this.site,
    }
  }

  private apply(e: SimEffect): void {
    switch (e.type) {
      case 'deliver':
        this.resources[e.resource] += e.amount
        break
      case 'take':
        this.resources[e.resource] -= e.amount
        break
      case 'eat':
        this.resources.food -= e.amount
        break
      case 'siteWood': {
        const site = this.site
        if (site && site.id === e.siteId) site.woodDelivered += e.amount
        break
      }
      case 'build': {
        const site = this.site
        if (!site || site.id !== e.siteId) break
        site.progress = Math.min(1, site.progress + e.seconds / this.config.work.buildSeconds)
        if (site.progress >= 1) {
          this.huts.push({ x: site.x, z: site.z })
          this.site = null
        }
        break
      }
      case 'faith':
        this.faith += e.amount
        break
      case 'gather':
        // Carrying only — the stockpile grows on delivery.
        break
    }
  }

  /** A new hut blueprint whenever the tribe has outgrown its housing. */
  private autoPlaceHutSite(): void {
    if (this.site) return
    if (this.villagers.length < this.housingCapacity) return
    if (this.villagers.length >= this.config.limits.maxVillagers) return
    const anchor = this.huts.at(-1) ?? this.stockpile
    this.placeHutSite(anchor.x + 4 + this.rng() * 2, anchor.z + this.rng() * 3)
  }

  private tickBirths(dt: number): void {
    const b = this.config.birth
    if (this.villagers.length >= Math.min(b.hutCapacity * this.huts.length, this.config.limits.maxVillagers)) return
    if (this.resources.food < b.foodThreshold) {
      // Food short: pause the timer rather than banking progress.
      this.birthTimer = Math.min(this.birthTimer, b.intervalSeconds)
      return
    }
    this.birthTimer += dt
    if (this.birthTimer < b.intervalSeconds) return
    this.birthTimer = 0
    this.resources.food -= b.foodCost
    const anchor = this.huts[0] ?? this.stockpile
    this.spawnVillager(anchor.x + 1, anchor.z + 1)
  }

  /** The WorldView the villager FSM reads. */
  private worldView(): WorldView {
    return {
      config: this.config,
      stockpile: this.stockpile,
      stock: (kind: ResourceKind): number => this.resources[kind],
      gatherSpot: (kind: ResourceKind): Point | null => this.spots[kind],
      buildSite: (): BuildSite | null => this.site,
      idol: (): Point | null => this.huts[0] ?? null,
      rng: this.rng,
    }
  }
}
