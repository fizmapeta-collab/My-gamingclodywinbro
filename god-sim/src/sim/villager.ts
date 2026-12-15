/**
 * Villager core: needs (голод/усталость/настроение 0–100) and the work
 * state machine from spec art_Bq4aCv5s §2 — простой → идти → работать →
 * нести → построить → сон → молитва. Pure logic over plain data: no
 * THREE, fully deterministic given dt and the world view (Math.random
 * enters only through the injected rng). Rendering and input are
 * adapters on top (villagerRenderer.ts).
 */
import type { SimConfig } from './config'
import { lifeStage } from './growth'
import type { SkillBranch } from './skills'
import { carryBonus, villagerLevel, workSpeedMultiplier } from './skills'

export type ResourceKind = 'wood' | 'stone' | 'food'

export type VillagerAction = 'idle' | 'walk' | 'work' | 'build' | 'sleep' | 'eat' | 'pray' | 'dying' | 'hide' | 'farm'

export type DeathCause = 'starvation' | 'wolves' | 'oldAge'

export interface Cargo {
  kind: ResourceKind
  amount: number
}

/**
 * Task with its own phase — the walk destination and the on-arrival
 * behavior both read from it, so no action string is ever ambiguous.
 */
export type VillagerTask =
  | { kind: 'gather'; resource: ResourceKind; phase: 'toSpot' | 'gathering' | 'toStock' }
  | { kind: 'haulWood'; siteId: number; phase: 'toStock' | 'toSite' }
  | { kind: 'construct'; siteId: number }
  | { kind: 'farm'; siteId: number; phase: 'toFarm' | 'working' }
  | { kind: 'hide' }
  | { kind: 'eat' }
  | { kind: 'sleep' }
  | { kind: 'pray' }

export interface Villager {
  readonly id: number
  readonly name: string
  x: number
  z: number
  /** Facing in radians, updated while walking (renderer reads it). */
  facing: number
  /** Satiety: 100 = fed, 0 = starving. */
  hunger: number
  /** Energy: 100 = rested (усталость = 100 − energy). */
  energy: number
  mood: number
  task: VillagerTask | null
  /** Cooldown or duration countdown, in seconds. */
  timer: number
  cargo: Cargo | null
  /** Walk destination while a walk phase is active. */
  target: { x: number; z: number } | null
  /** Round-robin animation slot so mixers update in shifted phases. */
  readonly animSlot: number
  /** Seconds alive (adult on placement); old age reads it in late eras. */
  age: number
  /** Seconds hunger has been pinned at 0 (starveDeathSeconds → dying). */
  starvingFor: number
  /** Dying window remaining; null = not dying. Blessing resets it. */
  dyingTimer: number | null
  /** Set when the dying window opens; the grave/toast read it. */
  deathCause: DeathCause | null
  /** Опыт по веткам мастерства; заполняется лениво первой работой. */
  xp: Record<SkillBranch, number> | undefined
}

export interface Point {
  x: number
  z: number
}

export interface BuildSite {
  readonly id: number
  readonly kind: 'hut' | 'farm' | 'workshop' | 'temple'
  x: number
  z: number
  woodDelivered: number
  readonly woodNeeded: number
  /** Built fraction 0..1. */
  progress: number
  /** Stone required up front (workshop/temple); deducted at placement. */
  readonly stoneNeeded: number
}

/** What the FSM may touch in the world — implemented by the settlement. */
export interface WorldView {
  readonly config: SimConfig
  /** Shared stockpile position (food storage and building materials). */
  readonly stockpile: Point
  /** Current stock of a resource. */
  stock(kind: ResourceKind): number
  /** Where to gather a resource right now; null = nothing to gather. */
  gatherSpot(resource: ResourceKind): Point | null
  /** The blueprint the settlement wants built; null = none. */
  buildSite(): BuildSite | null
  /** Idol position for prayer; null = no idol yet. */
  idol(): Point | null
  /** Injected randomness (deterministic in tests). */
  rng(): number
  /** Current era, 1-based (old age reads it). Defaults to 1. */
  era?(): number
  /** Wolves prowl right now — everyone who can runs to shelter. */
  wolvesActive?(): boolean
  /** Nearest shelter to a villager position, or null when there are no huts. */
  shelter?(x: number, z: number): Point | null
  /** An underworked farm, or null (era 2+). */
  farmSpot?(): (Point & { id: number }) | null
  /** Farm yield multiplier right now (rain boosts, drought wilts). */
  farmYieldMultiplier?(): number
  /** The tribe is in mourning — mood cannot recover. */
  mourning?(): boolean
}

