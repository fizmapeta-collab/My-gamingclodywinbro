/**
 * Settlement orchestrator (spec art_Bq4aCv5s §2): owns the villagers, the
 * shared stockpile, build sites, housing and births, and applies the
 * effects the villager FSM emits. Pure — the scene adapter feeds it
 * gather spots and renders the villagers.
 */
import { SIM_CONFIG, type SimConfig } from './config'
import { popCap } from './era'
import { DAY_LENGTH_SECONDS } from './growth'
import { grantEffectXp, totalXp, villagerCard, type VillagerCardData } from './skills'
import {
  createVillager,
  stepVillager,
  isDying,
  type BuildSite,
  type DeathCause,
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

/** Environment the settlement reads but does not own (events director). */
export interface SimEnvironment {
  /** Wolves prowl right now — villagers run for shelter. */
  wolvesActive: boolean
  /** Farm yield multiplier (rain boosts, drought wilts). */
  farmYieldMultiplier: number
}

export const CALM_ENVIRONMENT: SimEnvironment = { wolvesActive: false, farmYieldMultiplier: 1 }

export interface GatherSpots {
  wood: Point | null
  stone: Point | null
  food: Point | null
}

export interface Grave {
  readonly villagerId: number
  readonly name: string
  readonly cause: DeathCause
  readonly x: number
  readonly z: number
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
  farms: number
  workshops: number
  templeBuilt: boolean
  graves: number
}

let nextVillagerId = 1
let nextSiteId = 1

/** Имена при рождении/приходе; хватает на кап населения (50). */
const FIRST_NAMES = [
  'Айна', 'Борис', 'Вера', 'Глеб', 'Дарья', 'Егор', 'Жанна', 'Зорян', 'Искра', 'Кедр',
  'Лада', 'Мирон', 'Нева', 'Олег', 'Пелагея', 'Ратмир', 'Светозар', 'Тамара', 'Устин', 'Ярина',
  'Весна', 'Гром', 'Дана', 'Елисей', 'Ждана', 'Заря', 'Илья', 'Купава', 'Любим', 'Мстислав',
  'Надежда', 'Ося', 'Прасковья', 'Родион', 'Снежана', 'Тихон', 'Услада', 'Хорса', 'Цветан', 'Чеслава',
  'Шумер', 'Эрин', 'Юна', 'Яромир', 'Агния', 'Боян', 'Влада', 'Горазд', 'Драгоша', 'Есения',
]

function nameFor(id: number): string {
  return FIRST_NAMES[(id - 1) % FIRST_NAMES.length] ?? 'Житель'
}

export class Settlement {
  readonly villagers: Villager[] = []
  readonly huts: Hut[] = []
  /** Shared stockpile contents. */
  readonly resources = { wood: 0, stone: 0, food: 0 }
  faith = 0
  /** Era 1-based; main.ts keeps it in sync with the saved GameState. */
  epoch = 1
  /** Completed farms (era 2+): worked for food, wilt under drought. */
  readonly farms: Hut[] = []
  workshops = 0
  /** Великий храм построен — финальная сцена, дальше свободная игра. */
  templeBuilt = false
  /** Graves of everyone the tribe lost (spirit and renderer read these). */
  readonly graves: Grave[] = []
  /** Mourning seconds remaining; while it lasts mood cannot recover. */
  mourningFor = 0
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

  /** Первые два жителя — их ставит игрок (spec §2). Взрослые работники. */
  placeFirstVillagers(x: number, z: number): Villager[] {
    const placed: Villager[] = []
    for (let i = 0; i < 2; i += 1) {
      const v = createVillager(nextVillagerId, nameFor(nextVillagerId), x + i * 1.2, z, (nextVillagerId - 1) % 4)
      v.age = this.adultAge()
      nextVillagerId += 1
      this.villagers.push(v)
      placed.push(v)
    }
    return placed
  }

  /** Новый житель: по умолчанию взрослый (странник, стресс-сцена);
   * рождения передают возраст 0 — ребёнок в масштабе модели. */
  spawnVillager(x: number, z: number, ageSeconds?: number): Villager {
    const v = createVillager(nextVillagerId, nameFor(nextVillagerId), x, z, (nextVillagerId - 1) % 4)
    v.age = ageSeconds ?? this.adultAge()
    nextVillagerId += 1
    this.villagers.push(v)
    return v
  }

  /** Возраст взрослого работника: детство уже позади. */
  private adultAge(): number {
    return this.config.growth.childDays * DAY_LENGTH_SECONDS
  }

  /** Данные карточки по тапу: null — мимо всех жителей. */
  cardAt(x: number, z: number, radius: number): VillagerCardData | null {
    let best: Villager | null = null
    let bestD = radius
    for (const v of this.villagers) {
      const d = Math.hypot(v.x - x, v.z - z)
      if (d <= bestD) {
        best = v
        bestD = d
      }
    }
    if (!best) return null
    return villagerCard(best, this.epoch, this.config, this.villageMaster()?.id === best.id)
  }

  /** Player-facing blueprint placement; one site at a time. Wood is
   * hauled to the site by villagers (the spec §2 flow); stone, when the
   * kind needs it, is deducted from the stockpile up front. */
  placeSite(kind: 'hut' | 'farm' | 'workshop' | 'temple', x: number, z: number): BuildSite | null {
    const era = this.config.era
    const wood = kind === 'hut' ? this.config.limits.hutWoodCost : kind === 'farm' ? era.farmWoodCost : kind === 'workshop' ? era.workshopWoodCost : era.templeWoodCost
    const stone = kind === 'workshop' ? era.workshopStoneCost : kind === 'temple' ? era.templeStoneCost : 0
    if (this.resources.stone < stone) return null
    if (stone > 0) this.resources.stone -= stone
    const site: BuildSite = {
      id: nextSiteId,
      kind,
      x,
      z,
      woodDelivered: 0,
      woodNeeded: wood,
      progress: 0,
      stoneNeeded: stone,
    }
    nextSiteId += 1
    this.site = site
    return site
  }

  /** Player-facing hut blueprint placement (spec §2 flow). */
  placeHutSite(x: number, z: number): BuildSite | null {
    return this.placeSite('hut', x, z)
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
   * applies the effects. `env` carries the event world (wolves, weather)
   * the settlement reads but does not own.
   */
  tick(dt: number, env: SimEnvironment = CALM_ENVIRONMENT): void {
    this.autoPlaceHutSite()
    this.tickBirths(dt)
    if (this.mourningFor > 0) this.mourningFor = Math.max(0, this.mourningFor - dt)

    const world = this.worldView(env)
    const applied: SimEffect[] = []
    for (const v of this.villagers) {
      const effects = stepVillager(v, world, dt)
      // Опыт — только от реально выполненной работы: применённых эффектов.
      for (const e of effects) grantEffectXp(v, e, this.config)
      applied.push(...effects)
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
      farms: this.farms.length,
      workshops: this.workshops,
      templeBuilt: this.templeBuilt,
      graves: this.graves.length,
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
          this.completeSite(site)
          this.site = null
        }
        break
      }
      case 'faith':
        this.faith += e.amount
        break
      case 'farmWork': {
        // Farms yield through the weather multiplier (rain boosts, drought wilts).
        this.resources.food += this.config.era.farmFoodPerSecond * e.seconds * this.farmYield
        break
      }
      case 'die':
        this.buryVillager(e.villagerId, e.cause)
        break
      case 'gather':
        // Carrying only — the stockpile grows on delivery.
        break
    }
  }

  /** Farm yield multiplier for the current tick (set by the env). */
  private farmYield = 1

  private completeSite(site: BuildSite): void {
    switch (site.kind) {
      case 'hut':
        this.huts.push({ x: site.x, z: site.z })
        break
      case 'farm':
        this.farms.push({ x: site.x, z: site.z })
        break
      case 'workshop':
        this.workshops += 1
        break
      case 'temple':
        this.templeBuilt = true
        break
    }
  }

  /** Wolf kill: no blessing window — the raid already decided. */
  killByWolf(villagerId: number): void {
    this.buryVillager(villagerId, 'wolves')
  }

  private buryVillager(villagerId: number, cause: DeathCause): void {
    const idx = this.villagers.findIndex((v) => v.id === villagerId)
    if (idx < 0) return
    const v = this.villagers[idx]
    if (!v) return
    this.villagers.splice(idx, 1)
    this.graves.push({ villagerId, name: v.name, cause, x: v.x, z: v.z })
    // Grief: everyone feels it at once; mourning keeps mood down a day.
    for (const other of this.villagers) other.mood = Math.max(0, other.mood - this.config.death.griefMoodLoss)
    this.mourningFor = this.config.death.mourningSeconds
  }

  /**
   * Благословение at a tap point: saves a dying villager within the
   * radius (the window is still open), or lifts the nearest villager's
   * mood when nobody is dying. Faith is charged by the caller only on
   * `saved` or a mood lift.
   */
  blessAt(x: number, z: number): { saved: boolean; villager: Villager | null } {
    const radius = this.config.powers.blessingRadius
    const dying = this.villagers
      .filter((v) => isDying(v))
      .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0]
    if (dying && Math.hypot(dying.x - x, dying.z - z) <= radius) {
      dying.dyingTimer = null
      dying.deathCause = null
      dying.starvingFor = 0
      dying.hunger = Math.max(dying.hunger, this.config.death.blessingHungerRestore)
      dying.mood = Math.min(100, dying.mood + 15)
      return { saved: true, villager: dying }
    }
    const nearest = this.nearestVillager(x, z, radius)
    if (nearest) {
      nearest.mood = Math.min(100, nearest.mood + 10)
      return { saved: false, villager: nearest }
    }
    return { saved: false, villager: null }
  }

  /** Вдохновение: every villager's mood lifts (cap 100). */
  inspire(): void {
    for (const v of this.villagers) v.mood = Math.min(100, v.mood + this.config.powers.inspireMoodBoost)
  }

  /** Spends faith from the god pool; false when the pool is short. */
  spendFaith(amount: number): boolean {
    if (this.faith < amount) return false
    this.faith -= amount
    return true
  }

  private nearestVillager(x: number, z: number, radius: number): Villager | null {
    let best: Villager | null = null
    let bestD = radius
    for (const v of this.villagers) {
      const d = Math.hypot(v.x - x, v.z - z)
      if (d <= bestD) {
        best = v
        bestD = d
      }
    }
    return best
  }

  /** A new hut blueprint whenever the tribe has outgrown its housing. */
  private autoPlaceHutSite(): void {
    if (this.site) return
    if (this.villagers.length < this.housingCapacity) return
    if (this.villagers.length >= this.currentPopCap()) return
    const anchor = this.huts.at(-1) ?? this.stockpile
    this.placeHutSite(anchor.x + 4 + this.rng() * 2, anchor.z + this.rng() * 3)
  }

  /** Era population cap clamped by the absolute rendering limit. */
  currentPopCap(): number {
    return Math.min(popCap(this.epoch, this.config), this.config.limits.maxVillagers)
  }

  /** Мастер поселения — житель с наибольшим суммарным опытом. */
  villageMaster(): Villager | null {
    let best: Villager | null = null
    let bestXp = 0
    for (const v of this.villagers) {
      const xp = totalXp(v.xp)
      if (xp > bestXp) {
        best = v
        bestXp = xp
      }
    }
    return best
  }

  private tickBirths(dt: number): void {
    const b = this.config.birth
    if (this.villagers.length >= Math.min(b.hutCapacity * this.huts.length, this.currentPopCap())) return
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
    // Рождение — ребёнок: растёт до работника childDays игровых дней.
    this.spawnVillager(anchor.x + 1, anchor.z + 1, 0)
  }

  /** The WorldView the villager FSM reads. */
  private worldView(env: SimEnvironment): WorldView {
    this.farmYield = env.farmYieldMultiplier
    return {
      config: this.config,
      stockpile: this.stockpile,
      stock: (kind: ResourceKind): number => this.resources[kind],
      gatherSpot: (kind: ResourceKind): Point | null => this.spots[kind],
      buildSite: (): BuildSite | null => this.site,
      idol: (): Point | null => this.huts[0] ?? null,
      rng: this.rng,
      era: (): number => this.epoch,
      wolvesActive: (): boolean => env.wolvesActive,
      shelter: (x: number, z: number): Point | null => this.nearestShelter(x, z),
      farmSpot: (): (Point & { id: number }) | null => this.underworkedFarm(),
      farmYieldMultiplier: (): number => env.farmYieldMultiplier,
      mourning: (): boolean => this.mourningFor > 0,
    }
  }

  private nearestShelter(x: number, z: number): Point | null {
    return this.huts.reduce<Point | null>((best, h) => {
      if (!best) return h
      return Math.hypot(h.x - x, h.z - z) < Math.hypot(best.x - x, best.z - z) ? h : best
    }, null)
  }

  /** First farm below its worker capacity (FSM task affinity). */
  private underworkedFarm(): (Point & { id: number }) | null {
    for (let i = 0; i < this.farms.length; i += 1) {
      const f = this.farms[i]
      if (!f) continue
      const workers = this.villagers.filter((v) => v.task?.kind === 'farm' && v.task.siteId === i).length
      if (workers < this.config.era.farmWorkerSlots) return { ...f, id: i }
    }
    return null
  }
}
