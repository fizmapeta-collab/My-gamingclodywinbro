import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import {
  BOT_FOV,
  BOT_VIEW_DISTANCE,
  canSee,
  createBotBrain,
  makeWaypoints,
  losBlocked,
  resolveBotShot,
  segmentHitsBox,
  updateBotBrain,
  type BotVision,
} from '../src/game/botAi'
import { DIFFICULTIES, DIFFICULTY_LABELS, DIFFICULTY_ORDER, parseDifficulty, profileToDifficulty } from '../src/game/difficulty'
import {
  createVitals,
  isRespawnReady,
  respawn,
  takeDamage,
  tickVitals,
  RESPAWN_SECONDS,
} from '../src/game/playerVitals'
import {
  createSoldierBot,
  damageSoldierBot,
  pickSoldierBot,
  tickSoldierBot,
  type SoldierBot,
} from '../src/game/soldier'

const VETERAN = DIFFICULTIES.veteran

function vision(overrides: Partial<BotVision> = {}): BotVision {
  return {
    distance: 10,
    angle: 0,
    playerAlive: true,
    blocked: false,
    playerPos: { x: 0, z: 10 },
    ...overrides,
  }
}

describe('difficulty table', () => {
  it('orders the three levels from gentle to brutal', () => {
    expect(DIFFICULTY_ORDER).toEqual(['novice', 'veteran', 'hardcore'])
    const [novice, veteran, hardcore] = DIFFICULTY_ORDER.map((n) => DIFFICULTIES[n])
    if (!novice || !veteran || !hardcore) throw new Error('table incomplete')
    expect(novice.accuracy).toBeLessThan(veteran.accuracy)
    expect(veteran.accuracy).toBeLessThan(hardcore.accuracy)
    expect(novice.reactionTime).toBeGreaterThan(veteran.reactionTime)
    expect(veteran.reactionTime).toBeGreaterThan(hardcore.reactionTime)
    expect(novice.damage).toBeLessThan(veteran.damage)
    expect(veteran.damage).toBeLessThan(hardcore.damage)
    expect(novice.botHealth).toBeLessThan(veteran.botHealth)
    expect(veteran.botHealth).toBeLessThan(hardcore.botHealth)
  })

  it('accuracy/reaction/damage all flip the same shot', () => {
    const alwaysMiss = (): number => 0.99
    const sureHit = (): number => 0.01
    for (const name of DIFFICULTY_ORDER) {
      const profile = DIFFICULTIES[name]
      expect(resolveBotShot(alwaysMiss, profile)).toEqual({ hit: false, damage: 0 })
      expect(resolveBotShot(sureHit, profile)).toEqual({ hit: true, damage: profile.damage })
    }
  })

  it('parseDifficulty falls back to novice on garbage', () => {
    expect(parseDifficulty('hardcore')).toBe('hardcore')
    expect(parseDifficulty('ultra')).toBe('novice')
    expect(parseDifficulty(null)).toBe('novice')
  })

  it('profileToDifficulty maps the save schema onto the AI table', () => {
    // The save schema's 'rookie' predates the AI stage's 'novice' — same tier.
    expect(profileToDifficulty('rookie')).toBe(DIFFICULTIES.novice)
    expect(profileToDifficulty('veteran')).toBe(DIFFICULTIES.veteran)
    expect(profileToDifficulty('hardcore')).toBe(DIFFICULTIES.hardcore)
    // Unknown names fall back to novice rather than crashing a match.
    expect(profileToDifficulty('ultra')).toBe(DIFFICULTIES.novice)
  })

  it('every level has a Russian label', () => {
    for (const name of DIFFICULTY_ORDER) {
      expect(DIFFICULTY_LABELS[name].length).toBeGreaterThan(0)
    }
  })
})

describe('bot vision', () => {
  it('sees the player inside the cone and range', () => {
    expect(canSee(vision())).toBe(true)
  })

  it('does not see behind its back (cone check)', () => {
    expect(canSee(vision({ angle: BOT_FOV / 2 + 0.01 }))).toBe(false)
    expect(canSee(vision({ angle: Math.PI }))).toBe(false)
  })

  it('does not see beyond view distance', () => {
    expect(canSee(vision({ distance: BOT_VIEW_DISTANCE + 1 }))).toBe(false)
  })

  it('does not see a dead player or through cover', () => {
    expect(canSee(vision({ playerAlive: false }))).toBe(false)
    expect(canSee(vision({ blocked: true }))).toBe(false)
  })
})

