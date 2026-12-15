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

export interface SimConfig {
  needs: NeedsConfig
  work: WorkConfig
  birth: BirthConfig
  faith: FaithConfig
  limits: LimitsConfig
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
}