export type SimEffect =
  | { type: 'gather'; resource: ResourceKind; amount: number }
  | { type: 'deliver'; resource: ResourceKind; amount: number }
  /** Wood taken from the stockpile onto a hauler's back. */
  | { type: 'take'; resource: ResourceKind; amount: number }
  /** Wood delivered to a build site. */
  | { type: 'siteWood'; siteId: number; amount: number }
  | { type: 'build'; siteId: number; seconds: number }
  | { type: 'eat'; amount: number }
  | { type: 'faith'; amount: number }
  /** Worked a farm slot for seconds (food accrues at apply time). */
  | { type: 'farmWork'; siteId: number; seconds: number }
  /** The dying window closed — the villager is gone (cause set). */
  | { type: 'die'; villagerId: number; cause: DeathCause }

const ARRIVE_EPS = 0.3

/** Скорость работы с бонусом уровня мастерства (быстрее у мастеров). */
function workSeconds(v: Villager, baseSeconds: number, config: SimConfig): number {
  return baseSeconds / workSpeedMultiplier(villagerLevel(v, config), config)
}

/** Носимость с бонусом уровня мастерства (мастера носят больше). */
function carryCapacity(v: Villager, config: SimConfig): number {
  return config.work.carryAmount + carryBonus(villagerLevel(v, config), config)
}

export function createVillager(id: number, name: string, x: number, z: number, animSlot: number): Villager {
  return {
    id,
    name,
    x,
    z,
    facing: 0,
    hunger: 100,
    energy: 100,
    mood: 70,
    task: null,
    timer: 0,
    cargo: null,
    target: null,
    animSlot,
    age: 0,
    starvingFor: 0,
    dyingTimer: null,
    deathCause: null,
    xp: undefined,
  }
}

export function isHungry(v: Villager, config: SimConfig): boolean {
  return v.hunger < config.needs.hungryThreshold
}

export function isSleepy(v: Villager, config: SimConfig): boolean {
  return v.energy < config.needs.sleepyThreshold
}

/** Renderer-facing action, derived from the task (single source of truth).
 * Dying overrides everything — the state is on the villager, not a task. */
export function villagerAction(v: Villager): VillagerAction {
  if (v.dyingTimer !== null) return 'dying'
  const t = v.task
  if (!t) return 'idle'
  switch (t.kind) {
    case 'sleep':
      return 'sleep'
    case 'eat':
      return 'eat'
    case 'pray':
      return 'pray'
    case 'construct':
      return 'build'
    case 'gather':
      return t.phase === 'gathering' ? 'work' : 'walk'
    case 'haulWood':
      return 'walk'
    case 'farm':
      return t.phase === 'working' ? 'work' : 'walk'
    case 'hide':
      return 'hide'
  }
}

/** A villager is dying when the blessing window is open. */
export function isDying(v: Villager): boolean {
  return v.dyingTimer !== null
}

/** Walks toward the target; true on arrival. */
function stepWalk(v: Villager, speed: number, dt: number): boolean {
  const target = v.target
  if (!target) return true
  const dx = target.x - v.x
  const dz = target.z - v.z
  const d = Math.hypot(dx, dz)
  if (d <= ARRIVE_EPS) {
    v.x = target.x
    v.z = target.z
    v.target = null
    return true
  }
  const step = Math.min(speed * dt, d)
  v.x += (dx / d) * step
  v.z += (dz / d) * step
  v.facing = Math.atan2(dx, dz)
  return d - step <= ARRIVE_EPS
}

