/**
 * Part-1 game state: resources, faith, population, epoch and the time of
 * day. Villager simulation and faith income arrive in later parts; time
 * already ticks on the shared ~2 minute day.
 */
import { DAY_LENGTH_SECONDS, dayPhase } from './sky'

export interface Resources {
  wood: number
  stone: number
  food: number
}

export interface GameState {
  resources: Resources
  faith: number
  population: number
  /** 1-based era (Племя → Община → Цивилизация). */
  epoch: number
  /** Seconds into the current day cycle. */
  timeOfDay: number
}

export const START_FAITH = 25
/** Sculpting is the base god power with a small faith cost. */
export const BRUSH_FAITH_COST = 0.5

export function createInitialState(timeOfDay = DAY_LENGTH_SECONDS * 0.2): GameState {
  return {
    resources: { wood: 0, stone: 0, food: 0 },
    faith: START_FAITH,
    population: 0,
    epoch: 1,
    timeOfDay,
  }
}

/** Advances the world clock by dt seconds (day/night wrap included). */
export function tickState(s: GameState, dt: number, dayLength = DAY_LENGTH_SECONDS): GameState {
  const timeOfDay = dayPhase(s.timeOfDay + dt, dayLength) * dayLength
  return { ...s, timeOfDay }
}

export function canAfford(s: GameState, cost: number): boolean {
  return s.faith >= cost
}

/** Spends faith; null when the god cannot afford it (brush no-ops then). */
export function spendFaith(s: GameState, cost: number): GameState | null {
  if (!canAfford(s, cost)) return null
  return { ...s, faith: Math.max(0, s.faith - cost) }
}