describe('bot FSM transitions', () => {
  it('patrol → combat when the player becomes visible', () => {
    const brain = createBotBrain()
    const next = updateBotBrain(brain, vision(), 1 / 60, VETERAN.reactionTime)
    expect(next.state).toBe('combat')
    expect(next.reactionLeft).toBe(VETERAN.reactionTime)
    expect(next.lastKnown).toEqual({ x: 0, z: 10 })
  })

  it('combat → search after losing sight past the memory window', () => {
    let brain = updateBotBrain(createBotBrain(), vision(), 1 / 60, VETERAN.reactionTime)
    expect(brain.state).toBe('combat')
    // Blind ticks past the 2.5 s memory: the state must drop to search.
    const blind = vision({ playerPos: { x: 0, z: -20 }, angle: Math.PI })
    for (let t = 0; t <= 2.5; t += 1 / 60) {
      brain = updateBotBrain(brain, blind, 1 / 60, VETERAN.reactionTime)
    }
    expect(brain.state).toBe('search')
    expect(brain.lastKnown).toEqual({ x: 0, z: 10 })
    expect(brain.searchLeft).toBeGreaterThan(0)
  })

  it('search → patrol once the search timer expires', () => {
    let brain = createBotBrain()
    brain = updateBotBrain(brain, vision(), 1 / 60, VETERAN.reactionTime)
    const blind = vision({ playerPos: { x: 0, z: -20 }, angle: Math.PI })
    // One extra second of margin: the timers compare accumulated floats.
    for (let t = 0; t <= 2.5 + 6 + 1; t += 1 / 60) {
      brain = updateBotBrain(brain, blind, 1 / 60, VETERAN.reactionTime)
    }
    expect(brain.state).toBe('patrol')
    expect(brain.lastKnown).toBeNull()
  })

  it('search → combat when the player shows up again', () => {
    let brain = createBotBrain()
    brain = updateBotBrain(brain, vision(), 1 / 60, VETERAN.reactionTime)
    const blind = vision({ playerPos: { x: 0, z: -20 }, angle: Math.PI })
    for (let t = 0; t <= 2.5; t += 1 / 60) {
      brain = updateBotBrain(brain, blind, 1 / 60, VETERAN.reactionTime)
    }
    expect(brain.state).toBe('search')
    brain = updateBotBrain(brain, vision(), 1 / 60, VETERAN.reactionTime)
    expect(brain.state).toBe('combat')
    // Reaction re-arms on re-acquisition.
    expect(brain.reactionLeft).toBe(VETERAN.reactionTime)
  })

  it('combat holds while the player stays visible (no memory decay)', () => {
    let brain = updateBotBrain(createBotBrain(), vision(), 1 / 60, VETERAN.reactionTime)
    for (let i = 0; i < 600; i += 1) {
      brain = updateBotBrain(brain, vision(), 1 / 60, VETERAN.reactionTime)
    }
    expect(brain.state).toBe('combat')
    expect(brain.sinceSeen).toBe(0)
    // Reaction fully elapsed: the bot is clear to fire.
    expect(brain.reactionLeft).toBe(0)
  })
})

describe('line of sight', () => {
  it('segmentHitsBox detects a crossing sight line', () => {
    const box = { minX: -1, maxX: 1, minZ: 4, maxZ: 6 }
    expect(segmentHitsBox(0, 0, 0, 10, box)).toBe(true)
    expect(segmentHitsBox(5, 0, 5, 10, box)).toBe(false)
  })

  it('losBlocked sees the box on the line', () => {
    expect(losBlocked({ x: 0, z: 0 }, { x: 0, z: 10 }, [{ minX: -1, maxX: 1, minZ: 4, maxZ: 6 }])).toBe(true)
    expect(losBlocked({ x: 0, z: 0 }, { x: 0, z: 10 }, [])).toBe(false)
  })
})

describe('waypoints', () => {
  it('builds a deterministic ring around the home point', () => {
    const a = makeWaypoints(5, -3, 3, 2)
    const b = makeWaypoints(5, -3, 3, 2)
    expect(a).toEqual(b)
    expect(a.length).toBe(3)
    for (const p of a) {
      expect(Math.hypot(p.x - 5, p.z + 3)).toBeLessThanOrEqual(6.01)
    }
  })
})