/** Ticks needs for dt seconds of the given activity. */
function tickNeeds(
  v: Villager,
  activity: 'work' | 'walk' | 'idle' | 'sleep',
  config: SimConfig,
  dt: number,
  mourning = false,
): void {
  const n = config.needs
  v.hunger = Math.max(0, v.hunger - n.hungerDrainPerSecond * dt)
  if (activity === 'sleep') {
    v.energy = Math.min(100, v.energy + n.fatigueSleepRestorePerSecond * dt)
  } else {
    const drain =
      activity === 'work' ? n.fatigueWorkDrainPerSecond : activity === 'walk' ? n.fatigueWalkDrainPerSecond : n.fatigueIdleDrainPerSecond
    v.energy = Math.max(0, v.energy - drain * dt)
  }
  const bad = v.hunger < n.moodBadNeeds || v.energy < n.moodBadNeeds
  // Траур: настроение не восстанавливается весь день траура.
  const good = !mourning && v.hunger > n.moodGoodNeeds && v.energy > n.moodGoodNeeds
  if (bad) v.mood = Math.max(0, v.mood - n.moodLossPerSecond * dt)
  else if (good) v.mood = Math.min(100, v.mood + n.moodGainPerSecond * dt)
}

function walkTo(v: Villager, to: Point): void {
  v.target = { x: to.x, z: to.z }
}

function startPrayer(v: Villager, world: WorldView): void {
  const idol = world.idol()
  if (!idol) {
    v.task = null
    v.timer = 0.5 + world.rng() * 1.5
    return
  }
  v.task = { kind: 'pray' }
  walkTo(v, idol)
}

/**
 * One simulation tick for one villager. Mutates `v`, returns the effects
 * produced this tick. Priority: сон и еда прерывают работу — a hungry
 * villager drops whatever they were doing and walks to the stockpile.
 */
