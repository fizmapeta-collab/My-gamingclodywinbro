/**
 * FPS stress harness page (spec art_Bq4aCv5s §2, PR #9 procedure):
 * boots the real GodScene with 50 simulated villagers and reports the
 * achieved frame rate. Open `/stress.html` in a (headless) browser:
 * after `?t=<seconds>` (default 15) the page exposes
 * `window.__fps = { avg, min, frames, seconds }` and prints it into
 * #fps-report. Software raster in CI is fine — absolute numbers are
 * low by design; the gate is ≥ 20 avg fps.
 *
 * The villagers live in the scene's own settlement (GodScene creates
 * and ticks it in updateVillagers) — a page-side settlement would tick
 * nobody and the measurement would be void.
 */
import { GodScene } from './game/godScene'

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')
  const reportEl = document.querySelector<HTMLElement>('#fps-report')
  if (!canvas) throw new Error('Не найден #scene')
  if (!reportEl) throw new Error('Не найден #fps-report')
  const report: HTMLElement = reportEl

  // Fixed profile: DPR 1, no SSAO/bloom/shadows — the software-raster
  // harness from PR #9 measures geometry + sim cost, not fillrate.
  const scene = new GodScene(canvas, { dprCap: 1, ssao: false, bloomScale: 0, softShadows: false })
  scene.resize(window.innerWidth, window.innerHeight)
  const params = new URLSearchParams(window.location.search)
  const dist = Number(params.get('dist')) || 55
  scene.applyOrbit({ yaw: 0.6, pitch: 0.7, distance: dist })

  const rawCount = params.get('villagers')
  const count = rawCount === null ? 50 : Math.max(0, Number(rawCount) || 0)
  const settlement = scene.settlement
  for (let i = 0; i < count; i += 1) {
    settlement.spawnVillager(Math.cos(i * 2.4) * (3 + (i % 7)), Math.sin(i * 2.4) * (3 + (i % 5)))
  }

  // QA handle: inspect the stress scene from the console/tests.
  ;(window as unknown as Record<string, unknown>)['__stress'] = {
    scene,
    settlement,
    villagerRenderer: scene.villagerRenderer,
  }

  const seconds = Number(params.get('t') ?? '15') || 15
  let frames = 0
  let worst = Infinity
  let last = performance.now()
  const start = last
  let lastReport = last

  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    scene.updateVillagers(dt)
    scene.update(dt, 30)
    scene.render()

    frames += 1
    const instant = dt > 0 ? 1 / dt : 0
    if (instant > 0) worst = Math.min(worst, instant)
    if (now - lastReport >= 500) {
      lastReport = now
      report.textContent = `${instant.toFixed(0)} fps`
    }
    const elapsed = (now - start) / 1000
    if (elapsed < seconds) {
      requestAnimationFrame(frame)
    } else {
      const avg = frames / elapsed
      ;(window as unknown as Record<string, unknown>)['__fps'] = {
        avg,
        min: worst === Infinity ? avg : worst,
        frames,
        seconds: elapsed,
        villagers: settlement.villagers.length,
      }
      report.textContent = `avg ${avg.toFixed(1)} fps · min ${Math.round(worst === Infinity ? avg : worst)} · ${frames} кадров за ${elapsed.toFixed(0)}с · жителей ${settlement.villagers.length}`
    }
  }
  requestAnimationFrame(frame)
}

boot()
