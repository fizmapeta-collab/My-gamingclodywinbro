/**
 * Balance verification for the «первые 10 минут» scenario (spec
 * art_Bq4aCv5s §2): no dead waits, no instant win. Prints the timing
 * table pasted into the PR description; asserts the pacing gates.
 */
import { describe, expect, it } from 'vitest'
import { SIM_CONFIG } from '../src/sim/config'
import { Settlement } from '../src/sim/settlement'
import { DAY_LENGTH_SECONDS } from '../src/game/sky'

const DT = 1 / 30
const TEN_MINUTES = 600

/** Deterministic rng factory for the balance run (LCG, seed 42). */
function makeRng(seed = 42): () => number {
  let x = seed
  return (): number => {
    x = (x * 1103515245 + 12345) % 2147483648
    return x / 2147483648
  }
}

describe('первые 10 минут', () => {
  it('paces births, first hut, faith and resources without dead waits', () => {
    const s = new Settlement({
      stockpile: { x: 0, z: 0 },
      spots: { wood: { x: 12, z: 4 }, stone: { x: -12, z: 2 }, food: { x: 4, z: 12 } },
      rng: makeRng(),
    })
    s.placeFirstVillagers(0, 0)

    const marks: Array<{ t: number; event: string }> = []
    let lastPopulation = 2
    let hutsBefore = 0
    let t = 0
    let firstWood = 0
    let firstFaith = 0

    while (t < TEN_MINUTES) {
      const huts = s.huts.length
      if (huts > hutsBefore) {
        marks.push({ t, event: `хижина №${huts} построена` })
        hutsBefore = huts
      }
      if (s.villagers.length > lastPopulation) {
        for (let i = lastPopulation; i < s.villagers.length; i += 1) marks.push({ t, event: `житель №${i + 1} родился` })
        lastPopulation = s.villagers.length
      }
      if (!firstWood && s.resources.wood > 0) firstWood = t
      if (!firstFaith && s.faith > 0) firstFaith = t
      s.tick(DT)
      t += DT
    }

    const table = marks.map((m) => `${m.t.toFixed(0)}с: ${m.event}`).join('\n')
    // eslint-disable-next-line no-console
    console.info(
      `[balance] 10 минут:\n${table}\n` +
        `итог: население ${s.villagers.length}, хижины ${s.huts.length}, ` +
        `еда ${s.resources.food.toFixed(0)}, дерево ${s.resources.wood.toFixed(0)}, ` +
        `вера ${s.faith.toFixed(0)} (первое дерево ${firstWood.toFixed(0)}с, первая вера ${firstFaith.toFixed(0)}с)`,
    )

    // Pacing gates: life in the first 10 minutes, no instant win.
    expect(firstWood).toBeGreaterThan(0)
    expect(firstFaith).toBeGreaterThan(0)
    expect(s.villagers.length).toBeGreaterThan(2)
    expect(s.villagers.length).toBeLessThanOrEqual(SIM_CONFIG.limits.maxVillagers)
    expect(s.huts.length).toBeGreaterThan(0)
    // No runaway: in 10 minutes the tribe stays a tribe (era-1 scale).
    expect(s.villagers.length).toBeLessThan(10)
  })
})

describe('баланс смертей (правка 15.12)', () => {
  it('gives the player time to react; prints the death timing table', () => {
    const d = SIM_CONFIG.death
    const e = SIM_CONFIG.events
    const day = DAY_LENGTH_SECONDS
    const rows = [
      `голод: 0 сытости держится ${d.starveDeathSeconds.toFixed(0)}с → окно благословения ${d.blessingWindowSeconds.toFixed(0)}с → смерть`,
      `волки: ночью каждые ~${e.wolfNightIntervalSeconds.toFixed(0)}с (ночь ≈ ${day / 2}с), стая ${e.wolfPackSize}, укрытие в радиусе ${e.shelterRadius} от хижины`,
      `старость: с эпохи ${d.oldAgeEra}, жизнь ${d.lifespanSeconds.toFixed(0)}с ≈ ${(d.lifespanSeconds / day).toFixed(1)} дня, разброс ±${d.oldAgeSpreadSeconds.toFixed(0)}с`,
      `траур: ${(d.mourningSeconds / day).toFixed(1)} дня (настроение не восстанавливается), горе −${d.griefMoodLoss} всем`,
      `гроза: раз в ~${e.stormIntervalSeconds.toFixed(0)}с на ${e.stormDurationSeconds.toFixed(0)}с, поджог каждые ${e.stormIgniteSeconds.toFixed(0)}с, дерево гаснет за ${e.burnDownSeconds.toFixed(0)}с`,
      `засуха: раз в ~${e.droughtIntervalSeconds.toFixed(0)}с на ${e.droughtDurationSeconds.toFixed(0)}с (фермы дают 0 еды)`,
      `странник: приходит при среднем настроении ≥ ${e.wandererMoodThreshold} раз в ${e.wandererCooldownSeconds.toFixed(0)}с`,
    ]
    // eslint-disable-next-line no-console
    console.info(`[balance] смерти:\n${rows.join('\n')}`)

    // Reaction gates: every death telegraphs before it lands.
    expect(d.starveDeathSeconds).toBeGreaterThanOrEqual(15)
    expect(d.blessingWindowSeconds).toBeGreaterThanOrEqual(5)
    // The wolf interval spans more than one night — raids stay an event.
    expect(e.wolfNightIntervalSeconds).toBeGreaterThan(day / 2)
    // Old age only reaches villagers in late eras.
    expect(d.oldAgeEra).toBeGreaterThanOrEqual(2)
    // A full life is several game days, not one.
    expect(d.lifespanSeconds).toBeGreaterThan(day * 3)
  })
})