export function stepVillager(v: Villager, world: WorldView, dt: number): SimEffect[] {
  const config = world.config
  const effects: SimEffect[] = []
  const mourning = world.mourning?.() ?? false
  v.age += dt

  // ---- Dying overrides everything: the blessing window counts down ----
  if (v.dyingTimer !== null) {
    v.dyingTimer -= dt
    if (v.dyingTimer <= 0) {
      v.dyingTimer = null
      const cause = v.deathCause ?? 'starvation'
      effects.push({ type: 'die', villagerId: v.id, cause })
    }
    return effects
  }

  // ---- Starvation rule: hunger at 0 and staying there → dying ----
  if (v.hunger <= 0) {
    v.starvingFor += dt
    if (v.starvingFor >= config.death.starveDeathSeconds) {
      startDying(v, 'starvation', config)
      return effects
    }
  } else {
    v.starvingFor = 0
  }

  // ---- Old age: only in late eras, staggered by the injected rng ----
  const era = world.era?.() ?? 1
  if (era >= config.death.oldAgeEra) {
    const lifespan = config.death.lifespanSeconds + world.rng() * config.death.oldAgeSpreadSeconds
    if (v.age >= lifespan) {
      startDying(v, 'oldAge', config)
      return effects
    }
  }

  // ---- Priority overrides (they cancel the current task) ----
  const task = v.task
  const wolves = world.wolvesActive?.() ?? false
  if (wolves && task?.kind !== 'hide' && task?.kind !== 'eat') {
    // Wolves outrank sleep: nobody sleeps through a raid. Eating may
    // finish first — a meal takes 3s against a wolf's seconds.
    const shelter = world.shelter?.(v.x, v.z) ?? null
    if (shelter) {
      v.task = { kind: 'hide' }
      v.cargo = null
      walkTo(v, shelter)
    } else {
      v.task = null
      v.timer = 0
    }
  } else if (!wolves && task?.kind === 'hide') {
    // Raid over: back to work.
    v.task = null
    v.timer = 0
  } else if (task?.kind !== 'sleep' && task?.kind !== 'eat' && task?.kind !== 'hide') {
    if (isSleepy(v, config)) {
      v.task = { kind: 'sleep' }
      v.target = null
      v.cargo = null
    } else if (isHungry(v, config) && world.stock('food') >= config.needs.eatFoodCost) {
      v.task = { kind: 'eat' }
      v.cargo = null
      walkTo(v, world.stockpile)
    }
  }

  switch (v.task?.kind ?? 'idle') {
    case 'idle':
      tickNeeds(v, 'idle', config, dt, mourning)
      v.timer -= dt
      if (v.timer <= 0) assignTask(v, world)
      break

    case 'sleep':
      tickNeeds(v, 'sleep', config, dt, mourning)
      if (v.energy >= config.needs.restedThreshold) {
        v.task = null
        v.timer = 0.5
      }
      break

    case 'eat': {
      if (v.target) {
        tickNeeds(v, 'walk', config, dt, mourning)
        if (stepWalk(v, config.work.walkSpeed, dt)) v.timer = config.needs.eatDurationSeconds
      } else {
        tickNeeds(v, 'idle', config, dt, mourning)
        v.timer -= dt
        if (v.timer <= 0) {
          effects.push({ type: 'eat', amount: config.needs.eatFoodCost })
          v.hunger = Math.min(100, v.hunger + config.needs.eatRestore)
          v.task = null
          v.timer = 0.5
        }
      }
      break
    }

    case 'gather': {
      const t = v.task?.kind === 'gather' ? v.task : null
      if (!t) break
      if (t.phase === 'toSpot') {
        tickNeeds(v, 'walk', config, dt, mourning)
        if (stepWalk(v, config.work.walkSpeed, dt)) {
          t.phase = 'gathering'
          v.timer = workSeconds(v, config.work.gatherSeconds, config)
        }
      } else if (t.phase === 'gathering') {
        tickNeeds(v, 'work', config, dt, mourning)
        v.timer -= dt
        if (v.timer <= 0) {
          const amount = carryCapacity(v, config)
          v.cargo = { kind: t.resource, amount }
          effects.push({ type: 'gather', resource: t.resource, amount })
          t.phase = 'toStock'
          walkTo(v, world.stockpile)
        }
      } else {
        tickNeeds(v, 'walk', config, dt, mourning)
        if (stepWalk(v, config.work.walkSpeed, dt)) {
          const cargo = v.cargo
          if (cargo) effects.push({ type: 'deliver', resource: cargo.kind, amount: cargo.amount })
          v.cargo = null
          // Spec chain: отдать → молитва.
          startPrayer(v, world)
        }
      }
      break
    }

    case 'haulWood': {
      const t = v.task?.kind === 'haulWood' ? v.task : null
      if (!t) break
      if (t.phase === 'toStock') {
        tickNeeds(v, 'walk', config, dt, mourning)
        if (stepWalk(v, config.work.walkSpeed, dt)) {
          const take = Math.min(carryCapacity(v, config), world.stock('wood'))
          if (take <= 0) {
            // Stockpile ran dry mid-task: go gather wood instead.
            v.task = { kind: 'gather', resource: 'wood', phase: 'toSpot' }
            const spot = world.gatherSpot('wood')
            if (spot) walkTo(v, spot)
            break
          }
          v.cargo = { kind: 'wood', amount: take }
          effects.push({ type: 'take', resource: 'wood', amount: take })
          t.phase = 'toSite'
          const site = world.buildSite()
          if (site && site.id === t.siteId) walkTo(v, site)
        }
      } else {
        tickNeeds(v, 'walk', config, dt, mourning)
        if (stepWalk(v, config.work.walkSpeed, dt)) {
          const cargo = v.cargo
          if (cargo) effects.push({ type: 'siteWood', siteId: t.siteId, amount: cargo.amount })
          v.cargo = null
          const site = world.buildSite()
          if (site && site.id === t.siteId && site.woodDelivered >= site.woodNeeded) {
            // All wood is on site: start hammering right here.
            v.task = { kind: 'construct', siteId: t.siteId }
          } else {
            startPrayer(v, world)
          }
        }
      }
      break
    }

    case 'construct': {
      const t = v.task?.kind === 'construct' ? v.task : null
      if (!t) break
      const site = world.buildSite()
      if (!site || site.id !== t.siteId) {
        // Built by someone else already.
        startPrayer(v, world)
        break
      }
      tickNeeds(v, 'work', config, dt, mourning)
      effects.push({ type: 'build', siteId: t.siteId, seconds: dt * workSpeedMultiplier(villagerLevel(v, config), config) })
      if (site.progress >= 1) startPrayer(v, world)
      break
    }

    case 'farm': {
      const t = v.task?.kind === 'farm' ? v.task : null
      if (!t) break
      const farm = world.farmSpot?.()
      if (t.phase === 'toFarm') {
        tickNeeds(v, 'walk', config, dt, mourning)
        if (!farm || farm.id !== t.siteId) {
          // Farm wilted, destroyed or fully staffed — find other work.
          v.task = null
          v.timer = 0
          break
        }
        if (stepWalk(v, config.work.walkSpeed, dt)) t.phase = 'working'
      } else {
        tickNeeds(v, 'work', config, dt, mourning)
        if (!farm || farm.id !== t.siteId) {
          v.task = null
          v.timer = 0
          break
        }
        effects.push({ type: 'farmWork', siteId: t.siteId, seconds: dt * workSpeedMultiplier(villagerLevel(v, config), config) })
      }
      break
    }

    case 'hide': {
      if (wolves) {
        if (v.target) {
          tickNeeds(v, 'walk', config, dt, mourning)
          stepWalk(v, config.work.walkSpeed, dt)
        } else {
          // In shelter: wait the raid out.
          tickNeeds(v, 'idle', config, dt, mourning)
        }
      } else {
        v.task = null
        v.timer = 0
      }
      break
    }

    case 'pray': {
      if (v.target) {
        tickNeeds(v, 'walk', config, dt, mourning)
        stepWalk(v, config.work.walkSpeed, dt)
      } else {
        tickNeeds(v, 'idle', config, dt, mourning)
        v.timer -= dt
        effects.push({ type: 'faith', amount: config.faith.faithPerSecond * dt })
        if (v.timer <= 0) {
          v.task = null
          v.timer = 0.5 + world.rng() * 1.5
        }
      }
      break
    }
  }

  return effects
}

