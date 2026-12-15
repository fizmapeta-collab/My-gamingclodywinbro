/**
 * Single source of truth for simulation balance (spec art_Bq4aCv5s §2):
 * every tariff, threshold and rate lives here so pacing can be tuned
 * without touching logic. Numbers are verified by the «первые 10 минут»
 * scenario in tests/balance.test.ts — change them there first.
 */

export interface NeedsConfig {
  /** Hunger = satiety (100 = fed, 0 = starving), drains constantly. */
  hungerDrainPerSecond: number
  /** Below this the villager drops work and walks to eat. */
  hungryThreshold: number
  /** Satiety restored by one meal. */
  eatRestore: number
  /** Food taken from the stockpile per meal. */
  eatFoodCost: number
  eatDurationSeconds: number
  fatigueWorkDrainPerSecond: number
  fatigueWalkDrainPerSecond: number
  fatigueIdleDrainPerSecond: number
  fatigueSleepRestorePerSecond: number
  /** Below this the villager goes to sleep. */
  sleepyThreshold: number
  /** Sleep ends at this fatigue level (or when fully rested). */
  restedThreshold: number
  moodGainPerSecond: number
  moodLossPerSecond: number
  /** Needs above this count as «good» for mood. */
  moodGoodNeeds: number
  /** Needs below this count as «bad» for mood. */
  moodBadNeeds: number
}

export interface WorkConfig {
  /** World units per second. */
  walkSpeed: number
  gatherSeconds: number
  /** Units of a resource carried per trip. */
  carryAmount: number
  /** Seconds of building work needed per hut (shared across builders). */
  buildSeconds: number
  /** Gatherers keep food at or above this in the stockpile. */
  foodReserveTarget: number
  /** Short prayer after each delivery (faith trickle between tasks). */
  prayerAfterDeliverySeconds: number
}

export interface BirthConfig {
  /** Births start only above this food stock. */
  foodThreshold: number
  /** Food consumed per birth. */
  foodCost: number
  intervalSeconds: number
  /** Housing spaces per built hut. */
  hutCapacity: number
}

export interface FaithConfig {
  /** Faith income per praying villager per second. */
  faithPerSecond: number
}

export interface LimitsConfig {
  /** Hard population cap (spec: ≤ 50 animated villagers). */
  maxVillagers: number
  /** Wood carried to a hut blueprint before it can be built. */
  hutWoodCost: number
}

/** Смерти (правка владельца 15.12): голод, волки, старость, траур. */
export interface DeathConfig {
  /** Hunger pinned at 0 this long → the villager starts dying. */
  starveDeathSeconds: number
  /** Dying window: a blessing applied within it saves the villager. */
  blessingWindowSeconds: number
  /** Satiety a blessing restores to a saved villager. */
  blessingHungerRestore: number
  /** Old age claims villagers starting in this era (поздние эпохи). */
  oldAgeEra: number
  /** Lifespan in seconds of sim time (one game day = 120s). */
  lifespanSeconds: number
  /** Deaths spread over this window after the lifespan so the tribe
   * does not die all at once. */
  oldAgeSpreadSeconds: number
  /** Instant mood drop for every living villager when someone dies. */
  griefMoodLoss: number
  /** Mourning lasts one game day (DAY_LENGTH_SECONDS). */
  mourningSeconds: number
}

/** События §3: волки ночью, гроза с поджогами, засуха, странник. */
export interface EventsConfig {
  /** Wolves prowl at night at most once per this many seconds. */
  wolfNightIntervalSeconds: number
  wolfPackSize: number
  /** World units per second — slightly faster than a villager. */
  wolfWalkSpeed: number
  /** Contact distance at which a wolf kills an unhidden villager. */
  wolfKillRadius: number
  /** Lightning scares wolves within this radius of the strike. */
  wolfScareRadius: number
  /** Villagers within this radius of a hut count as hidden. */
  shelterRadius: number
  /** A storm (with tree ignitions) may start at most once per this. */
  stormIntervalSeconds: number
  stormDurationSeconds: number
  /** A storm bolt ignites a random tree every this many seconds. */
  stormIgniteSeconds: number
  /** Seconds a burning tree keeps burning before burning out. */
  burnDownSeconds: number
  /** A drought may start at most once per this many seconds. */
  droughtIntervalSeconds: number
  droughtDurationSeconds: number
  /** A wanderer joins when the average mood stays above this. */
  wandererMoodThreshold: number
  wandererCooldownSeconds: number
}

/** Развитие каждого жителя (правка владельца 15.12): взросление. */
export interface GrowthConfig {
  /** Игровых дней детства до взрослой работы (день = 120с). */
  childDays: number
  /** За сколько игровых дней до lifespan наступает старость. */
  elderYears: number
  /** Масштаб модели новорождённого (взрослый = 1). */
  childStartScale: number
}

/** Уровни мастерства (правка владельца 15.12): опыт от работы. */
export interface SkillsConfig {
  /** Пороги опыта: новичок → умелец → мастер (на ветку). */
  skilledXp: number
  masterXp: number
  /** Множитель скорости работы по уровням (1 = база). */
  speedPerLevel: readonly [number, number, number]
  /** Бонус носимости по уровням, единиц груза. */
  carryPerLevel: readonly [number, number, number]
}

/** Силы бога §3 (правка владельца): цена в вере, недостаток блокирует. */
export interface PowersConfig {
  inspireCost: number
  rainCost: number
  sunCost: number
  lightningCost: number
  blessingCost: number
  /** Mood boost for every villager from вдохновение. */
  inspireMoodBoost: number
  /** Farm yield multiplier while it rains. */
  rainFarmBoost: number
  /** A god lightning strike ignites the nearest tree within this radius. */
  lightningTreeRadius: number
  /** Blessing reaches a dying villager within this radius. */
  blessingRadius: number
}

