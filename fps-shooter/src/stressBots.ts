/**
 * FPS stress harness page (spec art_08v4uNOl, Этап-0), following the
 * god-sim stress50 pattern: boots the real arena with dummy bots and
 * reports the achieved frame rate. Open `/stress.html` in a (headless)
 * browser: after `?t=<seconds>` (default 15) the page exposes
 * `window.__fps = { avg, min, frames, seconds }` and prints it into
 * #fps-report. Software raster in CI is fine — absolute numbers are low
 * by design; the profile is the same cheap one the god-sim stress page
 * uses (DPR 1, no SSAO/bloom/shadows).
 *
 * Bots live here (the game's own bot list is created by the game page):
 * a page-side bot list ticked by this loop is exactly what the perf
 * gate measures — geometry + walk-pose cost, not game logic.
 */
import * as THREE from 'three'
import { createRampTexture, applySkyFog } from './engine/celShading'
import { createSceneComposer, type SceneComposer } from './engine/postprocessing'
import { DESKTOP_PERF } from './engine/perfProfile'
import { createArena } from './game/arena'
import { spawnBots, tickBot, type DummyBot } from './game/bots'

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')
  const reportEl = document.querySelector<HTMLElement>('#fps-report')
  if (!canvas) throw new Error('Не найден #scene')
  if (!reportEl) throw new Error('Не найден #fps-report')
  const report: HTMLElement = reportEl

  // Fixed profile: DPR 1, no SSAO/bloom/shadows — the software-raster
  // harness measures geometry + sim cost, not fillrate.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(1)
  renderer.shadowMap.enabled = false
  const scene = new THREE.Scene()
  applySkyFog(scene)
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200)
  camera.position.set(0, 3, 16)
  camera.lookAt(0, 1, 0)

  const ramp = createRampTexture()
  createArena(scene, ramp)
  const params = new URLSearchParams(window.location.search)
  const rawCount = params.get('bots')
  const count = rawCount === null ? 12 : Math.max(0, Math.min(16, Number(rawCount) || 0))
  const bots: DummyBot[] = spawnBots(scene, ramp, count)

  scene.add(new THREE.AmbientLight(0x40485f, 1.5))
  const sun = new THREE.DirectionalLight(0xfff2dd, 2)
  sun.position.set(12, 18, 8)
  scene.add(sun)

  const composer: SceneComposer = createSceneComposer(renderer, scene, camera, {
    ...DESKTOP_PERF,
    dprCap: 1,
    ssao: false,
    bloomScale: 0,
    softShadows: false,
  })

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight)
    composer.setSize(window.innerWidth, window.innerHeight)
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
  }
  resize()
  window.addEventListener('resize', resize)

  // QA handle: inspect the stress scene from the console/tests.
  ;(window as unknown as Record<string, unknown>)['__stress'] = { bots, count }

  const seconds = Number(params.get('t') ?? '15') || 15
  let frames = 0
  let worst = Infinity
  let last = performance.now()
  const start = last
  let lastReport = last

  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    for (const bot of bots) tickBot(bot, dt)
    composer.render()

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
        bots: bots.length,
      }
      report.textContent = `avg ${avg.toFixed(1)} fps · min ${Math.round(worst === Infinity ? avg : worst)} · ${frames} кадров за ${elapsed.toFixed(0)}с · ботов ${bots.length}`
    }
  }
  requestAnimationFrame(frame)
}

boot()