/** Opens the dying window (the blessing may still save the villager). */
function startDying(v: Villager, cause: DeathCause, config: SimConfig): void {
  v.deathCause = cause
  v.dyingTimer = config.death.blessingWindowSeconds
  v.task = null
  v.target = null
  v.cargo = null
}

/** Picks the next task from what the world offers (priority order). */
function assignTask(v: Villager, world: WorldView): void {
  const config = world.config
  // Дети не работают: растут и играют у поселения до взрослой работы.
  if (lifeStage(v.age, world.era?.() ?? 1, config) === 'child') {
    v.task = null
    const angle = world.rng() * Math.PI * 2
    walkTo(v, {
      x: world.stockpile.x + Math.cos(angle) * 3,
      z: world.stockpile.z + Math.sin(angle) * 3,
    })
    v.timer = 1 + world.rng() * 2
    return
  }
  // Farms beat gathering: better food per second while they yield.
  const farm = world.farmSpot?.()
  if (farm) {
    v.task = { kind: 'farm', siteId: farm.id, phase: 'toFarm' }
    walkTo(v, farm)
    return
  }
  const site = world.buildSite()
  if (site) {
    if (site.woodDelivered < site.woodNeeded) {
      // Haul wood from the stockpile if it has any, otherwise fell trees.
      if (world.stock('wood') > 0) {
        v.task = { kind: 'haulWood', siteId: site.id, phase: 'toStock' }
        walkTo(v, world.stockpile)
        return
      }
      const spot = world.gatherSpot('wood')
      if (spot) {
        v.task = { kind: 'gather', resource: 'wood', phase: 'toSpot' }
        walkTo(v, spot)
        return
      }
    } else {
      v.task = { kind: 'construct', siteId: site.id }
      walkTo(v, site)
      return
    }
  }
  // Keep the food reserve flowing — births and meals depend on it.
  if (world.stock('food') < config.work.foodReserveTarget) {
    const spot = world.gatherSpot('food')
    if (spot) {
      v.task = { kind: 'gather', resource: 'food', phase: 'toSpot' }
      walkTo(v, spot)
      return
    }
  }
  const idol = world.idol()
  if (idol) {
    v.task = { kind: 'pray' }
    v.timer = config.work.prayerAfterDeliverySeconds
    walkTo(v, idol)
    return
  }
  // Nothing to do: wander near the stockpile so the village looks alive.
  v.task = null
  const angle = world.rng() * Math.PI * 2
  walkTo(v, {
    x: world.stockpile.x + Math.cos(angle) * 3,
    z: world.stockpile.z + Math.sin(angle) * 3,
  })
  v.timer = 0.5 + world.rng() * 1.5
}
