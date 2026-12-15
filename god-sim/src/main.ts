/**
 * God-sim entry point: boots the scene, wires the touch controller, HUD,
 * menus and the save manager into one loop. Day/night runs ~2 minutes;
 * progress autosaves every 30 seconds into localStorage (godsim:save1).
 */
import './styles.css'
import { AudioManager } from './engine/audio'
import { GodScene } from './game/godScene'
import {
  BRUSH_FAITH_COST,
  canAfford,
  createInitialState,
  tickState,
  type GameState,
} from './game/gameState'
import { GodSimSaveManager } from './game/save'
import { rotateOrbit, zoomOrbit, type OrbitState } from './game/orbitCamera'
import { GodTouchController, isBrushTool, type ToolId } from './game/touchControls'
import { createUi } from './game/ui'

const AUTOSAVE_SECONDS = 30
const START_ORBIT: OrbitState = { yaw: 0.6, pitch: 0.7, distance: 75 }
/** Population displayed in the HUD comes from the settlement, not the bare state. */
function livePopulation(state: GameState, placed: number): number {
  return Math.max(state.population, placed)
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')
  const uiRoot = document.querySelector<HTMLElement>('#ui')
  if (!canvas || !uiRoot) throw new Error('Не найден #scene или #ui')

  const scene = new GodScene(canvas)
  const saveManager = new GodSimSaveManager()
  const audio = new AudioManager()
  let state: GameState = createInitialState()
  let orbit: OrbitState = { ...START_ORBIT }
  let tool: ToolId = 'camera'
  let paused = true
  let elapsed = 0
  /** Villagers tap-placed with the camera tool before births take over. */
  let firstPlaced = 0

  const ui = createUi(uiRoot, {
    onTool(id): void {
      tool = id
      ui.setActiveTool(id)
      canvas.style.cursor = isBrushTool(id) ? 'crosshair' : 'grab'
    },
    onSave(): void {
      const ok = saveManager.save(scene.terrain, scene.exportObjects(), state)
      ui.toast(ok ? 'Мир сохранён' : 'Не удалось сохранить')
      ui.showPause(false)
      paused = false
    },
    onNewWorld(): void {
      scene.resetWorld()
      state = createInitialState()
      ui.showPause(false)
      ui.hideStart()
      paused = false
    },
    onPause(): void {
      ui.showPause(true)
      paused = true
    },
    onResume(): void {
      ui.showPause(false)
      paused = false
    },
    onToggleSound(on): void {
      audio.setEnabled(on)
    },
    onContinue(): void {
      const saved = saveManager.load()
      if (saved) {
        scene.loadWorld(saved.terrain, saved.objects)
        state = saved.state
      }
      ui.hideStart()
      paused = false
    },
  })

  const controller = new GodTouchController({
    onRotate(dx, dy): void {
      orbit = rotateOrbit(orbit, dx, dy)
      scene.applyOrbit(orbit)
    },
    onZoom(factor): void {
      orbit = zoomOrbit(orbit, factor)
      scene.applyOrbit(orbit)
    },
    onTap(x, y): void {
      // Camera tool with no village yet: the first two taps place people.
      if (firstPlaced < 2) {
        const added = scene.placeFirstVillagers(x, y)
        if (added > 0) {
          firstPlaced += added
          ui.toast(firstPlaced < 2 ? 'Житель создан. Поставьте ещё одного.' : 'Двое первых людей живут. Дальше — сами.')
        }
        return
      }
      const picked = scene.selectAt(x, y)
      if (picked !== null) ui.toast(`Выбрано: ${picked}`)
    },
    onPaint(x, y): void {
      if (!canAfford(state, BRUSH_FAITH_COST)) {
        ui.toast('Мало веры для лепки')
        return
      }
      const result = scene.paint(tool, x, y)
      if (result.changedHeights > 0 || result.added > 0 || result.pruned > 0) {
        const next = state.faith - BRUSH_FAITH_COST
        state = { ...state, faith: Math.max(0, next) }
      }
    },
  })

  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock()
    // Capture may fail for an already-inactive pointer (e.g. synthetic QA
    // events) — tracking below must still run.
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // Ignore: pointer capture is an optimization, not a requirement.
    }
    controller.pointerDown(e.pointerId, e.clientX, e.clientY, tool)
  })
  canvas.addEventListener('pointermove', (e) => controller.pointerMove(e.pointerId, e.clientX, e.clientY, tool))
  canvas.addEventListener('pointerup', (e) => controller.pointerUp(e.pointerId, tool))
  canvas.addEventListener('pointercancel', (e) => controller.pointerUp(e.pointerId, tool))
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'p') return
    paused = !paused
    ui.showPause(paused)
  })
  window.addEventListener('resize', () => scene.resize(window.innerWidth, window.innerHeight))

  scene.resize(window.innerWidth, window.innerHeight)
  scene.applyOrbit(orbit)
  ui.setActiveTool(tool)
  ui.updateHud(state)

  // Start screen: offer continue only with a valid save.
  ui.showStart(saveManager.hasSave())

  // QA handle (?debug): inspect live scene/state from the console/tests.
  if (window.location.search.includes('debug')) {
    ;(window as unknown as Record<string, unknown>)['__god'] = {
      scene,
      state: (): GameState => state,
      orbit: (): OrbitState => orbit,
    }
  }

  let last = performance.now()
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (!paused) {
      state = tickState(state, dt)
      scene.updateVillagers(dt)
      elapsed += dt
      if (elapsed >= AUTOSAVE_SECONDS) {
        elapsed = 0
        saveManager.save(scene.terrain, scene.exportObjects(), state)
      }
    }
    scene.update(paused ? 0 : dt, state.timeOfDay)
    scene.render()
    ui.updateHud({ ...state, population: livePopulation(state, firstPlaced) })
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

// WebGL failure is a visible error state, not a blank page.
try {
  boot()
} catch (err) {
  const message = err instanceof Error ? err.message : String(err)
  const fallback = document.querySelector<HTMLElement>('#ui')
  if (fallback) {
    fallback.innerHTML = ''
    const ui = createUi(fallback, {
      onTool: (): void => undefined,
      onSave: (): void => undefined,
      onNewWorld: (): void => window.location.reload(),
      onPause: (): void => undefined,
      onResume: (): void => undefined,
      onToggleSound: (): void => undefined,
      onContinue: (): void => window.location.reload(),
    })
    ui.showError(`Не удалось запустить WebGL: ${message}. Обновите страницу или откройте в другом браузере.`)
  } else {
    console.error(message)
  }
}