// ── Player vitals: damage, death, respawn ─────────────────────────────────

describe('player vitals', () => {
  it('damage subtracts hp while alive', () => {
    let v = createVitals()
    v = takeDamage(v, 30)
    expect(v.hp).toBe(70)
    expect(v.alive).toBe(true)
  })

  it('reaching zero hp kills and starts the respawn countdown', () => {
    let v = createVitals()
    v = takeDamage(v, 100)
    expect(v.alive).toBe(false)
    expect(v.hp).toBe(0)
    expect(v.respawnLeft).toBe(RESPAWN_SECONDS)
    expect(v.deaths).toBe(1)
    // Corpses take no further damage.
    const corpse = takeDamage(v, 10)
    expect(corpse).toBe(v)
  })

  it('respawn works: timer ticks down, then full hp at the ready flag', () => {
    let v = takeDamage(createVitals(), 100)
    expect(isRespawnReady(v)).toBe(false)
    v = tickVitals(v, RESPAWN_SECONDS - 0.5)
    expect(isRespawnReady(v)).toBe(false)
    v = tickVitals(v, 0.6)
    expect(isRespawnReady(v)).toBe(true)
    v = respawn(v)
    expect(v.alive).toBe(true)
    expect(v.hp).toBe(100)
    expect(v.respawnLeft).toBe(0)
    expect(v.deaths).toBe(1) // death count survives the respawn
  })

  it('respawn before the timer elapses is a no-op', () => {
    const dead = takeDamage(createVitals(), 100)
    expect(respawn(dead)).toBe(dead)
  })

  it('vitals tick is a no-op while alive', () => {
    const alive = createVitals()
    expect(tickVitals(alive, 5)).toBe(alive)
  })
})

// ── Rigged soldier bots (THREE parts, headless) ───────────────────────────

function makeBot(id = 0, pos = { x: 0, z: 0 }): SoldierBot {
  const template = { scene: new THREE.Group(), height: 1.8 }
  const clips = [
    new THREE.AnimationClip('Idle', 1, []),
    new THREE.AnimationClip('Walking_A', 1, []),
    new THREE.AnimationClip('Running_A', 1, []),
    new THREE.AnimationClip('Idle_Combat', 1, []),
    new THREE.AnimationClip('Death_A', 1, []),
  ]
  const ramp = new THREE.DataTexture(new Uint8Array([4, 128, 255]), 3, 1, THREE.RedFormat)
  const bot = createSoldierBot(template, clips, ramp, id, pos, VETERAN)
  return bot
}

const FRAME = 1 / 60

function tickCombatReady(bot: SoldierBot, playerPos = { x: 0, z: 10 }): { shot: ReturnType<typeof tickSoldierBot>['shot'] } {
  return tickSoldierBot(bot, {
    playerPos,
    playerAlive: true,
    dt: FRAME,
    difficulty: VETERAN,
    rand: () => 0.99,
  })
}

