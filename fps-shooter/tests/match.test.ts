import { describe, expect, it } from 'vitest'
import {
  CASES_PER_WIN,
  CURRENCY_PER_KILL,
  CURRENCY_HEADSHOT_BONUS,
  CURRENCY_WIN,
  MATCH_TIME,
  RESPAWN_SECONDS,
  WIN_SCORE,
  createMatch,
  formatTime,
  killAward,
  outcomeAtTimeExpiry,
  registerBotDeath,
  registerKill,
  registerPlayerDeath,
  tickMatch,
} from '../src/game/match'

describe('match loop', () => {
  it('pays the frag award, +headshot bonus, and credits the scoreboard', () => {
    let m = createMatch(4)
    m = registerKill(m, 'alpha', false, true)
    expect(m.scoreAlpha).toBe(1)
    expect(m.frags).toBe(1)
    expect(m.currencyEarned).toBe(CURRENCY_PER_KILL)
    m = registerKill(m, 'alpha', true, true)
    expect(m.scoreAlpha).toBe(2)
    expect(m.headshots).toBe(1)
    // Cumulative: a body frag (10) plus a headshot frag (10 + 5).
    expect(m.currencyEarned).toBe(2 * CURRENCY_PER_KILL + CURRENCY_HEADSHOT_BONUS)
    expect(killAward(true)).toBe(CURRENCY_PER_KILL + CURRENCY_HEADSHOT_BONUS)
  })

  it('enemy kills move the score but pay the player nothing', () => {
    let m = createMatch()
    m = registerKill(m, 'bravo', false, false)
    expect(m.scoreBravo).toBe(1)
    expect(m.frags).toBe(0)
    expect(m.currencyEarned).toBe(0)
  })

  it('respawns the player and bots after 3 s', () => {
    let m = registerPlayerDeath(createMatch(1))
    expect(m.playerRespawnIn).toBe(RESPAWN_SECONDS)
    expect(m.deaths).toBe(1)
    m = tickMatch(m, 2.5)
    expect(m.playerRespawnIn).not.toBeNull()
    m = tickMatch(m, 0.5)
    expect(m.playerRespawnIn).toBeNull()

    m = registerBotDeath(m, 0)
    expect(m.botRespawnIn[0]).toBe(RESPAWN_SECONDS)
    m = tickMatch(m, RESPAWN_SECONDS)
    expect(m.botRespawnIn[0]).toBeNull()
  })

  it('ends the match with a win bank at the win score', () => {
    let m = createMatch()
    for (let i = 0; i < WIN_SCORE; i += 1) m = registerKill(m, 'alpha', i % 2 === 0, true)
    expect(m.over).toBeNull() // decided on the next tick, not the kill itself
    m = tickMatch(m, 0.016)
    expect(m.over).toBe('win')
    const fragTotal = WIN_SCORE * CURRENCY_PER_KILL + (Math.ceil(WIN_SCORE / 2)) * CURRENCY_HEADSHOT_BONUS
    expect(m.currencyEarned).toBe(fragTotal + CURRENCY_WIN)
    expect(m.casesEarned).toBe(CASES_PER_WIN)
  })

  it('decides by the higher score when the timer expires', () => {
    let m = { ...createMatch(), scoreAlpha: 24, scoreBravo: 23 }
    m = tickMatch(m, MATCH_TIME)
    expect(m.over).toBe('win')
    expect(m.timeLeft).toBe(0)

    let lost = { ...createMatch(), scoreAlpha: 3, scoreBravo: 9 }
    lost = tickMatch(lost, MATCH_TIME)
    expect(lost.over).toBe('lose')

    expect(outcomeAtTimeExpiry(createMatch())).toBe('draw')
  })

  it('keeps ticking after the match is over', () => {
    const m = { ...createMatch(), over: 'lose' as const }
    expect(tickMatch(m, 10)).toBe(m)
    expect(registerKill(m, 'alpha', false, true)).toBe(m)
  })

  it('formats the round timer', () => {
    expect(formatTime(MATCH_TIME)).toBe('5:00')
    expect(formatTime(125)).toBe('2:05')
  })
})
