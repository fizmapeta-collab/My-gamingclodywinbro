/**
 * Difficulty table (spec art_08v4uNOl, Этап-2): per-level bot shooting
 * accuracy, reaction delay, damage and bot health. Pure data — the FSM and
 * tests read it; the menu passes a level name in (URL param at this stage).
 */

export type DifficultyName = 'novice' | 'veteran' | 'hardcore'

export interface DifficultyProfile {
  readonly name: DifficultyName
  /** Chance a bot shot hits the player, 0..1. */
  readonly accuracy: number
  /** Seconds between detecting the player and the first shot. */
  readonly reactionTime: number
  /** Damage dealt by one bot hit. */
  readonly damage: number
  /** Hit points of every bot at this level. */
  readonly botHealth: number
}

export const DIFFICULTIES: Readonly<Record<DifficultyName, DifficultyProfile>> = {
  novice: { name: 'novice', accuracy: 0.15, reactionTime: 1.2, damage: 6, botHealth: 60 },
  veteran: { name: 'veteran', accuracy: 0.3, reactionTime: 0.7, damage: 10, botHealth: 90 },
  hardcore: { name: 'hardcore', accuracy: 0.5, reactionTime: 0.4, damage: 15, botHealth: 120 },
}

export const DIFFICULTY_ORDER: readonly DifficultyName[] = ['novice', 'veteran', 'hardcore']

export const DIFFICULTY_LABELS: Readonly<Record<DifficultyName, string>> = {
  novice: 'Новичок',
  veteran: 'Ветеран',
  hardcore: 'Хардкор',
}

/** Parses a level name; anything unknown falls back to novice. Pure. */
export function parseDifficulty(raw: string | null): DifficultyName {
  return raw !== null && (DIFFICULTY_ORDER as readonly string[]).includes(raw)
    ? (raw as DifficultyName)
    : 'novice'
}

/**
 * AI profile for a save-profile difficulty name. The save schema's 'rookie'
 * predates the AI stage's 'novice' — same tier; unknown names fall back to
 * novice. Pure, so a mid-session menu change re-resolves per match.
 */
export function profileToDifficulty(name: string): DifficultyProfile {
  return DIFFICULTIES[parseDifficulty(name === 'rookie' ? 'novice' : name)]
}