describe('soldier bot tick', () => {
  it('patrol → combat on visibility: bot turns and arms the reaction', () => {
    const bot = makeBot(0, { x: 0, z: 0 })
    expect(bot.brain.state).toBe('patrol')
    // Bot faces +Z by default; the player is directly ahead.
    tickCombatReady(bot)
    expect(bot.brain.state).toBe('combat')
    expect(bot.brain.lastKnown).toEqual({ x: 0, z: 10 })
  })

  it('a player behind the bot stays unseen (cone enforced in the tick)', () => {
    const bot = makeBot(0, { x: 0, z: 0 })
    tickSoldierBot(bot, {
      playerPos: { x: 0, z: -10 },
      playerAlive: true,
      dt: FRAME,
      difficulty: VETERAN,
      rand: () => 0.5,
    })
    expect(bot.brain.state).toBe('patrol')
  })

  it('combat → search when the player is lost, and the bot runs to the last known spot', () => {
    const bot = makeBot(0, { x: 0, z: 0 })
    tickCombatReady(bot)
    const blind = { playerPos: { x: 0, z: -20 }, playerAlive: true, dt: FRAME, difficulty: VETERAN, rand: () => 0.5 }
    // 0.2 s of margin: the memory window compares accumulated floats.
    for (let t = 0; t <= 2.5 + 0.2; t += FRAME) tickSoldierBot(bot, blind)
    expect(bot.brain.state).toBe('search')
    expect(bot.moveSpeed).toBeGreaterThan(0) // running toward the last known position
    expect(bot.machine.state).toBe('run')
  })

  it('no shot before the reaction delay elapses; then shots on the fire interval', () => {
    const bot = makeBot(0, { x: 0, z: 0 })
    // Ticks strictly under the reaction window: nothing may fire.
    for (let i = 0; i < 40; i += 1) {
      expect(tickCombatReady(bot).shot).toBeNull()
    }
    // Cross the threshold: a shot must appear within a few ticks.
    let shot = tickCombatReady(bot).shot
    for (let i = 0; i < 6 && shot === null; i += 1) shot = tickCombatReady(bot).shot
    expect(shot).not.toBeNull()
    // Right after firing, the cooldown suppresses the next shot.
    expect(tickCombatReady(bot).shot).toBeNull()
    // After the fire interval another shot goes out.
    let again = false
    for (let i = 0; i < 80 && !again; i += 1) again = tickCombatReady(bot).shot !== null
    expect(again).toBe(true)
  })

  it('accuracy: rolls under the table accuracy hit, over miss', () => {
    // rand 0.99 misses at every difficulty level: the first shot out is a miss.
    const missBot = makeBot(0, { x: 0, z: 0 })
    let missed: { hit: boolean; damage: number } | null = null
    for (let i = 0; i < 200 && missed === null; i += 1) missed = tickCombatReady(missBot).shot
    expect(missed).toEqual({ hit: false, damage: 0 })

    // rand 0.1 is under every accuracy: the first shot out is a table-damage hit.
    const hitBot = makeBot(1, { x: 0, z: 0 })
    const sureTick = (): { shot: { hit: boolean; damage: number } | null } =>
      tickSoldierBot(hitBot, {
        playerPos: { x: 0, z: 10 },
        playerAlive: true,
        dt: FRAME,
        difficulty: VETERAN,
        rand: () => 0.1,
      })
    let hit: { hit: boolean; damage: number } | null = null
    for (let i = 0; i < 200 && hit === null; i += 1) hit = sureTick().shot
    expect(hit).toEqual({ hit: true, damage: VETERAN.damage })
  })

  it('death: damage kills, flips dead, and the tick stops shooting', () => {
    const bot = makeBot(0, { x: 0, z: 0 })
    expect(damageSoldierBot(bot, bot.hp - 1)).toBe(false)
    expect(bot.dead).toBe(false)
    expect(damageSoldierBot(bot, 1)).toBe(true)
    expect(bot.dead).toBe(true)
    expect(bot.hp).toBe(0)
    expect(bot.machine.state).toBe('death')
    // Corpses neither shoot nor move.
    const out = tickCombatReady(bot)
    expect(out.shot).toBeNull()
    expect(bot.moveSpeed).toBe(0)
  })

  it('stays inside the arena bounds while patrolling', () => {
    const bot = makeBot(0, { x: 19.8, z: 19.8 })
    for (let i = 0; i < 300; i += 1) tickCombatReady(bot, { x: 0, z: 30 })
    expect(Math.abs(bot.pos.x)).toBeLessThanOrEqual(20)
    expect(Math.abs(bot.pos.z)).toBeLessThanOrEqual(20)
  })
})

describe('bot hit picking', () => {
  it('hits the bot on the ray and picks the nearest', () => {
    const near = makeBot(0, { x: 0, z: 5 })
    const far = makeBot(1, { x: 0, z: 12 })
    const hit = pickSoldierBot(
      [far, near],
      { x: 0, y: 1.6, z: 10 },
      { x: 0, y: 0, z: -1 },
      60,
    )
    expect(hit?.id).toBe(near.id)
  })

  it('misses off-axis and beyond maxDistance, and skips corpses', () => {
    const bot = makeBot(0, { x: 0, z: 5 })
    expect(
      pickSoldierBot([bot], { x: 0, y: 1.6, z: 10 }, { x: 1, y: 0, z: 0 }, 60),
    ).toBeNull()
    expect(
      pickSoldierBot([bot], { x: 0, y: 1.6, z: 10 }, { x: 0, y: 0, z: -1 }, 3),
    ).toBeNull()
    bot.dead = true
    expect(
      pickSoldierBot([bot], { x: 0, y: 1.6, z: 10 }, { x: 0, y: 0, z: -1 }, 60),
    ).toBeNull()
  })
})
