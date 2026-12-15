/**
 * Match loop (spec art_08v4uNOl, Этап-3): team score race to a win score
 * or a time limit, 3 s respawns, and battle-currency awards for frags,
 * headshots and victories. Pure state transitions over plain fields —
 * the game page owns bots, hit detection and the frame loop.
 */

export type Team = 'alpha' | 'bravo'

/** Team score that ends the match early. */
export const WIN_SCORE = 25
/** Seconds on the round timer; expiry decides by the higher score. */
export const MATCH_TIME = 300
/** Seconds a fallen fighter waits to come back. */
export const RESPAWN_SECONDS = 3

export const CURRENCY_PER_KILL = 10
export const CURRENCY_HEADSHOT_BONUS = 5
export const CURRENCY_WIN = 100
/** Cases granted to the winner for a match. */
export const CASES_PER_WIN = 1

export type MatchOutcome = 'win' | 'lose' | 'draw'

export interface MatchState {
  scoreAlpha: number
  scoreBravo: number
  /** Round-timer seconds left. */
  timeLeft: number
  /** Seconds until the player respawns; null while alive. */
  playerRespawnIn: number | null
  /** Seconds until a named bot respawns; null entries are alive. */
  botRespawnIn: (number | null)[]
  /** Player counters for the scoreboard and currency tally. */
  frags: number
  headshots: number
  deaths: number
  /** Currency earned this match, banked at the end screen. */
  currencyEarned: number
  /** Cases earned this match. */
  casesEarned: number
  over: MatchOutcome | null
}

export function createMatch(botCount = 4): MatchState {
  return {
    scoreAlpha: 0,
    scoreBravo: 0,
    timeLeft: MATCH_TIME,
    playerRespawnIn: null,
    botRespawnIn: Array.from({ length: botCount }, () => null),
    frags: 0,
    headshots: 0,
    deaths: 0,
    currencyEarned: 0,
    casesEarned: 0,
    over: null,
  }
}

/** Currency for one kill: flat per frag, bonus on the headshot. Pure. */
export function killAward(headshot: boolean): number {
  return CURRENCY_PER_KILL + (headshot ? CURRENCY_HEADSHOT_BONUS : 0)
}

/**
 * Registers a kill. `byPlayer` credits the scoreboard and the currency
 * tally; enemy kills only move the score. Pure.
 */
export function registerKill(
  match: MatchState,
  killerTeam: Team,
  headshot: boolean,
  byPlayer: boolean,
): MatchState {
  if (match.over) return match
  const next: MatchState = { ...match }
  if (killerTeam === 'alpha') next.scoreAlpha += 1
  else next.scoreBravo += 1
  if (byPlayer) {
    next.frags += 1
    if (headshot) next.headshots += 1
    next.currencyEarned += killAward(headshot)
  }
  return next
}

/** Marks the player fallen; the respawn timer starts. Pure. */
export function registerPlayerDeath(match: MatchState): MatchState {
  if (match.over || match.playerRespawnIn !== null) return match
  return { ...match, deaths: match.deaths + 1, playerRespawnIn: RESPAWN_SECONDS }
}

/** Marks a bot fallen; its respawn timer starts. Pure. */
export function registerBotDeath(match: MatchState, botIndex: number): MatchState {
  if (match.over) return match
  const botRespawnIn = [...match.botRespawnIn]
  if (botRespawnIn[botIndex] !== null) return match
  botRespawnIn[botIndex] = RESPAWN_SECONDS
  return { ...match, botRespawnIn }
}

/** Outcome when the timer runs out; null until the timer expires. Pure. */
export function outcomeAtTimeExpiry(match: MatchState): MatchOutcome {
  if (match.scoreAlpha > match.scoreBravo) return 'win'
  if (match.scoreAlpha < match.scoreBravo) return 'lose'
  return 'draw'
}

/**
 * Advances timers and respawn queues; ends the match at the win score
 * or on expiry. Pure.
 */
export function tickMatch(match: MatchState, dt: number): MatchState {
  if (match.over) return match
  const next: MatchState = { ...match }

  if (next.playerRespawnIn !== null) {
    next.playerRespawnIn = Math.max(0, next.playerRespawnIn - dt)
    if (next.playerRespawnIn === 0) next.playerRespawnIn = null
  }
  next.botRespawnIn = next.botRespawnIn.map((t) => {
    if (t === null) return null
    const left = Math.max(0, t - dt)
    return left === 0 ? null : left
  })

  next.timeLeft = Math.max(0, next.timeLeft - dt)
  if (next.scoreAlpha >= WIN_SCORE) next.over = 'win'
  else if (next.scoreBravo >= WIN_SCORE) next.over = 'lose'
  else if (next.timeLeft === 0) next.over = outcomeAtTimeExpiry(match)

  if (next.over === 'win') {
    next.currencyEarned += CURRENCY_WIN
    next.casesEarned += CASES_PER_WIN
  }
  return next
}

/** mm:ss label for the HUD timer. Pure. */
export function formatTime(seconds: number): string {
  const s = Math.ceil(seconds)
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}