/** Эпохи §3: пороги переходов, кап населения, цены построек. */
export interface EraConfig {
  /** Population caps per era: 1 → Племя, 2 → Община, 3 → Цивилизация. */
  popCaps: readonly [number, number, number]
  /** Era 1 → 2: хижины, еда и идол (молитвенное место). */
  era2Huts: number
  era2Food: number
  /** Era 2 → 3: фермы, мастерская и вера. */
  era3Farms: number
  era3Workshops: number
  era3Faith: number
  farmWoodCost: number
  workshopWoodCost: number
  workshopStoneCost: number
  templeWoodCost: number
  templeStoneCost: number
  /** Food per second produced by one working farm slot. */
  farmFoodPerSecond: number
  /** Farmers a single farm can hold. */
  farmWorkerSlots: number
}

export interface SimConfig {
  needs: NeedsConfig
  work: WorkConfig
  birth: BirthConfig
  faith: FaithConfig
  limits: LimitsConfig
  death: DeathConfig
  events: EventsConfig
  powers: PowersConfig
  era: EraConfig
  growth: GrowthConfig
  skills: SkillsConfig
}

export const SIM_CONFIG: SimConfig = {
  needs: {
    hungerDrainPerSecond: 0.4,
    hungryThreshold: 45,
    eatRestore: 55,
    eatFoodCost: 2,
    eatDurationSeconds: 3,
    fatigueWorkDrainPerSecond: 0.45,
    fatigueWalkDrainPerSecond: 0.25,
    fatigueIdleDrainPerSecond: 0.08,
    fatigueSleepRestorePerSecond: 20,
    sleepyThreshold: 30,
    restedThreshold: 85,
    moodGainPerSecond: 2,
    moodLossPerSecond: 1.5,
    moodGoodNeeds: 60,
    moodBadNeeds: 25,
  },
  work: {
    walkSpeed: 2.4,
    gatherSeconds: 6,
    /** Units of a resource carried per trip. A bigger load frees
     * villagers for prayer — the faith economy needs pray time. */
    carryAmount: 4,
    buildSeconds: 18,
    foodReserveTarget: 40,
    prayerAfterDeliverySeconds: 5,
  },
  birth: {
    foodThreshold: 30,
    /** A birth must not outbid the food economy — at 12 every villager
     * gathered food around the clock and prayer (faith income) died. */
    foodCost: 6,
    /** 45s keeps the 10-minute scenario on the era-1 ramp (cap 8);
     * 25s overshot it to 12 — flagged by the balance test. */
    intervalSeconds: 45,
    hutCapacity: 3,
  },
  faith: {
    faithPerSecond: 0.6,
  },
  limits: {
    maxVillagers: 50,
    hutWoodCost: 20,
  },
  death: {
    /** 20s of hunger pinned at 0 → dying; long enough that a rescued
     * gather cycle (walk + eat ≈ 12s) still saves the hungry. */
    starveDeathSeconds: 20,
    blessingWindowSeconds: 12,
    blessingHungerRestore: 40,
    /** Старость — только с эпохи Общины. */
    oldAgeEra: 2,
    /** ~7.5 game days of life; spread staggers the reaper. */
    lifespanSeconds: 900,
    oldAgeSpreadSeconds: 300,
    griefMoodLoss: 30,
    mourningSeconds: 120,
  },
  events: {
    /** Wolves prowl roughly every second night (a night ≈ 60s). */
    wolfNightIntervalSeconds: 110,
    wolfPackSize: 2,
    wolfWalkSpeed: 3.2,
    wolfKillRadius: 0.9,
    wolfScareRadius: 6,
    shelterRadius: 3,
    stormIntervalSeconds: 180,
    stormDurationSeconds: 40,
    stormIgniteSeconds: 12,
    burnDownSeconds: 15,
    droughtIntervalSeconds: 240,
    droughtDurationSeconds: 60,
    wandererMoodThreshold: 80,
    wandererCooldownSeconds: 120,
  },
  powers: {
    inspireCost: 10,
    rainCost: 15,
    sunCost: 10,
    lightningCost: 20,
    blessingCost: 25,
    inspireMoodBoost: 25,
    rainFarmBoost: 1.5,
    lightningTreeRadius: 4,
    blessingRadius: 6,
  },
  era: {
    popCaps: [8, 20, 50],
    era2Huts: 5,
    era2Food: 50,
    era3Farms: 2,
    era3Workshops: 1,
    era3Faith: 150,
    farmWoodCost: 20,
    workshopWoodCost: 30,
    workshopStoneCost: 20,
    templeWoodCost: 100,
    templeStoneCost: 60,
    /** 0.8 food/s per working slot ≈ half a villager's drain — farms
     * beat gathering only when several slots work. */
    farmFoodPerSecond: 0.8,
    farmWorkerSlots: 2,
  },
  growth: {
    /** Ребёнок растёт 2 игровых дня (~4 минуты) — заметно игроку и
     * не душит экономику эпохи 1 (кап 8). */
    childDays: 2,
    /** Старость за 2 дня до смерти от старости (lifespan 900с ≈ 7.5 дня). */
    elderYears: 2,
    /** Новорождённый — в полроста взрослого. */
    childStartScale: 0.55,
  },
  skills: {
    /** Опыт в единицах работы: доставка = 1 груз, секунды стройки/фермы/молитвы = 1. */
    skilledXp: 30,
    masterXp: 90,
    /** Новичок ×1, умелец ×1.25, мастер ×1.5 — к скорости работы. */
    speedPerLevel: [1, 1.25, 1.5],
    /** Бонус носимости: +0/+1/+2 единицы груза за рейс. */
    carryPerLevel: [0, 1, 2],
  },
}
